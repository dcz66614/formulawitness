/**
 * P014-T011 性能计时探针/脚本（不属于 `npm test` 套件：文件名不含
 * `.test.`，vitest 默认 include 不会收录；由主控/T011 显式执行）。
 *
 * 场景：64 mutants × 12 cases（项目书 §8.2 性能目标，门槛 P95 ≤ 1.5s）。
 * 计时对象：`runMutationSuite` 全流程（含基线门禁 + 逐变异体逐案例
 * 执行 + 分类 + 报告组装），与 Worker 内执行的路径一致。
 *
 * 用法：
 *   npx esbuild tests/perf/p95-timing.ts --bundle --platform=node \
 *     --format=esm --outfile=/tmp/p95-timing.mjs && node /tmp/p95-timing.mjs
 * 输出：控制台统计 + BEGIN/END 标记之间的 JSON（调用方用 shell 提取
 * 存为 evidence/test-logs/p95-2026-11-06.json；脚本本身不写文件、
 * 不引用 node 模块，因项目未装 @types/node 且 tsconfig 不含 node 类型）。
 */
import { generateMutants } from "../../src/core/mutators.js";
import { runMutationSuite } from "../../src/core/mutation-runner.js";
import type { Grid, TestCase } from "../../src/core/types.js";

// ---------------------------------------------------------------------------
// 场景：变异点丰富的公式（比较/算术/范围/引用/常量全覆盖）
// ---------------------------------------------------------------------------
const FORMULA =
  "=IF(AND(SUM(A3:A6)>=10,MAX(B3:B6)<=50),A3+B3+C3+D3+E3+F3+G3+H3+1+2+3+4+5+6+7+8+9+10+11,0)";

// 6 行 × 8 列：每行 A=3,B=10,C=3,D=10,E=3,F=10,G=3,H=10
// 基准：SUM(A3:A6)=12≥10，MAX(B3:B6)=10≤50 → 真分支
// A3+B3+C3+D3+E3+F3+G3+H3=52，常量 1..11 之和=66 → 118
const ROW: (number | null)[] = [3, 10, 3, 10, 3, 10, 3, 10];
const GRID: Grid = [
  [null, null, null, null, null, null, null, null],
  [null, null, null, null, null, null, null, null],
  [...ROW],
  [...ROW],
  [...ROW],
  [...ROW],
  [...ROW],
];

function tc(
  id: string,
  inputPatch: Record<string, number>,
  formulaCell: string,
  expected: number,
): TestCase {
  return { id, inputPatch, formulaCell, expected, tags: ["perf"], note: "" };
}

// 12 个案例（期望值全部手工推导，见文件头注释的基准算式）：
const CASES: TestCase[] = [
  tc("p-c01", {}, "C2", 118), // 基准
  tc("p-c02", { B3: 20 }, "C2", 128), // B2 20：和 62+66
  tc("p-c03", { A3: 0 }, "C2", 0), // SUM=9 <10 → 假分支
  tc("p-c04", { B3: 60 }, "C2", 0), // MAX=60 >50 → 假分支
  tc("p-c05", { A6: 0 }, "C2", 0), // SUM=9 <10 → 假分支
  tc("p-c06", { C3: 100 }, "C2", 215), // 和 149+66
  tc("p-c07", {}, "C3", 118), // 平移一行：A3:A6/B3:B6 同样满足条件
  tc("p-c08", { A4: 0 }, "C3", 0), // 平移后 SUM(A3:A6)=9 → 假分支
  tc("p-c09", { D3: 0 }, "C2", 108), // 和 42+66
  tc("p-c10", { H3: 100 }, "C2", 208), // 和 142+66
  tc("p-c11", { B6: 51 }, "C2", 0), // MAX=51 >50 → 假分支
  tc("p-c12", { A3: 10 }, "C2", 125), // SUM=19；和 59+66
];

const RUNS = 21;

function percentile(sorted: number[], p: number): number {
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, index)] ?? 0;
}

async function main(): Promise<void> {
  const formulaCells = [...new Set(CASES.map((c) => c.formulaCell))];
  const mutants = generateMutants(FORMULA, { rows: 7, cols: 8 }, { formulaCells });
  // 终审 R1 要求：性能场景必须是 64 个变异体 × 12 个案例；生成数不足
  // 64 即场景失效（门槛 P95 ≤ 1.5s 只对 64 变异体有意义），直接失败。
  if (mutants.length !== 64) {
    throw new Error(
      `性能场景变异体数量异常：期望 64，实际 ${mutants.length}`,
    );
  }
  const byOperator = new Map<string, number>();
  for (const m of mutants) {
    byOperator.set(m.operator, (byOperator.get(m.operator) ?? 0) + 1);
  }
  console.log(`mutants: ${mutants.length}`);
  console.log(
    `by operator: ${[...byOperator.entries()].map(([k, v]) => `${k}=${v}`).join(" ")}`,
  );
  console.log(`cases: ${CASES.length}`);

  // 预热一次（排除 JIT/首次加载），不计入统计。
  const warm = await runMutationSuite(FORMULA, GRID, CASES, mutants);
  console.log(
    `warmup: baseline=${warm.baseline} mutants=${warm.mutants.length} score=${warm.mutationScore}`,
  );
  if (warm.baseline !== "PASS") {
    throw new Error(`预热基线未通过：${warm.baseline}，计时无意义`);
  }
  if (warm.mutants.length !== mutants.length) {
    throw new Error(
      `变异体执行数不一致：生成 ${mutants.length}，报告 ${warm.mutants.length}`,
    );
  }

  const durations: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    const report = await runMutationSuite(FORMULA, GRID, CASES, mutants);
    const ms = performance.now() - start;
    durations.push(ms);
    if (report.baseline !== "PASS" || report.mutants.length !== mutants.length) {
      throw new Error(
        `第 ${i + 1} 次运行异常：baseline=${report.baseline} mutants=${report.mutants.length}`,
      );
    }
    console.log(`run ${String(i + 1).padStart(2, "0")}: ${ms.toFixed(1)} ms`);
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const sum = durations.reduce((a, b) => a + b, 0);
  const stats = {
    scenario: "64 mutants x 12 cases",
    formula: FORMULA,
    mutants: mutants.length,
    byOperator: Object.fromEntries(byOperator),
    cases: CASES.length,
    runs: RUNS,
    thresholdMs: 1500,
    durationsMs: durations.map((d) => Number(d.toFixed(1))),
    meanMs: Number((sum / durations.length).toFixed(1)),
    medianMs: Number(percentile(sorted, 50).toFixed(1)),
    p95Ms: Number(percentile(sorted, 95).toFixed(1)),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(1)),
    minMs: Number((sorted[0] ?? 0).toFixed(1)),
    pass: percentile(sorted, 95) <= 1500,
    engine: "Hyperformula (shared EvaluationSession, same as production runner)",
    generatedAt: new Date().toISOString(),
  };
  console.log("--- P95 JSON BEGIN ---");
  console.log(JSON.stringify(stats, null, 2));
  console.log("--- P95 JSON END ---");
  console.log(
    "提示：用 shell 从本次输出提取 BEGIN/END 之间的 JSON 存为 evidence/test-logs/p95-2026-11-06.json（脚本本身不写文件，避免引入 node 类型依赖）。",
  );
}

await main();
