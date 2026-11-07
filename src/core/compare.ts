/**
 * P014 公式试车台 FormulaWitness — 数值容差比较与原公式基线执行（T006）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.2（期望值类型与容差：数字绝对
 * 误差 1e-9，字符串与布尔严格比较）、§7.3（核心类型：TestCase、
 * CaseResult、BaselineStatus、RunReport）、§7.4（API 契约 runBaseline）、
 * §4（FR04 原公式执行、FR05 基线门禁）；实施计划 §2.3、§4（P014-T006）、
 * §7.1（容差）、§7.2（不变量 1、8）。
 *
 * 职责边界：
 * - 本文件只做两件事：① 按冻结规则比较实际值与期望值；
 *   ② 对原公式跑全部测试案例并判定基线状态。不做变异生成（T005）、
 *   不做变异执行与评分（T007）、不写 UI。
 * - 公式求值复用 T003 的引擎适配层：全部案例共用一个
 *   `EvaluationSession`（DEFECT-001 修复；会话内每次求值前恢复上
 *   一个公式格、只写回变化的格子，结果与逐例新建实例逐项一致）；
 *   公式合法性先由 T003 的 validateFormula 把关，策略未通过的公式
 *   绝不送进引擎求值（计划 §7.2 不变量 8：不支持语法拒绝执行，
 *   不得将其显示为 PASS）。
 *
 * 状态语义（冻结 BaselineStatus，无新状态值）：
 * - "PASS"：全部案例通过。
 * - "FAIL"：至少一个案例失败；界面按项目书 §2.1 显示为
 *   `BASELINE_FAILED`，且不计算 mutation score（FR05）。机器状态
 *   用冻结的 "FAIL"，不另造 BASELINE_FAILED 状态值。
 * - "INCOMPLETE"：基线无法完成——输入校验未通过（表格/案例/公式
 *   非法）、或某案例求值中途抛错。此时 cases 为已完成的案例
 *   （输入校验失败时为空数组），reason 给出中文原因。INCOMPLETE
 *   同样不计算 mutation score。
 *
 * 公式基准位置：公式按默认位置 C2（DEFAULT_FORMULA_CELL）书写，
 * 每个案例按其 formulaCell 平移后求值（与 T003/T004 的约定一致）。
 */
import { EvaluationSession } from "../engine/hyperformula.js";
import {
  policyForArgumentSeparator,
  validateFormula,
  type ArgumentSeparator,
} from "./formula-policy.js";
import {
  DEFAULT_FORMULA_CELL,
  NUMBER_TOLERANCE,
  type BaselineStatus,
  type CaseResult,
  type Grid,
  type TestCase,
  type Value,
} from "./types.js";
import {
  gridBoundsOf,
  parseCellAddress,
  validateRunInput,
} from "./validate.js";

// ---------------------------------------------------------------------------
// 数值容差比较
// ---------------------------------------------------------------------------

/**
 * 比较失败的原因分类。调用方（UI/报告）据此区分：
 * - NUMBER_OUT_OF_TOLERANCE：双方均为数字，但 |actual - expected| > 1e-9；
 * - TYPE_MISMATCH：双方类型不同（如数字 vs 字符串、布尔 vs 数字、
 *   字符串 vs 错误对象）；
 * - BLANK_MISMATCH：一方为空白（null），另一方不是（空白 vs ""、
 *   空白 vs 0、空白 vs 错误值均属此类）；
 * - STRING_MISMATCH / BOOLEAN_MISMATCH / ERROR_MISMATCH：同类型但
 *   内容不同（字符串、布尔严格比较；错误码严格比较）。
 */
export type CompareReason =
  | "EQUAL"
  | "NUMBER_OUT_OF_TOLERANCE"
  | "STRING_MISMATCH"
  | "BOOLEAN_MISMATCH"
  | "ERROR_MISMATCH"
  | "BLANK_MISMATCH"
  | "TYPE_MISMATCH";

