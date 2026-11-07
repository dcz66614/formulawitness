/**
 * P014-T008 测试：Worker 协议、jobId/revision、取消与超时。
 *
 * 覆盖：
 * - protocol：isWorkerMessage 结构校验、isCurrentMessage 当前性判定。
 * - worker-client（FakeWorker 注入）：成功运行、onProgress、新任务
 *   自动取消旧任务、cancel()、超时（三种基线状态）、Worker 回 error、
 *   Worker 未捕获错误、timeoutMs 校验、Worker 数量始终 1、dispose。
 * - formula.worker.ts 的真实消息处理（createWorkerMessageHandler）：
 *   Oracle A 真实执行（started→baseline→result，K=3、score=100）、
 *   非 run 请求忽略、非法输入回 error 消息。
 *
 * 真实 Dedicated Worker 线程的端到端验证在 tests/e2e/worker.spec.ts
 * （Playwright + vite dev）。
 */
import { describe, expect, it, vi } from "vitest";
import { buildRunReport } from "../../src/core/report.js";
import { generateMutants } from "../../src/core/mutators.js";
import type {
  Grid,
  TestCase,
} from "../../src/core/types.js";
import { gridBoundsOf } from "../../src/core/validate.js";
import { createWorkerMessageHandler } from "../../src/worker/formula.worker.js";
import {
  isCurrentMessage,
  isWorkerMessage,
  type WorkerMessage,
  type WorkerRunPayload,
} from "../../src/worker/protocol.js";
import {
  FormulaWorkerClient,
  type RunOutcome,
} from "../../src/worker/worker-client.js";

// ---------------------------------------------------------------------------
// FakeWorker：记录创建/终止次数，可由测试主动投递消息
// ---------------------------------------------------------------------------

class FakeWorker {
  static created = 0;
  static terminated = 0;

  static reset(): void {
    FakeWorker.created = 0;
    FakeWorker.terminated = 0;
  }

  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly posted: unknown[] = [];
  terminatedFlag = false;

  constructor() {
    FakeWorker.created += 1;
  }

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  terminate(): void {
    if (!this.terminatedFlag) {
      this.terminatedFlag = true;
      FakeWorker.terminated += 1;
    }
  }

