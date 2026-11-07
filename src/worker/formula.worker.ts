/**
 * P014 公式试车台 FormulaWitness — Dedicated Web Worker 入口（T008）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §7.1（单个 Dedicated Web Worker
 * 负责批量变异执行）、§7.4（API 契约：runMutationSuite 必须在
 * baseline === PASS 时才进入变异执行；请求/响应带 revision 与 jobId；
 * 取消时终止当前 Worker 并创建新 Worker；禁止旧任务覆盖新结果）、
 * §4 FR12；实施计划 §2.3、§4（P014-T008）；handoff P014-T007 §7
 * （Worker 层传 mutants 列表给 runMutationSuite 即可；TIMEOUT 与
 * 取消由 Worker 层实现）。
 *
 * 职责边界：
 * - 本文件只做 Worker 侧的消息处理：收到 run 请求后先发 started、
 *   再单独跑一次 runBaseline 发 baseline 进度、再调用 T007 的
 *   runMutationSuite 跑完整批量执行并回传报告；执行中抛错时回传
 *   error 消息。本文件不改 core 算法、不做分类、不做评分——全部
 *   复用 T006/T007 的导出函数。
 * - 取消不经过消息：宿主直接 terminate() 本 Worker（项目书 §7.4），
 *   同步执行无法在中途被中断，因此本文件不处理 cancel 请求。
 * - 超时也不在本文件判定：宿主侧计时器到期即终止 Worker 并合成
 *   TIMEOUT 报告（见 worker-client.ts）。本文件只保证：只要任务
 *   完成，结果就一定带有收到的 jobId 与 revision，供宿主判别迟到。
 * - 消息处理逻辑抽成 createWorkerMessageHandler 纯函数：Node 单元
 *   测试可直接 import 并驱动它，无需真实 Worker 线程；浏览器内
 *   由文件底部的环境守卫注册到 DedicatedWorkerGlobalScope。
 */
import { runBaseline } from "../core/compare.js";
import { runMutationSuite } from "../core/mutation-runner.js";
import { ENGINE_VERSION } from "../engine/hyperformula.js";
import type {
  WorkerMessage,
  WorkerRequest,
} from "./protocol.js";

/**
 * 创建 Worker 的 onmessage 处理函数。
 *
 * 流程（收到 kind 为 "run" 的请求时）：
 * 1. 立即回 started（宿主知道任务已被接受）。
 * 2. 单独跑一次 runBaseline，回 baseline 进度（含 engineVersion）：
 *    宿主据此尽早展示逐例对照，且超时合成报告时能用真实基线状态。
 * 3. 调用 runMutationSuite 跑完整批量执行（内部会再次跑基线门禁，
 *    同一确定性调用，结果与第 2 步一致），回 result。
 * 4. 任一步骤抛错 → 回 error 消息（不抛到 Worker 全局）。
 *
 * 非 run 请求一律忽略。处理函数不抛错：异步体内部的错误都被
 * catch 并转为 error 消息。
 */
export function createWorkerMessageHandler(
  postMessage: (message: WorkerMessage) => void,
): (event: { data: unknown }) => void {
  return (event: { data: unknown }): void => {
    const request = event.data as WorkerRequest | null;
    if (!request || typeof request !== "object" || request.kind !== "run") {
      return;
    }
    const { jobId, revision, payload } = request;
    void (async (): Promise<void> => {
      postMessage({ kind: "started", jobId, revision });
      try {
        const baseline = await runBaseline(
          payload.formula,
          payload.grid,
          payload.cases,
          { argumentSeparator: payload.argumentSeparator },
        );
        postMessage({
          kind: "baseline",
          jobId,
          revision,
          baseline,
          engineVersion: ENGINE_VERSION,
        });
        const report = await runMutationSuite(
          payload.formula,
          payload.grid,
          payload.cases,
          payload.mutants,
          { argumentSeparator: payload.argumentSeparator },
        );
        postMessage({ kind: "result", jobId, revision, report });
      } catch (error) {
        postMessage({
          kind: "error",
          jobId,
          revision,
          message:
            error instanceof Error ? error.message : String(error),
        });
      }
    })();
  };
}

// ---------------------------------------------------------------------------
// Dedicated Worker 入口注册（仅在真正的 Worker 全局作用域内执行）
// ---------------------------------------------------------------------------

/**
 * 环境守卫：只在 Dedicated Worker 内注册 onmessage。
 * - 浏览器主线程：globalThis 有 document → 不注册。
 * - Node（含 Vitest node 环境）：globalThis 无 postMessage → 不注册，
 *   单元测试直接 import createWorkerMessageHandler 驱动。
 * - Dedicated Worker：有 postMessage、无 document → 注册。
 */
const workerScope = globalThis as unknown as {
  onmessage?: ((event: { data: unknown }) => void) | null;
  postMessage?: (message: unknown) => void;
  document?: unknown;
};

if (
  typeof workerScope.postMessage === "function" &&
  workerScope.document === undefined
) {
  const postMessage = (message: WorkerMessage): void => {
    workerScope.postMessage?.(message);
  };
  workerScope.onmessage = createWorkerMessageHandler(postMessage);
}