/** 单次比较结果。difference 仅当双方均为数字时有值（绝对误差）。 */
export interface CompareResult {
  equal: boolean;
  reason: CompareReason;
  difference?: number;
}

/**
 * 按冻结规则比较实际值与期望值（PROJECT_BOOK.md §5.2）：
 * 数字用绝对容差 NUMBER_TOLERANCE（1e-9）；字符串、布尔、空白、
 * 错误码严格比较。NaN 与任何数字比较均为不相等（差值 NaN 不满足
 * <= 容差），理由记 NUMBER_OUT_OF_TOLERANCE。
 */
export function compareValues(actual: Value, expected: Value): CompareResult {
  if (typeof actual === "number" && typeof expected === "number") {
    const difference = Math.abs(actual - expected);
    return difference <= NUMBER_TOLERANCE
      ? { equal: true, reason: "EQUAL", difference }
      : { equal: false, reason: "NUMBER_OUT_OF_TOLERANCE", difference };
  }
  if (typeof actual === "string" && typeof expected === "string") {
    return actual === expected
      ? { equal: true, reason: "EQUAL" }
      : { equal: false, reason: "STRING_MISMATCH" };
  }
  if (typeof actual === "boolean" && typeof expected === "boolean") {
    return actual === expected
      ? { equal: true, reason: "EQUAL" }
      : { equal: false, reason: "BOOLEAN_MISMATCH" };
  }
  if (actual === null && expected === null) {
    return { equal: true, reason: "EQUAL" };
  }
  if (
    actual !== null &&
    typeof actual === "object" &&
    expected !== null &&
    typeof expected === "object"
  ) {
    return actual.error === expected.error
      ? { equal: true, reason: "EQUAL" }
      : { equal: false, reason: "ERROR_MISMATCH" };
  }
  if (actual === null || expected === null) {
    return { equal: false, reason: "BLANK_MISMATCH" };
  }
  return { equal: false, reason: "TYPE_MISMATCH" };
}

/** compareValues 的布尔简写：实际值与期望值是否按冻结规则相等。 */
export function valuesEqual(actual: Value, expected: Value): boolean {
  return compareValues(actual, expected).equal;
}

// ---------------------------------------------------------------------------
// 输入覆盖（inputPatch）
// ---------------------------------------------------------------------------

/**
 * 把测试案例的 inputPatch 覆盖到表格副本上，返回新表格，不改动原表格。
 * 键为 A1 地址（如 "B2"）。地址非法或超出表格范围时抛 RangeError
 * （调用方 runBaseline 已先用 validateTestCases 校验过，此处为防御）。
 */
export function applyInputPatch(
  grid: Grid,
  inputPatch: Record<string, Value>,
): Grid {
  const patched: Grid = grid.map((row) => [...row]);
  for (const [address, value] of Object.entries(inputPatch)) {
    const position = parseCellAddress(address);
    if (position === null) {
      throw new RangeError(
        `输入覆盖的键 ${JSON.stringify(address)} 不是合法的 A1 地址`,
      );
    }
    const row = patched[position.row - 1];
    if (row === undefined || position.col - 1 >= row.length) {
      throw new RangeError(
        `输入覆盖的单元格 ${address} 超出表格范围（${gridBoundsOf(grid).cols} 列 × ${gridBoundsOf(grid).rows} 行）`,
      );
    }
    row[position.col - 1] = value;
  }
  return patched;
}

// ---------------------------------------------------------------------------
// 原公式基线执行
// ---------------------------------------------------------------------------

/** 原公式基线执行结果（实施计划 §2.3 契约 runBaseline 的返回值）。 */
export interface BaselineResult {
  /** 基线状态：全部通过 PASS；任一失败 FAIL；无法执行 INCOMPLETE。 */
  status: BaselineStatus;
  /**
   * 逐例结果。status 为 INCOMPLETE 且输入校验失败时为空数组；
   * 评估中途抛错时为抛错前已完成的案例。
   */
  cases: CaseResult[];
  /** status 为 INCOMPLETE 时的中文原因；PASS/FAIL 时为 undefined。 */
  reason?: string;
}