  deliver(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  fail(): void {
    this.onerror?.(new Event("error"));
  }
}

function makeClient(options: { defaultTimeoutMs?: number } = {}): {
  client: FormulaWorkerClient;
  fakes: FakeWorker[];
} {
  FakeWorker.reset();
  const fakes: FakeWorker[] = [];
  const client = new FormulaWorkerClient({
    defaultTimeoutMs: options.defaultTimeoutMs,
    createWorker: () => {
      const fake = new FakeWorker();
      fakes.push(fake);
      return fake as unknown as Worker;
    },
  });
  return { client, fakes };
}

function latestFake(fakes: FakeWorker[]): FakeWorker {
  const fake = fakes[fakes.length - 1];
  if (!fake) {
    throw new Error("测试错误：没有 FakeWorker");
  }
  return fake;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// ---------------------------------------------------------------------------
// Oracle A 固件（与 T007 相同：=A2+B2，3 案例，3 变异体，手工 K=3、score=100）
// ---------------------------------------------------------------------------

function oracleAPayload(): WorkerRunPayload {
  const grid: Grid = [
    [null, null, null],
    [1, 2, null],
    [3, 4, null],
  ];
  const cases: TestCase[] = [
    { id: "A-c1", inputPatch: {}, formulaCell: "C2", expected: 3, tags: [], note: "" },
    { id: "A-c2", inputPatch: { B2: 10 }, formulaCell: "C2", expected: 11, tags: [], note: "" },
    { id: "A-c3", inputPatch: {}, formulaCell: "C3", expected: 7, tags: [], note: "" },
  ];
  const mutants = generateMutants("=A2+B2", gridBoundsOf(grid), {
    formulaCells: ["C2", "C3"],
  });
  return { formula: "=A2+B2", grid, cases, mutants };
}

// ---------------------------------------------------------------------------
// protocol
// ---------------------------------------------------------------------------

describe("protocol：消息结构校验", () => {
  it("接受四种合法消息", () => {
    expect(
      isWorkerMessage({ kind: "started", jobId: "job-1", revision: 1 }),
    ).toBe(true);
    expect(
      isWorkerMessage({
        kind: "baseline",
        jobId: "job-1",
        revision: 1,
        baseline: { status: "PASS", cases: [] },
        engineVersion: "3.5.0",
      }),
    ).toBe(true);
    expect(
      isWorkerMessage({
        kind: "result",
        jobId: "job-1",
        revision: 1,
        report: { schemaVersion: "formulawitness.report/1" },
      }),
    ).toBe(true);
    expect(
      isWorkerMessage({
        kind: "error",
        jobId: "job-1",
        revision: 1,
        message: "boom",
      }),
    ).toBe(true);
  });

  it("拒绝非法消息", () => {
    expect(isWorkerMessage(null)).toBe(false);
    expect(isWorkerMessage({})).toBe(false);
    expect(isWorkerMessage({ kind: "run", jobId: "job-1", revision: 1 })).toBe(
      false,
    );
    expect(
      isWorkerMessage({ kind: "started", jobId: "job-1" }),
    ).toBe(false);
    expect(
      isWorkerMessage({
        kind: "baseline",
        jobId: "job-1",
        revision: 1,
        baseline: { status: "PASS", cases: [] },
      }),
    ).toBe(false);
    expect(
      isWorkerMessage({
        kind: "result",
        jobId: "job-1",
        revision: 1,
        report: {},
      }),
    ).toBe(false);
    expect(
      isWorkerMessage({ kind: "error", jobId: "job-1", revision: 1 }),
    ).toBe(false);
  });

  it("isCurrentMessage：jobId 与 revision 都一致才算当前", () => {
    const message: WorkerMessage = {
      kind: "started",
      jobId: "job-2",
      revision: 2,
    };
    expect(isCurrentMessage(message, "job-2", 2)).toBe(true);
    expect(isCurrentMessage(message, "job-2", 1)).toBe(false);
    expect(isCurrentMessage(message, "job-1", 2)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// worker-client（FakeWorker）
// ---------------------------------------------------------------------------

describe("worker-client：成功运行", () => {
  it("started→baseline→result，outcome completed，Worker 始终 1 个", async () => {
    const progress: Array<{ jobId: string; revision: number }> = [];
    FakeWorker.reset();
    const fakes: FakeWorker[] = [];
    const client = new FormulaWorkerClient({
      createWorker: () => {
        const fake = new FakeWorker();
        fakes.push(fake);
        return fake as unknown as Worker;
      },
      onProgress: (event) => {
        progress.push({ jobId: event.jobId, revision: event.revision });
      },
    });
    expect(client.liveWorkerCount).toBe(1);

    const payload = oracleAPayload();
    const promise = client.run(payload);
    const fake = latestFake(fakes);
    expect(fake.posted).toHaveLength(1);
    const request = fake.posted[0] as {
      kind: string;
      jobId: string;
      revision: number;
    };
    expect(request.kind).toBe("run");
    expect(request.jobId).toBe("job-1");
    expect(request.revision).toBe(1);

    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: payload.formula,
      baseline: { status: "PASS", cases: [] },
      mutants: [],
      limitations: [],
    });
    fake.deliver({ kind: "started", jobId: "job-1", revision: 1 });
    fake.deliver({
      kind: "baseline",
      jobId: "job-1",
      revision: 1,
      baseline: { status: "PASS", cases: [] },
      engineVersion: "3.5.0",
    });
    fake.deliver({ kind: "result", jobId: "job-1", revision: 1, report });

    const outcome: RunOutcome = await promise;
    expect(outcome.status).toBe("completed");
    expect(outcome.report).toBe(report);
    expect(outcome.jobId).toBe("job-1");
    expect(outcome.revision).toBe(1);
    expect(progress).toEqual([{ jobId: "job-1", revision: 1 }]);
    expect(client.liveWorkerCount).toBe(1);
    expect(FakeWorker.created).toBe(1);
    expect(FakeWorker.terminated).toBe(0);
    client.dispose();
  });
});

describe("worker-client：取消与迟到结果", () => {
  it("新任务自动取消旧任务，旧任务的迟到结果被丢弃", async () => {
    const { client, fakes } = makeClient();
    const payload = oracleAPayload();

    const first = client.run(payload);
    const second = client.run(payload);
    const firstOutcome = await first;
    expect(firstOutcome.status).toBe("cancelled");
    expect(firstOutcome.report).toBeNull();

    // 旧任务（job-1）的结果随后到达：revision 不一致，必须丢弃。
    let secondSettled = false;
    void second.then(() => {
      secondSettled = true;
    });
    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: payload.formula,
      baseline: { status: "PASS", cases: [] },
      mutants: [],
      limitations: [],
    });
    latestFake(fakes).deliver({
      kind: "result",
      jobId: "job-1",
      revision: 1,
      report,
    });
    await sleep(20);
    expect(secondSettled).toBe(false);

    // 当前任务（job-2）的结果正常结算。
    latestFake(fakes).deliver({
      kind: "result",
      jobId: "job-2",
      revision: 2,
      report,
    });
    const secondOutcome = await second;
    expect(secondOutcome.status).toBe("completed");
    expect(secondOutcome.report).toBe(report);
    expect(client.liveWorkerCount).toBe(1);
    client.dispose();
  });

  it("cancel()：进行中任务以 cancelled 结算，Worker 终止并重建，迟到结果丢弃", async () => {
    const { client, fakes } = makeClient();
    const payload = oracleAPayload();

    const promise = client.run(payload);
    const oldFake = latestFake(fakes);
    client.cancel();
    const outcome = await promise;
    expect(outcome.status).toBe("cancelled");
    expect(outcome.report).toBeNull();
    expect(oldFake.terminatedFlag).toBe(true);
    expect(FakeWorker.created).toBe(2);
    expect(FakeWorker.terminated).toBe(1);
    expect(client.liveWorkerCount).toBe(1);

    // 旧 Worker 的迟到结果到达：revision 已 +1，丢弃，不抛错。
    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: payload.formula,
      baseline: { status: "PASS", cases: [] },
      mutants: [],
      limitations: [],
    });
    oldFake.deliver({ kind: "result", jobId: "job-1", revision: 1, report });
    await sleep(10);
    expect(client.liveWorkerCount).toBe(1);

    // 重建后的 Worker 能正常跑新任务。
    const second = client.run(payload);
    latestFake(fakes).deliver({
      kind: "result",
      jobId: "job-2",
      revision: 3,
      report,
    });
    const secondOutcome = await second;
    expect(secondOutcome.status).toBe("completed");
    client.dispose();
  });
});

describe("worker-client：超时", () => {
  it("未收到基线即超时：全部变异体 TIMEOUT，score null，Worker 重建", async () => {
    const { client, fakes } = makeClient();
    const payload = oracleAPayload();
    const mutantCount = payload.mutants.length;
    expect(mutantCount).toBeGreaterThan(0);

    const outcome = await client.run({ ...payload, timeoutMs: 15 });
    expect(outcome.status).toBe("timeout");
    expect(outcome.report).not.toBeNull();
    const report = outcome.report as NonNullable<RunOutcome["report"]>;
    expect(report.baseline).toBe("INCOMPLETE");
    expect(report.cases).toEqual([]);
    expect(report.mutants).toHaveLength(mutantCount);
    expect(
      report.mutants.every((mutant) => mutant.status === "TIMEOUT"),
    ).toBe(true);
    expect(report.counts.TIMEOUT).toBe(mutantCount);
    expect(report.mutationScore).toBeNull();
    expect(report.engineVersion).toBe("unknown");
    expect(report.limitations[0]).toContain("超时");
    expect(FakeWorker.created).toBe(2);
    expect(FakeWorker.terminated).toBe(1);
    expect(client.liveWorkerCount).toBe(1);
    expect(fakes).toHaveLength(2);
    client.dispose();
  });

  it("已收到基线 PASS 再超时：报告用真实基线，变异体 TIMEOUT", async () => {
    const { client, fakes } = makeClient();
    const payload = oracleAPayload();
    const promise = client.run({ ...payload, timeoutMs: 30 });
    latestFake(fakes).deliver({
      kind: "baseline",
      jobId: "job-1",
      revision: 1,
      baseline: {
        status: "PASS",
        cases: [
          { caseId: "A-c1", actual: 3, expected: 3, pass: true },
        ],
      },
      engineVersion: "3.5.0",
    });
    const outcome = await promise;
    expect(outcome.status).toBe("timeout");
    const report = outcome.report as NonNullable<RunOutcome["report"]>;
    expect(report.baseline).toBe("PASS");
    expect(report.cases).toHaveLength(1);
    expect(report.engineVersion).toBe("3.5.0");
    expect(report.mutants).toHaveLength(payload.mutants.length);
    expect(
      report.mutants.every((mutant) => mutant.status === "TIMEOUT"),
    ).toBe(true);
    expect(report.mutationScore).toBeNull();
    client.dispose();
  });

  it("已收到基线 FAIL 再超时：变异体不执行，mutants 为空", async () => {
    const { client, fakes } = makeClient();
    const payload = oracleAPayload();
    const promise = client.run({ ...payload, timeoutMs: 30 });
    latestFake(fakes).deliver({
      kind: "baseline",
      jobId: "job-1",
      revision: 1,
      baseline: {
        status: "FAIL",
        cases: [
          { caseId: "A-c1", actual: 0, expected: 3, pass: false },
        ],
      },
      engineVersion: "3.5.0",
    });
    const outcome = await promise;
    expect(outcome.status).toBe("timeout");
    const report = outcome.report as NonNullable<RunOutcome["report"]>;
    expect(report.baseline).toBe("FAIL");
    expect(report.mutants).toEqual([]);
    expect(report.counts.TIMEOUT).toBe(0);
    expect(report.mutationScore).toBeNull();
    client.dispose();
  });
});

describe("worker-client：错误与校验", () => {
  it("Worker 回 error：run() 拒绝", async () => {
    const { client, fakes } = makeClient();
    const promise = client.run(oracleAPayload());
    latestFake(fakes).deliver({
      kind: "error",
      jobId: "job-1",
      revision: 1,
      message: "引擎初始化失败",
    });
    await expect(promise).rejects.toThrow("引擎初始化失败");
    expect(client.liveWorkerCount).toBe(1);
    client.dispose();
  });

  it("Worker 未捕获错误：run() 拒绝，Worker 重建", async () => {
    const { client, fakes } = makeClient();
    const promise = client.run(oracleAPayload());
    latestFake(fakes).fail();
    await expect(promise).rejects.toThrow("未捕获错误");
    expect(FakeWorker.created).toBe(2);
    expect(FakeWorker.terminated).toBe(1);
    expect(client.liveWorkerCount).toBe(1);
    client.dispose();
  });

  it("P2-4：无进行中任务时 Worker 报错，同样终止并重建 Worker", async () => {
    const { client, fakes } = makeClient();
    expect(client.liveWorkerCount).toBe(1);
    // 空闲时触发未捕获错误：旧实现直接返回，留下一个已死的 Worker。
    latestFake(fakes).fail();
    expect(FakeWorker.created).toBe(2);
    expect(FakeWorker.terminated).toBe(1);
    expect(client.liveWorkerCount).toBe(1);
    // 新 Worker 可用：下一次 run() 直接发给新 Worker，不必等 30s 超时。
    const promise = client.run(oracleAPayload());
    expect(latestFake(fakes).posted).toHaveLength(1);
    latestFake(fakes).deliver({
      kind: "started",
      jobId: "job-1",
      revision: 1,
    });
    client.dispose();
    await expect(promise).resolves.toMatchObject({ status: "cancelled" });
  });

  it("timeoutMs 非正数抛 RangeError", () => {
    const { client } = makeClient();
    expect(() =>
      client.run({ ...oracleAPayload(), timeoutMs: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      client.run({ ...oracleAPayload(), timeoutMs: -5 }),
    ).toThrow(RangeError);
    expect(
      () =>
        new FormulaWorkerClient({
          defaultTimeoutMs: 0,
          createWorker: () => new FakeWorker() as unknown as Worker,
        }),
    ).toThrow(RangeError);
    client.dispose();
  });

  it("dispose 后 Worker 数量为 0，之后 run() 重新创建", async () => {
    const { client, fakes } = makeClient();
    client.dispose();
    expect(client.liveWorkerCount).toBe(0);
    const promise = client.run(oracleAPayload());
    expect(client.liveWorkerCount).toBe(1);
    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: "=A2+B2",
      baseline: { status: "PASS", cases: [] },
      mutants: [],
      limitations: [],
    });
    latestFake(fakes).deliver({
      kind: "result",
      jobId: "job-1",
      revision: 1,
      report,
    });
    const outcome = await promise;
    expect(outcome.status).toBe("completed");
    client.dispose();
  });
});

// ---------------------------------------------------------------------------
// formula.worker.ts 真实消息处理
// ---------------------------------------------------------------------------

describe("worker handler：真实执行", () => {
  it("Oracle A：started→baseline→result，K=3、score=100", async () => {
    const posted: WorkerMessage[] = [];
    const handle = createWorkerMessageHandler((message) => {
      posted.push(message);
    });
    handle({
      data: {
        kind: "run",
        jobId: "job-1",
        revision: 1,
        payload: oracleAPayload(),
      },
    });
    await vi.waitFor(
      () => {
        expect(
          posted.filter((message) => message.kind === "result"),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    expect(posted.map((message) => message.kind)).toEqual([
      "started",
      "baseline",
      "result",
    ]);
    const baselineMessage = posted[1] as {
      kind: "baseline";
      baseline: { status: string };
      engineVersion: string;
    };
    expect(baselineMessage.baseline.status).toBe("PASS");
    expect(baselineMessage.engineVersion).toBe("3.5.0");
    const resultMessage = posted[2] as {
      kind: "result";
      report: {
        mutationScore: number | null;
        counts: Record<string, number>;
        mutants: Array<{ status: string }>;
      };
    };
    expect(resultMessage.report.mutants).toHaveLength(3);
    expect(resultMessage.report.counts["KILLED"]).toBe(3);
    expect(resultMessage.report.mutationScore).toBe(100);
  });

  it("非 run 请求被忽略", () => {
    const posted: WorkerMessage[] = [];
    const handle = createWorkerMessageHandler((message) => {
      posted.push(message);
    });
    handle({ data: { kind: "cancel", jobId: "job-1", revision: 1 } });
    handle({ data: null });
    handle({ data: "run" });
    expect(posted).toEqual([]);
  });

  it("畸形请求（缺 payload）时回 error 消息", async () => {
    const posted: WorkerMessage[] = [];
    const handle = createWorkerMessageHandler((message) => {
      posted.push(message);
    });
    // 缺 payload 的 run 请求：handler 读 payload.formula 时抛
    // TypeError，被 catch 转为 error 消息（非法输入本身由
    // runBaseline 返回 INCOMPLETE，不走 error 分支，见 T006 设计）。
    handle({
      data: {
        kind: "run",
        jobId: "job-9",
        revision: 9,
      },
    });
    await vi.waitFor(
      () => {
        expect(
          posted.filter((message) => message.kind === "error"),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    const errorMessage = posted.find(
      (message) => message.kind === "error",
    ) as { kind: "error"; jobId: string; revision: number; message: string };
    expect(errorMessage.jobId).toBe("job-9");
    expect(errorMessage.revision).toBe(9);
    expect(errorMessage.message.length).toBeGreaterThan(0);
  });
});
