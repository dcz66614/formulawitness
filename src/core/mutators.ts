/**
 * P014 公式试车台 FormulaWitness — M01–M07 变异体生成与去重（T005）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.3（变异算子冻结表）、§5.4（评分
 * 公式）、§7.3（Mutant 类型）、§7.4（API 契约）；实施计划 §2.3、§4（T005）。
 *
 * 本文件只做变异生成，不执行公式、不做等价性判定：
 * - `generateMutants(formula, gridBounds, options?)`：按 M01→M07、从左到右
 *   的顺序生成单点语法变异体，最多 64 个（MAX_MUTANTS），每个变异体带
 *   稳定 ID、算子、变异公式、changedSpan（变异公式内的半开区间）与解释
 *   （算子 + 源公式片段 + 变异公式）。
 * - 变异生成在 T003 的词法结果上做（复用 `tokenizeFormula`），不另写
 *   一套公式解析；每个候选变异体生成后都用 `validateFormula` 重校验，
 *   未通过的丢弃——生成器保证返回的变异体全部语法有效。
 * - 去重：按 `normalizeFormula`（去掉字符串外的全部空白、字符串外的
 *   标识符/引用统一大写、字符串内容原样保留）去重；与原式规范化后
 *   相同的候选同样丢弃。
 * - M06（引用锁定切换）仅当调用方声明测试案例覆盖至少两个不同
 *   formulaCell 位置时生成（`options.formulaCells`）；否则不生成，
 *   调用方（T007 runner）须用 `m06Eligibility` 把 M06 分类为 INVALID
 *   （项目书 §5.3、§7.4）。未提供覆盖信息时默认不生成 M06。
 * - M05 仅在表格边界内扩展（末端行 +1 后仍 ≤ bounds.rows），超界不生成；
 *   M04 仅对末端行严格大于起始行的范围缩短（单行范围缩短会反转范围，
 *   不生成）。这两类“按规则不生成”不是 INVALID——算子定义域之外的
 *   候选本来就不应存在；INVALID 只用于已生成但执行时被拒绝的变异体，
 *   由 T007 runner 在执行层分类。
 * - 等价性（EQUIVALENT_SUSPECTED）是运行时判定（在所有测试输入上与
 *   原式结果相同），生成器不执行公式、不过滤疑似等价变异体
 *   （如 `A2*1` → `A2/1`、`A2+0` → `A2-0` 照常生成），由 T007 分类。
 *
 * 与 T003 实测语义差异的关系（handoffs/P014-T003.md §6）：
 * - 策略已把 `%` / `&` / 动态数组等挡在引擎之外；`;` 仅在 Excel 风格
 *   （逗号分隔）下被拒，Google Sheets 风格下它是合法的参数分隔符
 *   （NEW-P2-2）。变异算子只对策略通过的公式生效；变异替换只动词法
 *   token，不动字符串字面量，因此 COUNTIF/SUMIF 的条件字符串
 *   （如 ">=60"）不会被 M01/M02/M07 改动。
 * - M07 只替换纯整数常量（token 文本为 /^\d+$/ 且值为安全整数），
 *   小数、科学计数法不碰；`0` 的 -1 变体写作 "-1"（一元负号，解析器接受）。
 */

import {
  policyForArgumentSeparator,
  tokenizeFormula,
  validateFormula,
  type ArgumentSeparator,
  type FormulaToken,
} from "./formula-policy.js";
import { indexToColumnLabel, parseCellAddress, cellAddressToLabel } from "./validate.js";
import {
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  MAX_MUTANTS,
  type GridBounds,
  type Mutant,
  type MutantOperator,
} from "./types.js";

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------

/** M01 比较边界：旧算子 → 新算子。 */
const M01_FLIP: Readonly<Record<string, string>> = {
  ">": ">=",
  ">=": ">",
  "<": "<=",
  "<=": "<",
};

/** M02 比较方向：旧算子 → 新算子。 */
const M02_FLIP: Readonly<Record<string, string>> = {
  ">": "<",
  "<": ">",
  ">=": "<=",
  "<=": ">=",
};

/** M03 算术替换：旧算子 → 新算子。 */
const M03_FLIP: Readonly<Record<string, string>> = {
  "+": "-",
  "-": "+",
  "*": "/",
  "/": "*",
};

