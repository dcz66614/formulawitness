/**
 * P014 公式试车台 FormulaWitness — 运行报告组装与 Mutation Score（T007）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.4（评分公式：仅当原公式对全部
 * 用户案例通过时计算 MutationScore = K/(K+S)×100%，K 为被杀死的有效
 * 变异体数，S 为存活的有效变异体数；INVALID、TIMEOUT、
 * EQUIVALENT_SUSPECTED 不进入分母；报告必须显示各类计数，不能只展示
 * 百分比）、§7.3（RunReport 类型）、§7.4（API 契约 runMutationSuite）；
 * 实施计划 §2.3、§4（P014-T007）、§7.2（不变量 1、4）。
 *
 * T010 追加：报告导出（PROJECT_BOOK.md §7.4 `exportReport`、§4 FR10、
 * §3 步骤 8、§9 隐私）。导出只读 RunReport、不改组装与评分逻辑；
 * 导出前提示隐私由 UI 层负责（本函数只产出 Blob）。
 *
 * 职责边界：
 * - 本文件只做报告组装与评分计算：计数、score、schemaVersion、
 *   limitations。不做变异生成（T005）、不做变异执行与分类（T007
 *   mutation-runner.ts）、不做报告导出（T010，仅导出部分）。
 * - mutationScore 不做舍入，保留完整浮点值；分母 K+S 为 0 时
 *   （无可计分变异体）score 为 null，不伪造成 0 或 100。
 * - 基线未全部通过时 score 强制为 null（计划 §7.2 不变量 1），
 *   即使调用方传入了非空的 mutants 列表。
 */
import type { BaselineResult } from "./compare.js";
import {
  MUTANT_STATUSES,
  REPORT_SCHEMA_VERSION,
  type MutantResult,
  type MutantStatus,
  type RunReport,
  type Value,
} from "./types.js";

// ---------------------------------------------------------------------------
// 计数
// ---------------------------------------------------------------------------

/** 五类状态计数全部置 0（counts 必须覆盖全部五类，不得只展示百分比）。 */
export function emptyMutantCounts(): Record<MutantStatus, number> {
  const counts = {} as Record<MutantStatus, number>;
  for (const status of MUTANT_STATUSES) {
    counts[status] = 0;
  }
  return counts;
}

/** 按 MutantResult.status 汇总五类计数。 */
export function countMutantResults(
  mutants: MutantResult[],
): Record<MutantStatus, number> {
  const counts = emptyMutantCounts();
  for (const result of mutants) {
    counts[result.status] += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Mutation Score
// ---------------------------------------------------------------------------

/**
 * Mutation Score（PROJECT_BOOK.md §5.4）：
 *   score = K / (K + S) × 100%
 * 其中 K 为被杀死的有效变异体数，S 为存活的有效变异体数。
 * INVALID、TIMEOUT、EQUIVALENT_SUSPECTED 不进入分母（调用方只传
 * K 与 S 即可保证这一点）。
 *
 * 分母为 0 时（K 与 S 均为 0，即没有可计分的变异体）返回 null，
 * 不伪造成 0 或 100。结果不做舍入。
 */
export function computeMutationScore(
  killed: number,
  survived: number,
): number | null {
  if (killed + survived === 0) {
    return null;
  }
  return (killed / (killed + survived)) * 100;
}

// ---------------------------------------------------------------------------
// 报告组装
// ---------------------------------------------------------------------------

/** buildRunReport 的输入。 */
export interface BuildRunReportInput {
  /** 引擎版本（HyperFormula.version，T001 冻结 3.5.0）。 */
  engineVersion: string;
  /** 用户粘贴的原公式。 */
  originalFormula: string;
  /** 基线执行结果（T006 runBaseline 的返回值）。 */
  baseline: BaselineResult;
  /** 变异体执行结果（T007 mutation-runner 的分类结果）。 */
  mutants: MutantResult[];
  /** 报告的 limitations 列表（调用方按实际情况填写）。 */
  limitations: string[];
}

/**
 * 组装 RunReport（PROJECT_BOOK.md §7.3）：
 * - schemaVersion 固定为冻结值 "formulawitness.report/1"；
 * - baseline 与 cases 直接取自基线执行结果；
 * - counts 由 mutants 汇总，覆盖全部五类；
 * - mutationScore 仅在 baseline.status === "PASS" 时计算，否则
 *   强制为 null（计划 §7.2 不变量 1：baseline 不通过 →
 *   mutationScore === null）。
 */
export function buildRunReport(input: BuildRunReportInput): RunReport {
  const counts = countMutantResults(input.mutants);
  const mutationScore =
    input.baseline.status === "PASS"
      ? computeMutationScore(counts.KILLED, counts.SURVIVED)
      : null;
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    engineVersion: input.engineVersion,
    originalFormula: input.originalFormula,
    baseline: input.baseline.status,
    cases: input.baseline.cases,
    mutants: input.mutants,
    mutationScore,
    counts,
    limitations: input.limitations,
  };
}

// ---------------------------------------------------------------------------
// 报告导出（T010；PROJECT_BOOK.md §7.4 exportReport、§4 FR10、§3 步骤 8）
// ---------------------------------------------------------------------------

/** exportReport 支持的两种导出格式（PROJECT_BOOK.md §7.4）。 */
export type ReportFormat = "json" | "markdown";

/** 导出文件的默认文件名（两种格式各一个固定名）。 */
export function exportFileName(format: ReportFormat): string {
  return format === "json"
    ? "formulawitness-report.json"
    : "formulawitness-report.md";
}

/** Markdown 表格单元格内的值：竖线与换行会破坏表格，先转义。 */
function escapeTableCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** Markdown 文本里的值：数字/字符串/布尔/空白/错误码各按原义呈现。 */
function formatReportValue(value: Value): string {
  if (value === null) {
    return "（空白）";
  }
  if (typeof value === "object") {
    return value.error;
  }
  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }
  return String(value);
}

