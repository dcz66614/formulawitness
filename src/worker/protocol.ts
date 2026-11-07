/**
 * P014 公式试车台 FormulaWitness — Worker 消息契约（T008）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §7.1（单个 Dedicated Web Worker
 * 负责批量变异执行；UI 主线程只管理状态与呈现）、§7.4（API 契约：
 * 请求/响应带 revision 与 jobId，迟到结果丢弃；取消时终止当前 Worker
 * 并创建新 Worker；禁止旧任务覆盖新结果）、§4 FR12（取消后迟到结果
 * 不更新 UI）；实施计划 §2.3（Worker 消息必须携带 revision 与 jobId；
 * 迟到结果丢弃；取消任务必须终止 Worker）、§4（P014-T008）。
 *
 * 职责边界：
 * - 本文件只定义消息类型与结构校验，不做执行、不碰 Worker 实例、
 *   不做任何求值。执行在 formula.worker.ts，宿主侧的状态机在
 *   worker-client.ts。
 * - revision 由宿主（worker-client.ts）拥有并单调递增：每次新任务
 *   与每次取消都 +1。Worker 原样回传收到的 revision 与 jobId；
 *   宿主只接受与当前任务一致的消息，其余一律丢弃（迟到结果）。
 * - 取消不经过消息：宿主直接 terminate() 当前 Worker 并创建新
 *   Worker（项目书 §7.4），因此协议里没有 cancel 请求类型。
 * - 超时也不经过消息：宿主侧计时器到期即终止 Worker 并合成
 *   TIMEOUT 报告（见 worker-client.ts）。
 */
import type { BaselineResult } from "../core/compare.js";
import type { ArgumentSeparator } from "../core/formula-policy.js";
import type {
  Grid,
  Mutant,
  RunReport,
  TestCase,
} from "../core/types.js";

// ---------------------------------------------------------------------------
// 请求（宿主 → Worker）
// ---------------------------------------------------------------------------

/** 一次批量变异执行的输入。 */
export interface WorkerRunPayload {
  /** 用户粘贴的原公式。 */
  formula: string;
  /** 输入表。 */
  grid: Grid;
  /** 测试案例（含手工期望值）。 */
  cases: TestCase[];
  /** 待执行的变异体列表（由 T005 生成器产出）。 */
  mutants: Mutant[];
  /**
   * 函数参数分隔符（终审 R1 NEW-P2-2 的语法风格选择）；省略时为 ","
   *（Excel 风格）。Worker 内策略校验与引擎求值均按此分隔符执行。
   */
  argumentSeparator?: ArgumentSeparator;
  /**
   * 本次任务的超时上限（毫秒）。省略时用客户端默认值（30_000）。
   * 必须为正数，否则宿主在 run() 时抛 RangeError。
   */
  timeoutMs?: number;
}

/** 宿主发给 Worker 的唯一请求类型。 */
export interface WorkerRunRequest {
  kind: "run";
  /** 本次任务 id（宿主按序生成，如 job-1、job-2）。 */
  jobId: string;
  /** 本次任务的 revision（宿主单调递增）。 */
  revision: number;
  payload: WorkerRunPayload;
}

export type WorkerRequest = WorkerRunRequest;

// ---------------------------------------------------------------------------
// 响应（Worker → 宿主）
// ---------------------------------------------------------------------------

/** Worker 已收到任务，开始执行。 */
export interface WorkerStartedMessage {
  kind: "started";
  jobId: string;
  revision: number;
}

/**
 * 基线执行完成（进度消息）。
 * Worker 先单独跑一次 runBaseline 再跑完整 suite：基线结果既让
 * UI 尽早展示逐例对照，也让宿主在超时合成报告时能用真实的基线
 * 状态（而不是伪造）。成功路径的最终报告仍以 runMutationSuite
 * 的返回为准，两次基线计算是同一确定性调用，结果一致。
 */
export interface WorkerBaselineMessage {
  kind: "baseline";
  jobId: string;
  revision: number;
  baseline: BaselineResult;
  /** 引擎版本（HyperFormula.version），供超时合成报告使用。 */
  engineVersion: string;
}

/** 批量执行完成，附完整 RunReport。 */
export interface WorkerResultMessage {
  kind: "result";
  jobId: string;
  revision: number;
  report: RunReport;
}

/** Worker 侧执行抛错（如输入结构非法导致求值抛错）。 */
export interface WorkerErrorMessage {
  kind: "error";
  jobId: string;
  revision: number;
  message: string;
}

export type WorkerMessage =
  | WorkerStartedMessage
  | WorkerBaselineMessage
  | WorkerResultMessage
  | WorkerErrorMessage;

// ---------------------------------------------------------------------------
// 结构校验与当前性判定
// ---------------------------------------------------------------------------

/** 判断一个未知值是否为 Worker 发来的消息（结构校验，不信任来源）。 */
export function isWorkerMessage(value: unknown): value is WorkerMessage {
  if (!value || typeof value !== "object") {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (typeof record["jobId"] !== "string") {
    return false;
  }
  if (typeof record["revision"] !== "number") {
    return false;
  }
  switch (record["kind"]) {
    case "started":
      return true;
    case "baseline":
      return (
        typeof record["baseline"] === "object" &&
        record["baseline"] !== null &&
        typeof (record["baseline"] as Record<string, unknown>)["status"] ===
          "string" &&
        typeof record["engineVersion"] === "string"
      );
    case "result":
      return (
        typeof record["report"] === "object" &&
        record["report"] !== null &&
        typeof (record["report"] as Record<string, unknown>)[
          "schemaVersion"
        ] === "string"
      );
    case "error":
      return typeof record["message"] === "string";
    default:
      return false;
  }
}

/**
 * 判断一条消息是否属于当前任务：jobId 与 revision 都必须与宿主
 * 当前任务一致。任一不一致即为迟到结果（旧任务在取消/超时/被
 * 新任务取代后才到达），宿主必须丢弃，不得更新 UI。
 */
export function isCurrentMessage(
  message: WorkerMessage,
  jobId: string,
  revision: number,
): boolean {
  return message.jobId === jobId && message.revision === revision;
}
