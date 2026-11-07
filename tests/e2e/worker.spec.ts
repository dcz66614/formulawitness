/**
 * P014-T008 E2E：真实 Dedicated Worker（浏览器内）。
 *
 * 通过 vite dev 加载源码模块，在真实浏览器里创建
 * FormulaWorkerClient（默认工厂 → 真实 Dedicated Worker），验证：
 * - Oracle A 批量运行成功（K=3、score=100）；
 * - 取消后旧任务以 cancelled 结算且不带报告（UI 不更新），
 *   重建后的 Worker 能正常跑新任务。
 *
 * 超时与迟到结果丢弃的确定性验证在 tests/unit/worker.test.ts
 * （FakeWorker 注入；真实线程里无法可靠地让 worker 在指定时间
 * 内不响应）。T011 的 ≥12 条 E2E 会覆盖 UI 层的取消/清空流程。
 */
import { expect, test } from "@playwright/test";
import type { WorkerRunPayload } from "../../src/worker/protocol.js";

/**
 * 预热：vite dev 首次加载 worker 客户端时，会对 hyperformula 做依赖
 * 优化并整页重载一次（表现为执行上下文被销毁）；先触发一次，后续
 * 测试不再受影响。node_modules/.vite 缓存命中时本次预热无重载。
 */
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto("/");
    // 构造客户端并跑一次任务：只有真实创建 Worker、加载
    // formula.worker.ts 及其引擎 import 时，vite dev 才会对
    // hyperformula 做依赖优化并整页重载一次；光 import 客户端
    // 模块触不到这一步。
    await page.evaluate(async () => {
      // 路径用变量：绝对路径 /src/... 只在 dev 服务器上存在，
      // tsc 无法解析字面量模块路径；类型用相对路径补齐。
      const clientPath = "/src/worker/worker-client.ts";
      const { FormulaWorkerClient } = (await import(
        clientPath
      )) as unknown as {
        FormulaWorkerClient: typeof import("../../src/worker/worker-client.js").FormulaWorkerClient;
      };
      const client = new FormulaWorkerClient();
      try {
        await client.run({
          formula: "=1+1",
          grid: [[null]],
          cases: [],
          mutants: [],
        });
      } catch {
        // 重载或超时导致的失败都忽略，预热目的只是触发优化。
      }
      client.dispose();
    });
  } catch {
    // 整页重载导致的执行上下文销毁是预期的，忽略。
  } finally {
    await page.goto("/").catch(() => undefined);
    await context.close();
  }
});

// Oracle A 固件（与 T007 单元测试相同；page.evaluate 的参数需可序列化）。
// 显式类型注解：否则 evaluate 的参数类型推断会把空 inputPatch: {}
// 归一化为 { B2?: undefined }，与 Record<string, Value> 不兼容。
const ORACLE_A: WorkerRunPayload = {
  formula: "=A2+B2",
  grid: [
    [null, null, null],
    [1, 2, null],
    [3, 4, null],
  ],
  cases: [
    { id: "A-c1", inputPatch: {}, formulaCell: "C2", expected: 3, tags: [], note: "" },
    { id: "A-c2", inputPatch: { B2: 10 }, formulaCell: "C2", expected: 11, tags: [], note: "" },
    { id: "A-c3", inputPatch: {}, formulaCell: "C3", expected: 7, tags: [], note: "" },
  ],
  // M03-001 =A2-B2、M06-001 =$A$2+B2、M06-002 =A2+$B$2（手工枚举，见 T007）。
  mutants: [
    { id: "M03-001", operator: "M03", formula: "=A2-B2", changedSpan: [3, 4], explanation: "M03：+ → -" },
    { id: "M06-001", operator: "M06", formula: "=$A$2+B2", changedSpan: [1, 4], explanation: "M06：A2 → $A$2" },
    { id: "M06-002", operator: "M06", formula: "=A2+$B$2", changedSpan: [4, 7], explanation: "M06：B2 → $B$2" },
  ],
};

test("真实 Worker：Oracle A 批量运行成功", async ({ page }) => {
  await page.goto("/");
  const outcome = await page.evaluate(async (fixture) => {
    const clientPath = "/src/worker/worker-client.ts";
    const { FormulaWorkerClient } = (await import(clientPath)) as unknown as {
      FormulaWorkerClient: typeof import("../../src/worker/worker-client.js").FormulaWorkerClient;
    };
    const client = new FormulaWorkerClient();
    try {
      const result = await client.run(fixture);
      return {
        status: result.status,
        score: result.report?.mutationScore ?? null,
        killed: result.report?.counts.KILLED ?? null,
        mutants: result.report?.mutants.length ?? null,
        baseline: result.report?.baseline ?? null,
        liveBeforeDispose: client.liveWorkerCount,
      };
    } finally {
      client.dispose();
    }
  }, ORACLE_A);
  expect(outcome.status).toBe("completed");
  expect(outcome.baseline).toBe("PASS");
  expect(outcome.mutants).toBe(3);
  expect(outcome.killed).toBe(3);
  expect(outcome.score).toBe(100);
  expect(outcome.liveBeforeDispose).toBe(1);
});

test("真实 Worker：取消后旧任务不更新，重建后可再跑", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async (fixture) => {
    const clientPath = "/src/worker/worker-client.ts";
    const { FormulaWorkerClient } = (await import(clientPath)) as unknown as {
      FormulaWorkerClient: typeof import("../../src/worker/worker-client.js").FormulaWorkerClient;
    };
    const client = new FormulaWorkerClient();
    const first = client.run(fixture);
    // 同一 JS 任务内立即取消：Worker 尚未收到 run 消息，旧任务
    // 必以 cancelled 结算，不会产生任何结果更新。
    client.cancel();
    const firstOutcome = await first;
    const secondOutcome = await client.run(fixture);
    const live = client.liveWorkerCount;
    client.dispose();
    return {
      cancelled: firstOutcome.status,
      cancelledReport: firstOutcome.report,
      second: secondOutcome.status,
      secondScore: secondOutcome.report?.mutationScore ?? null,
      secondKilled: secondOutcome.report?.counts.KILLED ?? null,
      live,
    };
  }, ORACLE_A);
  expect(result.cancelled).toBe("cancelled");
  expect(result.cancelledReport).toBeNull();
  expect(result.second).toBe("completed");
  expect(result.secondScore).toBe(100);
  expect(result.secondKilled).toBe(3);
  expect(result.live).toBe(1);
});
