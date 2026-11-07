/**
 * P014 公式试车台 FormulaWitness — 输入/尺寸/类型校验（T002）
 *
 * 覆盖 PROJECT_BOOK.md §5.2、§7.3 与实施计划 §2.3 规定的全部非法输入情形：
 * 越界尺寸（表格、案例数、变异体数）、非法值（非有限数、未知错误码、畸形
 * 错误对象）、非法公式位置（formulaCell 不是 A1 地址或超出表格边界）。
 *
 * 本文件只做校验，不解析公式、不执行公式。公式语法与函数 allowlist 是
 * T003 的 validateFormula（formula-policy.ts）的工作。
 *
 * 所有错误都以 { code, path, message } 返回：code 稳定、path 可定位、
 * message 为中文。调用方不得依赖 message 文本做分支，只依赖 code 与 path。
 */
import {
  DEFAULT_FORMULA_CELL,
  ERROR_CODES,
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  MAX_MUTANTS,
  MAX_TEST_CASES,
  MIN_TEST_CASES,
  MUTANT_OPERATORS,
  type CellPosition,
  type Grid,
  type GridBounds,
  type Mutant,
  type TestCase,
  type ValidationIssue,
  type ValidationIssueCode,
  type ValidationResult,
  type Value,
} from "./types.js";

export { DEFAULT_FORMULA_CELL };

function issue(code: ValidationIssueCode, path: string, message: string): ValidationIssue {
  return { code, path, message };
}

/** 把一组 issues 折叠为 ValidationResult。 */
export function toValidationResult(issues: ValidationIssue[]): ValidationResult {
  return { ok: issues.length === 0, issues };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// A1 地址
// ---------------------------------------------------------------------------

const CELL_ADDRESS_RE = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/;

/** 列标转 1 起计列号：A=1、Z=26、AA=27。 */
export function columnLabelToIndex(label: string): number {
  let index = 0;
  for (const ch of label.toUpperCase()) {
    index = index * 26 + (ch.charCodeAt(0) - 64);
  }
  return index;
}

/** 1 起计列号转列标：1=A、26=Z、27=AA。列号 < 1 时抛 RangeError。 */
export function indexToColumnLabel(index: number): string {
  if (!Number.isSafeInteger(index) || index < 1) {
    throw new RangeError(`列号必须是 ≥ 1 的整数，当前为 ${String(index)}`);
  }
  let label = "";
  let n = index;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** 位置转 A1 标签：{ row: 2, col: 3 } → "C2"。行列 < 1 时抛 RangeError。 */
export function cellAddressToLabel(position: CellPosition): string {
  if (!Number.isSafeInteger(position.row) || position.row < 1) {
    throw new RangeError(`行号必须是 ≥ 1 的整数，当前为 ${String(position.row)}`);
  }
  return `${indexToColumnLabel(position.col)}${position.row}`;
}

/**
 * 解析 A1 地址，接受可选的 $ 锁定符与小写列标（如 C2、$C$2、c2）。
 * 返回 1 起计的 { row, col }；非法地址返回 null。
 * 行号为 0、超大行号（非安全整数）同样返回 null。
 */
export function parseCellAddress(address: string): CellPosition | null {
  if (typeof address !== "string") {
    return null;
  }
  const match = CELL_ADDRESS_RE.exec(address.trim());
  if (match === null) {
    return null;
  }
  const col = columnLabelToIndex(match[2] ?? "");
  const row = Number.parseInt(match[4] ?? "", 10);
  if (!Number.isSafeInteger(row) || row < 1) {
    return null;
  }
  return { row, col };
}

/** 位置是否落在表格边界内（含边界）。 */
export function isWithinBounds(position: CellPosition, bounds: GridBounds): boolean {
  return (
    position.row >= 1 &&
    position.row <= bounds.rows &&
    position.col >= 1 &&
    position.col <= bounds.cols
  );
}

/**
 * 两个放置位置之间的位移（T003/T005  relocation 用）：
 * 把公式从 from 移到 to 时，相对引用按 { dRow, dCol } 平移，绝对引用不动。
 * 例如从 C2 移到 C5 得 { dRow: 3, dCol: 0 }（向下填充 3 行）。
 */
export function relativeShift(from: CellPosition, to: CellPosition): { dRow: number; dCol: number } {
  return { dRow: to.row - from.row, dCol: to.col - from.col };
}

// ---------------------------------------------------------------------------
// 值校验
// ---------------------------------------------------------------------------

/** 校验单个单元格值/期望值。path 如 grid[0][1]、cases[0].expected。 */
export function validateValue(value: unknown, path: string): ValidationIssue[] {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return [];
  }
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? []
      : [issue("INVALID_VALUE", path, "数值必须是有限数，不接受 NaN 或 Infinity")];
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length !== 1 || keys[0] !== "error" || typeof value["error"] !== "string") {
      return [
        issue(
          "INVALID_VALUE",
          path,
          '错误值必须是形如 { error: "#VALUE!" } 的对象，只含 error 一个字段',
        ),
      ];
    }
    const code = value["error"] as string;
    if (!(ERROR_CODES as readonly string[]).includes(code)) {
      return [
        issue(
          "INVALID_ERROR_CODE",
          path,
          `未知的错误码 ${JSON.stringify(code)}；可用错误码为 ${ERROR_CODES.join("、")}`,
        ),
      ];
    }
    return [];
  }
  return [
    issue(
      "INVALID_VALUE",
      path,
      "单元格值必须是数字、字符串、布尔值、空白（null）或错误对象",
    ),
  ];
}