/** 五类状态的中文名（与 UI 的 WitnessPanel 一致）。 */
const MUTANT_STATUS_LABELS: Record<MutantStatus, string> = {
  KILLED: "被杀死",
  SURVIVED: "存活",
  INVALID: "无效",
  TIMEOUT: "超时",
  EQUIVALENT_SUSPECTED: "疑似等价",
};

/** 基线状态的中文说明（机器状态值本身原样保留在文档中）。 */
const BASELINE_LABELS: Record<RunReport["baseline"], string> = {
  PASS: "通过",
  FAIL: "未通过",
  INCOMPLETE: "未完成",
};

/**
 * 把 RunReport 渲染为 Markdown 文本（确定性输出：章节与变异体顺序
 * 固定，同一报告两次导出逐字相同）。
 *
 * 内容与 JSON 导出同一份报告：schemaVersion、引擎版本、原公式、
 * 基线状态与逐例对照、五类计数、变异杀死率（未计算时写明原因）、
 * 每个变异体的分类与 reason、KILLED 的杀死见证、limitations 全文。
 * 末尾附隐私提醒（PROJECT_BOOK.md §9：导出报告可能包含业务数据）。
 */
export function renderReportMarkdown(report: RunReport): string {
  const lines: string[] = [];
  lines.push("# 公式试车台运行报告");
  lines.push("");
  lines.push(`- schemaVersion: ${report.schemaVersion}`);
  lines.push(`- 引擎版本：${report.engineVersion}`);
  lines.push(`- 原公式：\`${report.originalFormula}\``);
  lines.push(
    `- 基线：${report.baseline}（${BASELINE_LABELS[report.baseline]}）`,
  );
  lines.push(
    report.mutationScore === null
      ? "- 变异杀死率：未计算（基线未全部通过，或无可计分的变异体）"
      : `- 变异杀死率：${report.mutationScore}%`,
  );
  lines.push("");
  lines.push("## 逐例对照");
  lines.push("");
  lines.push("| 案例 | 实际结果 | 期望结果 | 结果 |");
  lines.push("| --- | --- | --- | --- |");
  for (const testCase of report.cases) {
    lines.push(
      `| ${escapeTableCell(testCase.caseId)} | ${escapeTableCell(formatReportValue(testCase.actual))} | ${escapeTableCell(formatReportValue(testCase.expected))} | ${testCase.pass ? "通过" : "未通过"} |`,
    );
  }
  lines.push("");
  lines.push("## 变异体分类");
  lines.push("");
  for (const status of MUTANT_STATUSES) {
    lines.push(
      `- ${MUTANT_STATUS_LABELS[status]}（${status}）：${report.counts[status]} 个`,
    );
  }
  lines.push("");
  lines.push("## 变异体详情");
  lines.push("");
  if (report.mutants.length === 0) {
    lines.push("无变异体（基线未通过时不执行变异体）。");
  }
  for (const mutant of report.mutants) {
    lines.push(
      `### ${mutant.mutantId} — ${MUTANT_STATUS_LABELS[mutant.status]}（${mutant.status}）`,
    );
    lines.push("");
    lines.push(`- 说明：${mutant.reason}`);
    if (mutant.status === "KILLED" && mutant.killedByCaseId !== null) {
      lines.push(
        `- 杀死案例：${mutant.killedByCaseId}，变异结果 ${formatReportValue(mutant.actual)}，期望结果 ${formatReportValue(mutant.expected)}`,
      );
    }
    lines.push("");
  }
  lines.push("## 限制");
  lines.push("");
  for (const limitation of report.limitations) {
    lines.push(`- ${limitation}`);
  }
  lines.push("");
  lines.push(
    "> 隐私提醒：本报告包含公式、样例和结果，可能包含业务数据，请妥善保管；已导出的文件不受应用内清空影响。",
  );
  lines.push("");
  return lines.join("\n");
}

/**
 * 导出报告（PROJECT_BOOK.md §7.4）：
 * `exportReport(report, format): Blob`。
 *
 * - "json"：RunReport 原样序列化（2 空格缩进），`application/json`；
 *   schemaVersion 包含在内，消费者可用它校验版本。
 * - "markdown"：`renderReportMarkdown` 的确定性文档，`text/markdown`。
 *
 * 本函数只产出 Blob，不触发下载、不写磁盘、不联网；显式导出动作
 * 与导出前隐私提示由 UI 层负责（FR10、§3 步骤 8）。
 */
export function exportReport(report: RunReport, format: ReportFormat): Blob {
  if (format === "json") {
    return new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
  }
  return new Blob([renderReportMarkdown(report)], {
    type: "text/markdown",
  });
}
