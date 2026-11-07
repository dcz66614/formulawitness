/**
 * P014 公式试车台 FormulaWitness — Worker 宿主侧客户端（T008）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §7.1（单个 Dedicated Web Worker；
 * UI 主线程只管理状态与呈现）、§7.4（请求/响应带 revision 与 jobId，
 * 迟到结果丢弃；取消时终止当前 Worker 并创建新 Worker；禁止旧任务
 * 覆盖新结果）、§4 FR12（取消后迟到结果不更新 UI）、§5.4（TIMEOUT
 * 不进入 mutation score 分母）；实施计划 §2.3、§4（P014-T008）；
 * handoff P014-T007 §6（TIMEOUT 本层不产出，由 T008 Worker 层实现）。
 *
 * 职责边界：
 * - 本文件只管理 Worker 生命周期与任务状态机：创建/终止/重建
 *   Worker、revision 与 jobId 分配、迟到结果丢弃、取消、超时合成
 *   报告。本文件不做任何求值、分类、评分——执行与分类全部在
 *   Worker 内复用 T006/T007，报告组装复用 report.ts。
 * - 任意时刻最多 1 个存活 Worker（构造函数即创建一个；取消与
 *   超时都是“终止当前 + 立即创建新 Worker”；dispose 后为 0）。
 * - 任务结果以 Promise<RunOutcome> 结算：completed 带完整报告；
 *   cancelled 与 error 不带报告（UI 不更新）；timeout 带合成的
 *   TIMEOUT 报告（见 buildTimeoutReport）。迟到消息不触发任何
 *   回调、不更新任何状态。
 */
import type { BaselineResult } from "../core/compare.js";
import { buildRunReport } from "../core/report.js";
import type {
  MutantResult,
  RunReport,
} from "../core/types.js";
import {
  isWorkerMessage,
  type WorkerMessage,
  type WorkerRunPayload,
  type WorkerRunRequest,
} from "./protocol.js";

/** 默认超时上限（毫秒）。项目书未冻结数值；P95 目标为 64×12 ≤ 1.5s，30s 为宽松安全网，T011 计时后可再调。 */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** 一次任务的结算结果。 */
export interface RunOutcome {
  /** completed：Worker 回传完整报告；cancelled：被取消或被新任务取代；timeout：超时，报告为合成的 TIMEOUT 报告；error：Worker 回传 error。 */
  status: "completed" | "cancelled" | "timeout" | "error";
  /** completed 与 timeout 时为报告；cancelled 与 error 时为 null（UI 不更新）。 */
  report: RunReport | null;
  jobId: string;
  revision: number;
  /** cancelled / timeout / error 时的中文原因；completed 时为 undefined。 */
  message?: string;
}

/** 基线进度回调的入参（供 T009 UI 尽早展示逐例对照）。 */
export interface BaselineProgressEvent {
  jobId: string;
  revision: number;
  baseline: BaselineResult;
  engineVersion: string;
}

export interface FormulaWorkerClientOptions {
  /** Worker 工厂（默认创建真实 Dedicated Worker；单元测试注入 FakeWorker）。 */
  createWorker?: () => Worker;
  /** payload 未指定 timeoutMs 时的默认值（毫秒，必须为正数）。 */
  defaultTimeoutMs?: number;
  /** 收到当前任务的 baseline 进度时调用；迟到任务的进度不调用。 */
  onProgress?: (event: BaselineProgressEvent) => void;
}

/** 进行中的任务。 */
interface PendingJob {
  jobId: string;
  revision: number;
  payload: WorkerRunPayload;
  resolve: (outcome: RunOutcome) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  /** 已收到的基线进度（超时合成报告时用；未收到时为 null）。 */
  baseline: BaselineResult | null;
  engineVersion: string | null;
}

/** 默认 Worker 工厂：Vite 会把 new Worker(new URL(...)) 打包为独立 chunk。 */
function defaultCreateWorker(): Worker {
  return new Worker(new URL("./formula.worker.ts", import.meta.url), {
    type: "module",
  });
}

/**
 * Worker 宿主侧客户端：任意时刻最多 1 个存活 Worker。
 *
 * 使用方式（T009 UI）：
 * - `await client.run(payload)`：返回 completed / cancelled / timeout
 *   的 outcome；cancelled 与 timeout 时按 outcome.status 决定是否
 *   更新 UI，cancelled 时 report 为 null，UI 不更新。
 * - `client.cancel()`：终止当前 Worker 并创建新 Worker，进行中的
 *   任务以 cancelled 结算；之后到达的旧任务消息按 revision 丢弃。
 * - `client.dispose()`：取消进行中任务并终止 Worker（不再重建）。
 */
