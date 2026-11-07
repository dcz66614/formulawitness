/**
 * P014 公式试车台 FormulaWitness — 冻结数据契约（T002）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.2（测试数据模型）、§5.3（变异算子）、
 * §5.4（评分公式）、§7.3（核心类型）、§7.4（API 契约）；实施计划 §2.3。
 * 本文件只冻结类型与常量，不做任何求值、解析或变异生成。
 * 任何字段、取值范围的改动都属于契约变更，须按计划 §6 走冻结修订流程，
 * 不得在后续任务中悄悄放宽。
 */

// ---------------------------------------------------------------------------
// 冻结边界（PROJECT_BOOK.md §5.2、§2.1；IMPLEMENTATION_PLAN.md §1）
// ---------------------------------------------------------------------------

/** 表格最多行数。 */
export const MAX_GRID_ROWS = 200;
/** 表格最多列数。 */
export const MAX_GRID_COLS = 20;
/** 测试案例最少个数。 */
export const MIN_TEST_CASES = 1;
/** 测试案例最多个数。 */
export const MAX_TEST_CASES = 30;
/** 一次变异运行最多变异体个数。 */
export const MAX_MUTANTS = 64;
/** 数字比较绝对容差（IEEE-754 双精度，PROJECT_BOOK.md §5.2）。 */
export const NUMBER_TOLERANCE = 1e-9;
/** formulaCell 默认位置（PROJECT_BOOK.md §5.2）。 */
export const DEFAULT_FORMULA_CELL = "C2";
/** RunReport 的 schema 版本（PROJECT_BOOK.md §7.3）。 */
export const REPORT_SCHEMA_VERSION = "formulawitness.report/1" as const;

// ---------------------------------------------------------------------------
// 单元格值
// ---------------------------------------------------------------------------

/**
 * 冻结错误码集合。
 * 前 7 个为标准 Excel 错误码；后 2 个为冻结引擎 HyperFormula 可产生的错误码
 *（#CYCLE! 循环引用、#ERROR! 通用引擎错误），T003 的引擎适配层需要能把
 * 引擎错误无损映射为 Value，因此一并冻结。
 */