/**
 * 对原公式执行全部测试案例（PROJECT_BOOK.md §7.4 契约）：
 * 每个案例先把 inputPatch 覆盖到表格副本上，再在该案例的
 * formulaCell 位置求值原公式，逐例对照期望值。
 *
 * 门禁（FR05、计划 §7.2 不变量 1、8）：
 * - 任一案例失败 → status "FAIL"（界面显示 BASELINE_FAILED），
 *   不计算 mutation score（评分是 T007 的事，本函数不产出 score）。
 * - 输入非法（表格/案例/公式）或求值中途抛错 → status
 *   "INCOMPLETE"，不抛错、不显示为 PASS。
 */
export async function runBaseline(
  formula: string,
  grid: Grid,
  cases: TestCase[],
  options: { argumentSeparator?: ArgumentSeparator } = {},
): Promise<BaselineResult> {
  const argumentSeparator = options.argumentSeparator ?? ",";
  const policy = policyForArgumentSeparator(argumentSeparator);
  // ① 组合校验：表格 + 测试案例（数量、id 唯一、formulaCell 与
  // inputPatch 的地址与边界、expected 必填等，见 validate.ts）。
  const inputIssues = validateRunInput(grid, cases);
  if (inputIssues.length > 0) {
    const first = inputIssues[0] as {
      code: string;
      path: string;
      message: string;
    };
    return {
      status: "INCOMPLETE",
      cases: [],
      reason: `输入校验未通过：${first.message}（${first.code}，${first.path}）`,
    };
  }

  // ② 公式策略校验：未通过的公式拒绝执行，不得显示为 PASS。
  const formulaResult = validateFormula(formula, policy);
  if (!formulaResult.ok) {
    const first = formulaResult.issues[0] as {
      code: string;
      message: string;
      span: [number, number];
    };
    return {
      status: "INCOMPLETE",
      cases: [],
      reason: `公式未通过策略校验：${first.message}（${first.code}，位置 ${first.span[0]}–${first.span[1]}）`,
    };
  }

  // ③ 逐例执行与对照：全部案例共用一个求值会话（DEFECT-001 修复；
  // 会话复用只改动变化的格子并恢复旧公式格，结果与逐例新建实例一致）。
  const results: CaseResult[] = [];
  let session: EvaluationSession;
  try {
    session = new EvaluationSession(grid, { argumentSeparator });
  } catch (error) {
    // 防御分支：①② 已校验过，正常路径不应走到这里；若会话创建失败，
    // 基线记为未完成，不伪造 actual 值。
    return {
      status: "INCOMPLETE",
      cases: [],
      reason: `求值会话创建失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  try {
    for (const testCase of cases) {
      const patched = applyInputPatch(grid, testCase.inputPatch);
      let actual: Value;
      try {
        const evaluated = session.evaluate(
          formula,
          patched,
          testCase.formulaCell,
          DEFAULT_FORMULA_CELL,
        );
        actual = evaluated.value;
      } catch (error) {
        // 防御分支：①② 已校验过，正常路径不应走到这里；若引擎内部
        // 抛错，基线记为未完成，不伪造 actual 值。
        return {
          status: "INCOMPLETE",
          cases: results,
          reason: `案例 ${testCase.id} 求值失败：${error instanceof Error ? error.message : String(error)}`,
        };
      }
      const pass = compareValues(actual, testCase.expected).equal;
      results.push({
        caseId: testCase.id,
        actual,
        expected: testCase.expected,
        pass,
      });
    }
  } finally {
    session.destroy();
  }

  const status: BaselineStatus = results.every((r) => r.pass)
    ? "PASS"
    : "FAIL";
  return { status, cases: results };
}