// ---------------------------------------------------------------------------
// 表格校验
// ---------------------------------------------------------------------------

/**
 * 表格实际边界（行数与最长行列数）。仅在 validateGrid 通过后有矩形语义；
 * 对非法输入返回防御性尺寸，不抛错。
 */
export function gridBoundsOf(grid: Grid): GridBounds {
  if (!Array.isArray(grid)) {
    return { rows: 0, cols: 0 };
  }
  let cols = 0;
  for (const row of grid) {
    if (Array.isArray(row)) {
      cols = Math.max(cols, row.length);
    }
  }
  return { rows: grid.length, cols };
}

/**
 * 校验表格（IMPLEMENTATION_PLAN.md §2.3 原型：validateGrid(grid)）。
 * 规则：必须是数组；至少 1 行；每行至少 1 列；最多 200 行 × 20 列；
 * 各行等长（矩形）；每个单元格必须是合法 Value。
 * 结构类问题（行数/列数/参差）只报首个出现位置；单元格值问题逐个上报。
 */
export function validateGrid(grid: Grid): ValidationIssue[] {
  if (!Array.isArray(grid)) {
    return [issue("INVALID_GRID", "grid", "表格必须是二维单元格数组")];
  }
  if (grid.length === 0) {
    return [issue("EMPTY_GRID", "grid", "表格至少需要 1 行")];
  }
  const issues: ValidationIssue[] = [];
  if (grid.length > MAX_GRID_ROWS) {
    issues.push(
      issue(
        "GRID_TOO_MANY_ROWS",
        "grid",
        `表格最多 ${MAX_GRID_ROWS} 行，当前 ${grid.length} 行`,
      ),
    );
  }
  const firstRow = grid[0];
  const expectedCols = Array.isArray(firstRow) ? firstRow.length : 0;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row)) {
      issues.push(issue("INVALID_ROW", `grid[${r}]`, `第 ${r + 1} 行必须是单元格数组`));
      continue;
    }
    if (row.length === 0) {
      issues.push(issue("EMPTY_ROW", `grid[${r}]`, `第 ${r + 1} 行至少需要 1 列`));
      continue;
    }
    if (row.length > MAX_GRID_COLS) {
      issues.push(
        issue(
          "GRID_TOO_MANY_COLS",
          `grid[${r}]`,
          `表格最多 ${MAX_GRID_COLS} 列，第 ${r + 1} 行有 ${row.length} 列`,
        ),
      );
    }
    if (r > 0 && row.length !== expectedCols) {
      issues.push(
        issue(
          "GRID_RAGGED",
          `grid[${r}]`,
          `第 ${r + 1} 行有 ${row.length} 列，与首行 ${expectedCols} 列不一致；表格必须是矩形`,
        ),
      );
    }
    for (let c = 0; c < row.length; c++) {
      issues.push(...validateValue(row[c], `grid[${r}][${c}]`));
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// 公式放置位置校验
// ---------------------------------------------------------------------------

/**
 * 校验 formulaCell：必须是合法 A1 地址，且落在表格边界内。
 * 位置语义（PROJECT_BOOK.md §5.2）：公式按该位置平移后求值；相对引用随
 * 放置位移变化，绝对引用不动；默认位置为 C2（见 types.ts 的
 * DEFAULT_FORMULA_CELL，调用方在构造案例时填入默认值，本函数只做校验）。
 */
export function validateFormulaCell(
  cell: unknown,
  bounds: GridBounds,
  path = "formulaCell",
): ValidationIssue[] {
  if (typeof cell !== "string" || cell.trim() === "") {
    return [
      issue("INVALID_CELL_ADDRESS", path, "公式放置单元格必须是 A1 地址（如 C2）"),
    ];
  }
  const position = parseCellAddress(cell);
  if (position === null) {
    return [
      issue(
        "INVALID_CELL_ADDRESS",
        path,
        `公式放置单元格 ${JSON.stringify(cell)} 不是合法的 A1 地址`,
      ),
    ];
  }
  if (!isWithinBounds(position, bounds)) {
    return [
      issue(
        "CELL_OUT_OF_BOUNDS",
        path,
        `公式放置单元格 ${cellAddressToLabel(position)} 超出表格范围（${bounds.cols} 列 × ${bounds.rows} 行）`,
      ),
    ];
  }
  return [];
}

// ---------------------------------------------------------------------------
// 测试案例校验
// ---------------------------------------------------------------------------

/** 校验单个测试案例。path 默认为 "testCase"，批量校验时传入 cases[i]。 */
export function validateTestCase(
  testCase: TestCase,
  bounds: GridBounds,
  path = "testCase",
): ValidationIssue[] {
  if (!isPlainObject(testCase)) {
    return [issue("INVALID_CASE", path, "测试案例必须是一个对象")];
  }
  const issues: ValidationIssue[] = [];
  if (typeof testCase.id !== "string" || testCase.id.trim() === "") {
    issues.push(issue("INVALID_CASE_ID", `${path}.id`, "测试案例 id 必须是非空字符串"));
  }
  issues.push(...validateFormulaCell(testCase.formulaCell, bounds, `${path}.formulaCell`));
  if (!isPlainObject(testCase.inputPatch)) {
    issues.push(
      issue(
        "INVALID_INPUT_PATCH",
        `${path}.inputPatch`,
        "输入覆盖 inputPatch 必须是 A1 地址到单元格值的映射对象",
      ),
    );
  } else {
    for (const [address, value] of Object.entries(testCase.inputPatch)) {
      const patchPath = `${path}.inputPatch.${address}`;
      const position = parseCellAddress(address);
      if (position === null) {
        issues.push(
          issue(
            "INVALID_CELL_ADDRESS",
            patchPath,
            `输入覆盖的键 ${JSON.stringify(address)} 不是合法的 A1 地址`,
          ),
        );
      } else if (!isWithinBounds(position, bounds)) {
        issues.push(
          issue(
            "CELL_OUT_OF_BOUNDS",
            patchPath,
            `输入覆盖的单元格 ${cellAddressToLabel(position)} 超出表格范围（${bounds.cols} 列 × ${bounds.rows} 行）`,
          ),
        );
      }
      issues.push(...validateValue(value, patchPath));
    }
  }
  // expected 缺失（undefined）同样由 validateValue 捕获：FR03 要求每个案例必须有期望值。
  issues.push(...validateValue(testCase.expected, `${path}.expected`));
  if (
    !Array.isArray(testCase.tags) ||
    !testCase.tags.every((tag) => typeof tag === "string")
  ) {
    issues.push(issue("INVALID_TAGS", `${path}.tags`, "标签 tags 必须是字符串数组"));
  }
  if (typeof testCase.note !== "string") {
    issues.push(issue("INVALID_NOTE", `${path}.note`, "备注 note 必须是字符串"));
  }
  return issues;
}

/**
 * 校验测试案例集合：1–30 个、id 唯一、逐个案例合法。
 * formulaCell 的边界判定以传入的 bounds（即实际表格尺寸）为准。
 */
export function validateTestCases(cases: TestCase[], bounds: GridBounds): ValidationIssue[] {
  if (!Array.isArray(cases)) {
    return [issue("INVALID_CASES", "cases", "测试案例必须是一个数组")];
  }
  const issues: ValidationIssue[] = [];
  if (cases.length < MIN_TEST_CASES) {
    issues.push(
      issue("TOO_FEW_CASES", "cases", `至少需要 ${MIN_TEST_CASES} 个测试案例`),
    );
  }
  if (cases.length > MAX_TEST_CASES) {
    issues.push(
      issue(
        "TOO_MANY_CASES",
        "cases",
        `测试案例最多 ${MAX_TEST_CASES} 个，当前 ${cases.length} 个`,
      ),
    );
  }
  const seen = new Set<string>();
  cases.forEach((testCase, index) => {
    const path = `cases[${index}]`;
    if (
      isPlainObject(testCase) &&
      typeof testCase.id === "string" &&
      testCase.id !== ""
    ) {
      if (seen.has(testCase.id)) {
        issues.push(
          issue(
            "DUPLICATE_CASE_ID",
            `${path}.id`,
            `测试案例 id ${JSON.stringify(testCase.id)} 重复`,
          ),
        );
      } else {
        seen.add(testCase.id);
      }
    }
    issues.push(...validateTestCase(testCase, bounds, path));
  });
  return issues;
}

// ---------------------------------------------------------------------------
// 变异体校验
// ---------------------------------------------------------------------------

/**
 * 校验变异体集合：最多 64 个、id 唯一、算子属于 M01–M07、公式非空、
 * changedSpan 为公式内的合法半开区间 [start, end]（0 ≤ start ≤ end ≤ 公式长度）。
 * 生成逻辑本身是 T005 的工作；本函数只校验已生成变异体的形状。
 */
export function validateMutants(mutants: Mutant[]): ValidationIssue[] {
  if (!Array.isArray(mutants)) {
    return [issue("INVALID_MUTANTS", "mutants", "变异体必须是一个数组")];
  }
  const issues: ValidationIssue[] = [];
  if (mutants.length > MAX_MUTANTS) {
    issues.push(
      issue(
        "TOO_MANY_MUTANTS",
        "mutants",
        `变异体最多 ${MAX_MUTANTS} 个，当前 ${mutants.length} 个`,
      ),
    );
  }
  const seen = new Set<string>();
  mutants.forEach((mutant, index) => {
    const path = `mutants[${index}]`;
    if (!isPlainObject(mutant)) {
      issues.push(issue("INVALID_MUTANT", path, "变异体必须是一个对象"));
      return;
    }
    if (typeof mutant.id !== "string" || mutant.id.trim() === "") {
      issues.push(issue("INVALID_MUTANT_ID", `${path}.id`, "变异体 id 必须是非空字符串"));
    } else if (seen.has(mutant.id)) {
      issues.push(
        issue("DUPLICATE_MUTANT_ID", `${path}.id`, `变异体 id ${JSON.stringify(mutant.id)} 重复`),
      );
    } else {
      seen.add(mutant.id);
    }
    if (
      typeof mutant.operator !== "string" ||
      !(MUTANT_OPERATORS as readonly string[]).includes(mutant.operator)
    ) {
      issues.push(
        issue(
          "INVALID_MUTANT_OPERATOR",
          `${path}.operator`,
          `变异算子必须是 M01–M07 之一，当前为 ${JSON.stringify(mutant.operator)}`,
        ),
      );
    }
    const formulaOk = typeof mutant.formula === "string" && mutant.formula.trim() !== "";
    if (!formulaOk) {
      issues.push(
        issue("INVALID_MUTANT_FORMULA", `${path}.formula`, "变异公式必须是非空字符串"),
      );
    }
    const span = mutant.changedSpan;
    // 公式本身非法时跳过区间检查：区间合法性依赖公式长度，公式无效时无从判定，
    // 避免在公式错误之上叠加误导性的区间报错。
    if (formulaOk) {
      const spanOk =
        Array.isArray(span) &&
        span.length === 2 &&
        span.every((n) => Number.isSafeInteger(n)) &&
        (span[0] as number) >= 0 &&
        (span[0] as number) <= (span[1] as number) &&
        (span[1] as number) <= (mutant.formula as string).length;
      if (!spanOk) {
        issues.push(
          issue(
            "INVALID_CHANGED_SPAN",
            `${path}.changedSpan`,
            "变更区间 changedSpan 必须是公式内的合法半开区间 [start, end]（0 ≤ start ≤ end ≤ 公式长度）",
          ),
        );
      }
    }
  });
  return issues;
}

// ---------------------------------------------------------------------------
// 组合入口
// ---------------------------------------------------------------------------

/**
 * 一次试车输入的组合校验：表格 + 测试案例。
 * 表格合法时用其实际尺寸做案例边界判定；表格本身非法时仍做案例的结构
 * 检查（数量、id、字段形状），但边界按冻结最大值放宽，避免在表格错误
 * 之上叠加误导性的越界报错。
 */
export function validateRunInput(grid: Grid, cases: TestCase[]): ValidationIssue[] {
  const gridIssues = validateGrid(grid);
  if (gridIssues.length === 0) {
    return [...gridIssues, ...validateTestCases(cases, gridBoundsOf(grid))];
  }
  return [
    ...gridIssues,
    ...validateTestCases(cases, { rows: MAX_GRID_ROWS, cols: MAX_GRID_COLS }),
  ];
}