export const ERROR_CODES = [
  "#DIV/0!",
  "#VALUE!",
  "#REF!",
  "#NAME?",
  "#N/A",
  "#NUM!",
  "#NULL!",
  "#CYCLE!",
  "#ERROR!",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * 单元格值（PROJECT_BOOK.md §7.3 原文）：
 * 数字、字符串、布尔值、空白（null）或错误对象。
 * 期望值类型同样限定为这五类（§5.2）。
 */
export type Value = number | string | boolean | null | { error: string };

/** 用户输入表：二维单元格数组（PROJECT_BOOK.md §5.2）。 */
export type Grid = Value[][];

/** 表格边界：行数与列数均为 1 起计的实际尺寸。 */
export interface GridBounds {
  rows: number;
  cols: number;
}

/** 解析后的单元格位置，行列均为 1 起计（A1 = { row: 1, col: 1 }）。 */
export interface CellPosition {
  row: number;
  col: number;
}

// ---------------------------------------------------------------------------
// 测试案例
// ---------------------------------------------------------------------------

/**
 * 测试案例（PROJECT_BOOK.md §7.3 原文，§5.2 定义）。
 * formulaCell 是公式实际放置的单元格：同一公式可放在不同目标行/列执行，
 * 从而验证相对与绝对引用在填充位置变化时的行为；默认位置为 C2。
 * inputPatch 的键为 A1 地址，值为覆盖后的单元格值。
 */
export interface TestCase {
  id: string;
  inputPatch: Record<string, Value>;
  formulaCell: string;
  expected: Value;
  tags: string[];
  note: string;
}

// ---------------------------------------------------------------------------
// 变异体
// ---------------------------------------------------------------------------

/** 变异算子（PROJECT_BOOK.md §5.3 冻结的 M01–M07）。 */
export type MutantOperator = "M01" | "M02" | "M03" | "M04" | "M05" | "M06" | "M07";

export const MUTANT_OPERATORS: readonly MutantOperator[] = [
  "M01",
  "M02",
  "M03",
  "M04",
  "M05",
  "M06",
  "M07",
];

/** 变异体（PROJECT_BOOK.md §7.3 原文）。changedSpan 为公式字符串中的半开区间。 */
export interface Mutant {
  id: string;
  operator: MutantOperator;
  formula: string;
  changedSpan: [number, number];
  explanation: string;
}

/** 变异体分类（PROJECT_BOOK.md §2.1、§5.3）。 */
export type MutantStatus =
  | "KILLED"
  | "SURVIVED"
  | "INVALID"
  | "TIMEOUT"
  | "EQUIVALENT_SUSPECTED";

export const MUTANT_STATUSES: readonly MutantStatus[] = [
  "KILLED",
  "SURVIVED",
  "INVALID",
  "TIMEOUT",
  "EQUIVALENT_SUSPECTED",
];

/** 单个变异体的执行结果（PROJECT_BOOK.md §7.3 原文）。 */
export interface MutantResult {
  mutantId: string;
  status: MutantStatus;
  killedByCaseId: string | null;
  actual: Value | null;
  expected: Value | null;
  reason: string;
}

// ---------------------------------------------------------------------------
// 运行报告
// ---------------------------------------------------------------------------

/** 原公式基线状态（PROJECT_BOOK.md §7.3）。 */
export type BaselineStatus = "PASS" | "FAIL" | "INCOMPLETE";

/** 单个测试案例的基线执行结果。 */
export interface CaseResult {
  caseId: string;
  actual: Value;
  expected: Value;
  pass: boolean;
}

/**
 * 运行报告（PROJECT_BOOK.md §7.3 原文）。
 * mutationScore 仅在基线全部通过时计算，否则为 null（§5.4、计划 §7.2 不变量 1）；
 * counts 必须覆盖全部五类状态，不得只展示百分比。
 */
export interface RunReport {
  schemaVersion: typeof REPORT_SCHEMA_VERSION;
  engineVersion: string;
  originalFormula: string;
  baseline: BaselineStatus;
  cases: CaseResult[];
  mutants: MutantResult[];
  mutationScore: number | null;
  counts: Record<MutantStatus, number>;
  limitations: string[];
}

// ---------------------------------------------------------------------------
// 校验结果
// ---------------------------------------------------------------------------

/** 校验问题代码。每个代码对应一类确定的非法输入，消息文本稳定、可定位。 */
export type ValidationIssueCode =
  | "INVALID_GRID"
  | "EMPTY_GRID"
  | "INVALID_ROW"
  | "EMPTY_ROW"
  | "GRID_TOO_MANY_ROWS"
  | "GRID_TOO_MANY_COLS"
  | "GRID_RAGGED"
  | "INVALID_VALUE"
  | "INVALID_ERROR_CODE"
  | "INVALID_CELL_ADDRESS"
  | "CELL_OUT_OF_BOUNDS"
  | "INVALID_CASE"
  | "INVALID_CASES"
  | "TOO_FEW_CASES"
  | "TOO_MANY_CASES"
  | "INVALID_CASE_ID"
  | "DUPLICATE_CASE_ID"
  | "INVALID_INPUT_PATCH"
  | "INVALID_TAGS"
  | "INVALID_NOTE"
  | "INVALID_MUTANTS"
  | "TOO_MANY_MUTANTS"
  | "INVALID_MUTANT"
  | "INVALID_MUTANT_ID"
  | "DUPLICATE_MUTANT_ID"
  | "INVALID_MUTANT_OPERATOR"
  | "INVALID_MUTANT_FORMULA"
  | "INVALID_CHANGED_SPAN";

/** 一条校验问题：稳定代码 + 定位路径（如 grid[2][1]、cases[0].formulaCell）+ 中文消息。 */
export interface ValidationIssue {
  code: ValidationIssueCode;
  path: string;
  message: string;
}

/** 校验结果：ok 当且仅当 issues 为空。 */
export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}