export class FormulaWorkerClient {
  private readonly createWorker: () => Worker;
  private readonly defaultTimeoutMs: number;
  private readonly onProgress?: (
    event: BaselineProgressEvent,
  ) => void;

  private worker: Worker | null = null;
  private workerCount = 0;
  private revision = 0;
  private jobSeq = 0;
  private current: PendingJob | null = null;

  constructor(options: FormulaWorkerClientOptions = {}) {
    const defaultTimeoutMs =
      options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (defaultTimeoutMs <= 0) {
      throw new RangeError(
        `defaultTimeoutMs 必须为正数，收到 ${String(defaultTimeoutMs)}`,
      );
    }
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.createWorker = options.createWorker ?? defaultCreateWorker;
    this.onProgress = options.onProgress;
    this.spawnWorker();
  }

  /** 当前存活的 Worker 数量：正常为 1，dispose 后为 0。 */
  get liveWorkerCount(): number {
    return this.workerCount;
  }

  /** 当前 revision（每次新任务与每次取消都 +1）。 */
  get currentRevision(): number {
    return this.revision;
  }

  /**
   * 提交一次批量变异执行。
   * 若有任务进行中，先以 cancelled 结算旧任务（旧任务的迟到结果
   * 随后到达时按 revision 丢弃，UI 不更新）。
   */
  run(payload: WorkerRunPayload): Promise<RunOutcome> {
    const timeoutMs = payload.timeoutMs ?? this.defaultTimeoutMs;
    if (timeoutMs <= 0) {
      throw new RangeError(
        `timeoutMs 必须为正数，收到 ${String(timeoutMs)}`,
      );
    }
    if (this.current !== null) {
      this.cancelCurrent("新任务开始，旧任务已取消");
    }
    this.revision += 1;
    this.jobSeq += 1;
    const jobId = `job-${String(this.jobSeq)}`;
    const revision = this.revision;
    if (this.worker === null) {
      this.spawnWorker();
    }
    const worker = this.worker as Worker;
    const request: WorkerRunRequest = {
      kind: "run",
      jobId,
      revision,
      payload,
    };
    return new Promise<RunOutcome>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.handleTimeout();
      }, timeoutMs);
      this.current = {
        jobId,
        revision,
        payload,
        resolve,
        reject,
        timer,
        baseline: null,
        engineVersion: null,
      };
      worker.postMessage(request);
    });
  }

  /**
   * 取消进行中的任务：以 cancelled 结算，终止当前 Worker 并创建
   * 新 Worker，revision +1 使已发出的迟到结果失效。
   * 无进行中任务时同样终止并重建 Worker（保持“始终 1 个 Worker”）。
   */
  cancel(): void {
    this.cancelCurrent("任务已取消");
    this.revision += 1;
    this.terminateWorker();
    this.spawnWorker();
  }

  /** 取消进行中任务并终止 Worker（不再重建）；此后 run() 会重新创建。 */
  dispose(): void {
    this.cancelCurrent("客户端已释放");
    this.terminateWorker();
  }

  // -------------------------------------------------------------------------
  // Worker 生命周期
  // -------------------------------------------------------------------------

  private spawnWorker(): void {
    const worker = this.createWorker();
    this.worker = worker;
    this.workerCount += 1;
    worker.onmessage = (event: MessageEvent): void => {
      this.handleMessage(event.data);
    };
    worker.onerror = (): void => {
      this.handleWorkerError();
    };
  }

  private terminateWorker(): void {
    if (this.worker === null) {
      return;
    }
    this.worker.terminate();
    this.worker = null;
    this.workerCount -= 1;
  }

  // -------------------------------------------------------------------------
  // 消息处理
  // -------------------------------------------------------------------------

  private handleMessage(data: unknown): void {
    if (!isWorkerMessage(data)) {
      return;
    }
    const message: WorkerMessage = data;
    const current = this.current;
    // 迟到结果丢弃：jobId 或 revision 与当前任务不一致的消息一律忽略。
    if (
      current === null ||
      message.jobId !== current.jobId ||
      message.revision !== current.revision
    ) {
      return;
    }
    switch (message.kind) {
      case "started":
        break;
      case "baseline":
        current.baseline = message.baseline;
        current.engineVersion = message.engineVersion;
        this.onProgress?.({
          jobId: message.jobId,
          revision: message.revision,
          baseline: message.baseline,
          engineVersion: message.engineVersion,
        });
        break;
      case "result": {
        this.finishCurrent();
        current.resolve({
          status: "completed",
          report: message.report,
          jobId: current.jobId,
          revision: current.revision,
        });
        break;
      }
      case "error": {
        this.finishCurrent();
        current.reject(new Error(`Worker 执行失败：${message.message}`));
        break;
      }
    }
  }

  /** Worker 未捕获错误：以 error 结算当前任务，并重建 Worker。 */
  private handleWorkerError(): void {
    const current = this.current;
    if (current === null) {
      // P2-4：无进行中任务时同样终止并重建 Worker——否则留下一个已死的
      // Worker，下一次 run() 会向死 Worker 发消息、等到 30s 超时才重建。
      this.terminateWorker();
      this.spawnWorker();
      return;
    }
    this.finishCurrent();
    this.terminateWorker();
    this.spawnWorker();
    current.reject(new Error("Worker 发生未捕获错误，任务未完成"));
  }

  // -------------------------------------------------------------------------
  // 取消与超时
  // -------------------------------------------------------------------------

  private cancelCurrent(reason: string): void {
    const current = this.current;
    if (current === null) {
      return;
    }
    this.finishCurrent();
    current.resolve({
      status: "cancelled",
      report: null,
      jobId: current.jobId,
      revision: current.revision,
      message: reason,
    });
  }

  private finishCurrent(): void {
    const current = this.current;
    if (current === null) {
      return;
    }
    clearTimeout(current.timer);
    this.current = null;
  }

  /**
   * 超时：终止当前 Worker 并创建新 Worker，revision +1 使迟到
   * 结果失效，当前任务以 timeout 结算，报告为合成的 TIMEOUT 报告。
   */
  private handleTimeout(): void {
    const current = this.current;
    if (current === null) {
      return;
    }
    const timeoutMs =
      current.payload.timeoutMs ?? this.defaultTimeoutMs;
    this.finishCurrent();
    this.revision += 1;
    this.terminateWorker();
    this.spawnWorker();
    const report = this.buildTimeoutReport(current, timeoutMs);
    current.resolve({
      status: "timeout",
      report,
      jobId: current.jobId,
      revision: current.revision,
      message: `变异执行在 ${String(timeoutMs)}ms 内未完成`,
    });
  }

  /**
   * 合成 TIMEOUT 报告：
   * - 基线已收到进度时用真实基线；未收到时为 INCOMPLETE（cases 为空，
   *   reason 说明“超时前未收到基线结果”，不伪造逐例结果）。
   * - 基线已知未通过（FAIL/INCOMPLETE）时变异体本就不执行（门禁），
   *   mutants 为空；其余情况（基线通过，或基线未知）全部变异体记
   *   TIMEOUT——基线未知时变异体是否已开始执行同样未知，limitations
   *   必须注明这一点。
   * - engineVersion 未收到进度时为 "unknown"，limitations 注明。
   * - score 由 buildRunReport 按门禁规则计算：基线未通过或 K+S=0
   *   时为 null；TIMEOUT 不进入分母。
   */
  private buildTimeoutReport(
    job: PendingJob,
    timeoutMs: number,
  ): RunReport {
    const baselineReceived = job.baseline !== null;
    const baseline: BaselineResult =
      job.baseline ?? {
        status: "INCOMPLETE",
        cases: [],
        reason: "超时前未收到基线结果",
      };
    // 基线已知未通过 → 门禁关闭，变异体未执行；否则全部记 TIMEOUT。
    const gateClosed = baselineReceived && baseline.status !== "PASS";
    const mutants: MutantResult[] = gateClosed
      ? []
      : job.payload.mutants.map((mutant) => ({
          mutantId: mutant.id,
          status: "TIMEOUT" as const,
          killedByCaseId: null,
          actual: null,
          expected: null,
          reason: `变异执行在 ${String(timeoutMs)}ms 内未完成，记为 TIMEOUT（超时前已完成的变异体结果未知，未单独列出）`,
        }));
    const limitations: string[] = gateClosed
      ? [
          `变异执行超时（${String(timeoutMs)}ms），基线未通过，变异体未执行。`,
          "期望值由你提供；工具不验证业务规则。",
        ]
      : baselineReceived
        ? [
            `变异执行超时（${String(timeoutMs)}ms），全部 ${String(mutants.length)} 个变异体记为 TIMEOUT，不进入 mutation score 分母。`,
            "期望值由你提供；工具不验证业务规则。",
          ]
        : [
            `变异执行超时（${String(timeoutMs)}ms），超时前未收到基线结果，全部 ${String(mutants.length)} 个变异体记为 TIMEOUT（是否已开始执行未知），不进入 mutation score 分母。`,
            "期望值由你提供；工具不验证业务规则。",
          ];
    if (job.engineVersion === null) {
      limitations.push("超时前未收到引擎版本，engineVersion 记为 unknown。");
    }
    return buildRunReport({
      engineVersion: job.engineVersion ?? "unknown",
      originalFormula: job.payload.formula,
      baseline,
      mutants,
      limitations,
    });
  }
}