/** 算子中文名（用于变异解释）。 */
const OPERATOR_NAMES: Readonly<Record<MutantOperator, string>> = {
  M01: "比较边界",
  M02: "比较方向",
  M03: "算术替换",
  M04: "范围缩短",
  M05: "范围扩展",
  M06: "引用锁定切换",
  M07: "常量邻近替换",
};

/** 纯整数常量 token 文本（M07 只碰这种）。 */
const INTEGER_LITERAL_RE = /^\d+$/;

// ---------------------------------------------------------------------------
// 规范化（去重用）
// ---------------------------------------------------------------------------

/**
 * 规范化公式：去掉字符串字面量外的全部空白，把字符串外的字符统一大写，
 * 字符串字面量（含 `""` 转义）原样保留。
 * 引擎对函数名/引用大小写不敏感（T003 §6），因此大小写与空白差异不算
 * 不同的变异体；字符串内容区分大小写，必须保留。
 */
export function normalizeFormula(formula: string): string {
  let out = "";
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i] as string;
    if (ch === '"') {
      // 字符串字面量：原样复制，直到闭合引号（含 "" 转义）。
      let j = i + 1;
      while (j < formula.length) {
        if (formula[j] === '"') {
          if (formula[j + 1] === '"') {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out += formula.slice(i, j);
      i = j;
    } else if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
    } else {
      out += ch.toUpperCase();
      i += 1;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// M06 启用判定
// ---------------------------------------------------------------------------

/** M06 启用判定结果（供 T007 runner 在执行前把未启用的 M06 记为 INVALID）。 */
export interface M06Eligibility {
  /** 是否生成 M06 变异体。 */
  enabled: boolean;
  /** 去重后有效的不同 formulaCell 位置数。 */
  distinctCells: number;
  /** 中文原因；未启用时即 INVALID 的分类原因。 */
  reason: string;
}

/**
 * 判定 M06 是否启用：测试案例须覆盖至少两个不同 formulaCell 位置。
 * 无效地址不计入；地址大小写不敏感（C2 与 c2 为同一位置）。
 * 未提供覆盖信息时默认不启用。
 */
export function m06Eligibility(
  formulaCells: readonly string[] | undefined,
): M06Eligibility {
  if (formulaCells === undefined) {
    return {
      enabled: false,
      distinctCells: 0,
      reason:
        "未提供测试案例的 formulaCell 覆盖信息，M06 默认不启用；调用方应在执行前按实际覆盖情况判定，覆盖不足时把 M06 分类为 INVALID",
    };
  }
  const distinct = new Set<string>();
  for (const cell of formulaCells) {
    if (typeof cell !== "string") {
      continue;
    }
    const pos = parseCellAddress(cell);
    if (pos !== null) {
      distinct.add(cellAddressToLabel(pos));
    }
  }
  if (distinct.size >= 2) {
    return {
      enabled: true,
      distinctCells: distinct.size,
      reason: `覆盖 ${String(distinct.size)} 个不同 formulaCell 位置，M06 已启用`,
    };
  }
  return {
    enabled: false,
    distinctCells: distinct.size,
    reason: `仅覆盖 ${String(distinct.size)} 个不同 formulaCell 位置（至少需要 2 个），M06 未启用，应分类为 INVALID`,
  };
}

// ---------------------------------------------------------------------------
// 生成选项
// ---------------------------------------------------------------------------

/** generateMutants 的选项。 */
export interface GenerateMutantsOptions {
  /**
   * 测试案例覆盖的 formulaCell 位置列表（可含重复，内部去重）。
   * M06 仅在其中至少有两个不同位置时生成；未提供时不生成 M06。
   */
  formulaCells?: readonly string[];
  /**
   * 函数参数分隔符（终审 R1 NEW-P2-2 的语法风格选择）；省略时为 ","
   *（Excel 风格）。变异体由原文 span 拼接而成，分隔符原样保留。
   */
  argumentSeparator?: ArgumentSeparator;
}

// ---------------------------------------------------------------------------
// 内部工具
// ---------------------------------------------------------------------------

function assertGridBounds(bounds: GridBounds): void {
  if (
    !Number.isSafeInteger(bounds.rows) ||
    bounds.rows < 1 ||
    bounds.rows > MAX_GRID_ROWS
  ) {
    throw new RangeError(
      `表格行数必须是 1–${String(MAX_GRID_ROWS)} 的整数，当前为 ${String(bounds.rows)}`,
    );
  }
  if (
    !Number.isSafeInteger(bounds.cols) ||
    bounds.cols < 1 ||
    bounds.cols > MAX_GRID_COLS
  ) {
    throw new RangeError(
      `表格列数必须是 1–${String(MAX_GRID_COLS)} 的整数，当前为 ${String(bounds.cols)}`,
    );
  }
}

/** 锁定状态的中文描述（用于 M06 解释）。 */
function describeLock(rowLocked: boolean, colLocked: boolean): string {
  if (rowLocked && colLocked) {
    return "绝对引用";
  }
  if (colLocked) {
    return "列锁定";
  }
  if (rowLocked) {
    return "行锁定";
  }
  return "相对引用";
}

/** 渲染一个单元格引用（保留 $ 锁定符）。 */
function renderCell(
  row: number,
  col: number,
  rowLocked: boolean,
  colLocked: boolean,
): string {
  return `${colLocked ? "$" : ""}${indexToColumnLabel(col)}${rowLocked ? "$" : ""}${String(row)}`;
}

/** 简单操作数 token（单元格 / 数字 / 字符串）的文本，否则返回 null。 */
function simpleOperandText(token: FormulaToken | undefined): string | null {
  if (token === undefined) {
    return null;
  }
  if (token.kind === "cell" || token.kind === "number" || token.kind === "string") {
    return token.text;
  }
  return null;
}

interface RawCandidate {
  operator: MutantOperator;
  formula: string;
  changedSpan: [number, number];
  explanation: string;
}

/** 把解释拼成固定格式：算子 + 中文名 + 源片段 + 改动 + 变异公式。 */
function explain(
  operator: MutantOperator,
  change: string,
  mutantFormula: string,
): string {
  return `${operator} ${OPERATOR_NAMES[operator]}：${change}；变异公式 ${JSON.stringify(mutantFormula)}`;
}

// ---------------------------------------------------------------------------
// 主入口
// ---------------------------------------------------------------------------

/**
 * 生成 M01–M07 变异体（PROJECT_BOOK.md §5.3、§7.4）。
 *
 * 生成顺序固定：M01 → M02 → M03 → M04 → M05 → M06 → M07，同一算子内
 * 按公式中从左到右的位置，M07 同一常量先 +1 变体、后 -1 变体；取前
 * MAX_MUTANTS（64）个。同一输入（公式、表格边界、formulaCells）下
 * 输出完全确定，ID 稳定。
 *
 * 原公式未通过策略校验时返回空数组（调用方应先跑 baseline；变异体
 * 只对策略通过的公式生成）。表格边界非法时抛 RangeError。
 */
export function generateMutants(
  formula: string,
  gridBounds: GridBounds,
  options: GenerateMutantsOptions = {},
): Mutant[] {
  assertGridBounds(gridBounds);
  const policy = policyForArgumentSeparator(options.argumentSeparator ?? ",");
  if (validateFormula(formula, policy).ok === false) {
    return [];
  }
  const { tokens } = tokenizeFormula(formula.slice(1), 1);
  const normalizedOriginal = normalizeFormula(formula);
  const m06 = m06Eligibility(options.formulaCells);

  const candidates: RawCandidate[] = [];
  const splice = (start: number, end: number, replacement: string): string =>
    formula.slice(0, start) + replacement + formula.slice(end);

  // -- M01 比较边界：> ↔ >=，< ↔ <=（不碰 = 与 <>） -------------------------
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as FormulaToken;
    if (token.kind !== "op") {
      continue;
    }
    const replacement = M01_FLIP[token.text];
    if (replacement === undefined) {
      continue;
    }
    const left = simpleOperandText(tokens[i - 1]);
    const right = simpleOperandText(tokens[i + 1]);
    const oldFragment =
      left !== null && right !== null
        ? `${left}${token.text}${right}`
        : token.text;
    const newFragment =
      left !== null && right !== null
        ? `${left}${replacement}${right}`
        : replacement;
    const mutantFormula = splice(token.start, token.end, replacement);
    candidates.push({
      operator: "M01",
      formula: mutantFormula,
      changedSpan: [token.start, token.start + replacement.length],
      explanation: explain(
        "M01",
        `将源片段 ${JSON.stringify(oldFragment)} 中的 ${JSON.stringify(token.text)} 改为 ${JSON.stringify(replacement)}`,
        mutantFormula,
      ),
    });
  }

  // -- M02 比较方向：> ↔ <，>= ↔ <= -----------------------------------------
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as FormulaToken;
    if (token.kind !== "op") {
      continue;
    }
    const replacement = M02_FLIP[token.text];
    if (replacement === undefined) {
      continue;
    }
    const left = simpleOperandText(tokens[i - 1]);
    const right = simpleOperandText(tokens[i + 1]);
    const oldFragment =
      left !== null && right !== null
        ? `${left}${token.text}${right}`
        : token.text;
    const newFragment =
      left !== null && right !== null
        ? `${left}${replacement}${right}`
        : replacement;
    const mutantFormula = splice(token.start, token.end, replacement);
    candidates.push({
      operator: "M02",
      formula: mutantFormula,
      changedSpan: [token.start, token.start + replacement.length],
      explanation: explain(
        "M02",
        `将源片段 ${JSON.stringify(oldFragment)} 中的 ${JSON.stringify(token.text)} 改为 ${JSON.stringify(replacement)}`,
        mutantFormula,
      ),
    });
  }

  // -- M03 算术替换：+ ↔ -，* ↔ / --------------------------------------------
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as FormulaToken;
    if (token.kind !== "op") {
      continue;
    }
    const replacement = M03_FLIP[token.text];
    if (replacement === undefined) {
      continue;
    }
    const left = simpleOperandText(tokens[i - 1]);
    const right = simpleOperandText(tokens[i + 1]);
    const oldFragment =
      left !== null && right !== null
        ? `${left}${token.text}${right}`
        : token.text;
    const newFragment =
      left !== null && right !== null
        ? `${left}${replacement}${right}`
        : replacement;
    const mutantFormula = splice(token.start, token.end, replacement);
    candidates.push({
      operator: "M03",
      formula: mutantFormula,
      changedSpan: [token.start, token.start + replacement.length],
      explanation: explain(
        "M03",
        `将源片段 ${JSON.stringify(oldFragment)} 中的 ${JSON.stringify(token.text)} 改为 ${JSON.stringify(replacement)}`,
        mutantFormula,
      ),
    });
  }

  // -- 范围与引用位点收集 ------------------------------------------------------
  // 先扫一遍 token，把范围三元组（cell : cell）与全部 M06 位点（每个
  // 单元格引用恰好一次，范围端点与独立引用都按公式位置排序）收集出来，
  // 再按 M04 → M05 → M06 分三次循环，保证生成顺序为算子顺序。
  interface RangeSite {
    start: FormulaToken;
    end: FormulaToken;
  }
  const ranges: RangeSite[] = [];
  const m06Sites: FormulaToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as FormulaToken;
    if (token.kind !== "cell" || token.cell === undefined) {
      continue;
    }
    const colon = tokens[i + 1];
    const endToken = tokens[i + 2];
    if (
      colon !== undefined &&
      colon.kind === "colon" &&
      endToken !== undefined &&
      endToken.kind === "cell" &&
      endToken.cell !== undefined
    ) {
      ranges.push({ start: token, end: endToken });
      m06Sites.push(token, endToken);
      i += 2; // 跳过已处理的范围三元组。
    } else {
      m06Sites.push(token);
    }
  }

  // -- M04 范围缩短：末端行严格大于起始行时，末端行 -1 -----------------------
  for (const range of ranges) {
    const startCell = range.start.cell as NonNullable<FormulaToken["cell"]>;
    const endCell = range.end.cell as NonNullable<FormulaToken["cell"]>;
    if (endCell.row <= startCell.row) {
      continue; // 单行范围缩短会反转范围，不生成。
    }
    const rangeText = formula.slice(range.start.start, range.end.end);
    const newRange = `${renderCell(startCell.row, startCell.col, startCell.rowLocked, startCell.colLocked)}:${renderCell(endCell.row - 1, endCell.col, endCell.rowLocked, endCell.colLocked)}`;
    const mutantFormula = splice(range.start.start, range.end.end, newRange);
    candidates.push({
      operator: "M04",
      formula: mutantFormula,
      changedSpan: [range.start.start, range.start.start + newRange.length],
      explanation: explain(
        "M04",
        `将源片段 ${JSON.stringify(rangeText)} 的末端行由 ${String(endCell.row)} 缩短为 ${String(endCell.row - 1)}`,
        mutantFormula,
      ),
    });
  }

  // -- M05 范围扩展：末端行不小于起始行、且 +1 后仍在表格边界内时，末端行 +1 --
  for (const range of ranges) {
    const startCell = range.start.cell as NonNullable<FormulaToken["cell"]>;
    const endCell = range.end.cell as NonNullable<FormulaToken["cell"]>;
    if (endCell.row < startCell.row || endCell.row + 1 > gridBounds.rows) {
      continue; // 反转范围或超界，不生成。
    }
    const rangeText = formula.slice(range.start.start, range.end.end);
    const newRange = `${renderCell(startCell.row, startCell.col, startCell.rowLocked, startCell.colLocked)}:${renderCell(endCell.row + 1, endCell.col, endCell.rowLocked, endCell.colLocked)}`;
    const mutantFormula = splice(range.start.start, range.end.end, newRange);
    candidates.push({
      operator: "M05",
      formula: mutantFormula,
      changedSpan: [range.start.start, range.start.start + newRange.length],
      explanation: explain(
        "M05",
        `将源片段 ${JSON.stringify(rangeText)} 的末端行由 ${String(endCell.row)} 扩展为 ${String(endCell.row + 1)}`,
        mutantFormula,
      ),
    });
  }

  // -- M06 引用锁定切换：每个引用切换相对/绝对锁定（须启用） ------------------
  // 每个引用恰好一个变异体：行列 $ 同时翻转（A2 ↔ $A$2，$A2 ↔ A$2）。
  if (m06.enabled) {
    for (const site of m06Sites) {
      const cell = site.cell as NonNullable<FormulaToken["cell"]>;
      const toggled = renderCell(cell.row, cell.col, !cell.rowLocked, !cell.colLocked);
      const mutantFormula = splice(site.start, site.end, toggled);
      candidates.push({
        operator: "M06",
        formula: mutantFormula,
        changedSpan: [site.start, site.start + toggled.length],
        explanation: explain(
          "M06",
          `将源片段 ${JSON.stringify(site.text)} 由${describeLock(cell.rowLocked, cell.colLocked)}改为${describeLock(!cell.rowLocked, !cell.colLocked)}（${toggled}）`,
          mutantFormula,
        ),
      });
    }
  }

  // -- M07 常量邻近替换：纯整数常量 ±1 ---------------------------------------
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as FormulaToken;
    if (token.kind !== "number" || !INTEGER_LITERAL_RE.test(token.text)) {
      continue;
    }
    const value = Number(token.text);
    if (!Number.isSafeInteger(value)) {
      continue;
    }
    for (const delta of [1, -1] as const) {
      const next = value + delta;
      if (!Number.isSafeInteger(next)) {
        continue;
      }
      const replacement = String(next);
      const mutantFormula = splice(token.start, token.end, replacement);
      candidates.push({
        operator: "M07",
        formula: mutantFormula,
        changedSpan: [token.start, token.start + replacement.length],
        explanation: explain(
          "M07",
          `将源片段 ${JSON.stringify(token.text)} 改为 ${JSON.stringify(replacement)}（${delta > 0 ? "+1" : "-1"}）`,
          mutantFormula,
        ),
      });
    }
  }

  // -- 校验、去重、上限、定 ID -------------------------------------------------
  // 候选已按 M01→M07、从左到右的顺序生成；逐个过 validateFormula（无效
  // 语法丢弃）、按规范化公式去重（含与原式重复的）、取前 64 个。
  // ID 在保留下来的变异体上按算子分别从 001 顺序编号。
  const seen = new Set<string>([normalizedOriginal]);
  const counters: Record<MutantOperator, number> = {
    M01: 0,
    M02: 0,
    M03: 0,
    M04: 0,
    M05: 0,
    M06: 0,
    M07: 0,
  };
  const mutants: Mutant[] = [];
  for (const candidate of candidates) {
    if (mutants.length >= MAX_MUTANTS) {
      break;
    }
    if (validateFormula(candidate.formula, policy).ok === false) {
      continue;
    }
    const normalized = normalizeFormula(candidate.formula);
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    counters[candidate.operator] += 1;
    const n = counters[candidate.operator];
    mutants.push({
      id: `${candidate.operator}-${String(n).padStart(3, "0")}`,
      operator: candidate.operator,
      formula: candidate.formula,
      changedSpan: candidate.changedSpan,
      explanation: candidate.explanation,
    });
  }
  return mutants;
}
