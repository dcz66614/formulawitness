/**
 * P014-T002 输入/尺寸/类型校验测试。
 * 覆盖 PROJECT_BOOK.md §5.2、§7.3 规定的全部非法输入情形：
 * 越界尺寸、非法值、非法公式位置；并覆盖上下界（200 行、20 列、30 个案例、
 * 64 个变异体）与越界拒绝。所有断言只依赖稳定的 code 与 path，不依赖
 * message 文本。
 */
import { describe, expect, it } from "vitest";
import {
  cellAddressToLabel,
  gridBoundsOf,
  isWithinBounds,
  parseCellAddress,
  relativeShift,
  validateFormulaCell,
  validateGrid,
  validateMutants,
  validateRunInput,
  validateTestCase,
  validateTestCases,
  validateValue,
} from "../../src/core/validate.js";
import type {
  CellPosition,
  Grid,
  GridBounds,
  Mutant,
  TestCase,
  ValidationIssue,
  Value,
} from "../../src/core/types.js";

const BOUNDS_200x20: GridBounds = { rows: 200, cols: 20 };

function codes(issues: ValidationIssue[]): string[] {
  return issues.map((issue) => issue.code);
}

function makeGrid(rows: number, cols: number, fill: Value = null): Grid {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => fill),
  );
}

function validCase(overrides: Partial<TestCase> = {}): TestCase {
  return {
    id: "c1",
    inputPatch: {},
    formulaCell: "C2",
    expected: "通过",
    tags: [],
    note: "",
    ...overrides,
  };
}

function validMutant(overrides: Partial<Mutant> = {}): Mutant {
  return {
    id: "m1",
    operator: "M01",
    formula: '=IF(B2>60,"通过","补考")',
    changedSpan: [6, 7],
    explanation: "比较边界：> 改为 >=",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// A1 地址
// ---------------------------------------------------------------------------

describe("parseCellAddress", () => {
  it("解析 C2、A1、T200", () => {
    expect(parseCellAddress("C2")).toEqual({ row: 2, col: 3 });
    expect(parseCellAddress("A1")).toEqual({ row: 1, col: 1 });
    expect(parseCellAddress("T200")).toEqual({ row: 200, col: 20 });
  });

  it("多字母列 AA 为第 27 列", () => {
    expect(parseCellAddress("AA1")).toEqual({ row: 1, col: 27 });
  });

  it("接受小写与 $ 锁定符", () => {
    expect(parseCellAddress("c2")).toEqual({ row: 2, col: 3 });
    expect(parseCellAddress("$C$2")).toEqual({ row: 2, col: 3 });
    expect(parseCellAddress("C$2")).toEqual({ row: 2, col: 3 });
    expect(parseCellAddress("$C2")).toEqual({ row: 2, col: 3 });
  });

  it("拒绝畸形地址", () => {
    for (const bad of ["", "C", "2", "C0", "A-1", "C2.5", "1C2", "C 2", "C2x"]) {
      expect(parseCellAddress(bad), bad).toBeNull();
    }
  });

  it("列标与行号互转往返一致", () => {
    const position: CellPosition = { row: 200, col: 20 };
    expect(cellAddressToLabel(position)).toBe("T200");
    expect(parseCellAddress(cellAddressToLabel(position))).toEqual(position);
    expect(cellAddressToLabel({ row: 1, col: 27 })).toBe("AA1");
  });

  it("relativeShift 给出向下/向右填充的位移", () => {
    expect(relativeShift({ row: 2, col: 3 }, { row: 5, col: 3 })).toEqual({
      dRow: 3,
      dCol: 0,
    });
    expect(relativeShift({ row: 2, col: 2 }, { row: 4, col: 4 })).toEqual({
      dRow: 2,
      dCol: 2,
    });
  });

  it("isWithinBounds 含边界、拒界外", () => {
    expect(isWithinBounds({ row: 200, col: 20 }, BOUNDS_200x20)).toBe(true);
    expect(isWithinBounds({ row: 201, col: 1 }, BOUNDS_200x20)).toBe(false);
    expect(isWithinBounds({ row: 1, col: 21 }, BOUNDS_200x20)).toBe(false);
  });

  it("gridBoundsOf 取行数与最长行列数", () => {
    expect(gridBoundsOf(makeGrid(3, 4))).toEqual({ rows: 3, cols: 4 });
    expect(gridBoundsOf([])).toEqual({ rows: 0, cols: 0 });
  });
});

// ---------------------------------------------------------------------------
// 值校验
// ---------------------------------------------------------------------------

describe("validateValue", () => {
  it("接受数字/字符串/布尔/空白", () => {
    for (const value of [60, 0, -3.5, "通过", "", true, false, null] as Value[]) {
      expect(validateValue(value, "v"), JSON.stringify(value)).toEqual([]);
    }
  });

  it("拒绝 NaN 与 Infinity", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(codes(validateValue(value, "v"))).toEqual(["INVALID_VALUE"]);
    }
  });

  it("拒绝 undefined、数组、函数等非 Value 类型", () => {
    for (const value of [undefined, [], {}, () => 1] as unknown[]) {
      expect(codes(validateValue(value, "v"))).toEqual(["INVALID_VALUE"]);
    }
  });

  it("接受冻结错误码的错误对象", () => {
    for (const code of ["#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#N/A", "#NUM!", "#NULL!", "#CYCLE!", "#ERROR!"]) {
      expect(validateValue({ error: code }, "v"), code).toEqual([]);
    }
  });

  it("拒绝未知错误码", () => {
    expect(codes(validateValue({ error: "#UNKNOWN" }, "v"))).toEqual([
      "INVALID_ERROR_CODE",
    ]);
    expect(codes(validateValue({ error: "" }, "v"))).toEqual(["INVALID_ERROR_CODE"]);
  });

  it("拒绝畸形错误对象", () => {
    for (const value of [{ error: 42 }, { error: "#VALUE!", extra: 1 }, { code: "#VALUE!" }] as unknown[]) {
      expect(codes(validateValue(value, "v"))).toEqual(["INVALID_VALUE"]);
    }
  });
});

// ---------------------------------------------------------------------------
// 表格校验
// ---------------------------------------------------------------------------

describe("validateGrid", () => {
  it("接受 1×1 空白表与 200×20 上界表", () => {
    expect(validateGrid([[null]])).toEqual([]);
    expect(validateGrid(makeGrid(200, 20))).toEqual([]);
  });

  it("接受 §5.5 样例形状的表格", () => {
    const grid: Grid = [
      ["姓名", "分数", null],
      ["甲", 60, null],
      ["乙", 59, null],
    ];
    expect(validateGrid(grid)).toEqual([]);
  });

  it("201 行拒绝 GRID_TOO_MANY_ROWS", () => {
    expect(codes(validateGrid(makeGrid(201, 20)))).toContain("GRID_TOO_MANY_ROWS");
  });

  it("21 列拒绝 GRID_TOO_MANY_COLS", () => {
    expect(codes(validateGrid(makeGrid(3, 21)))).toContain("GRID_TOO_MANY_COLS");
  });

  it("参差行拒绝 GRID_RAGGED", () => {
    const grid: Grid = [[null, null], [null]];
    expect(codes(validateGrid(grid))).toContain("GRID_RAGGED");
  });

  it("空表拒绝 EMPTY_GRID，空行拒绝 EMPTY_ROW", () => {
    expect(codes(validateGrid([]))).toEqual(["EMPTY_GRID"]);
    expect(codes(validateGrid([[]]))).toEqual(["EMPTY_ROW"]);
  });

  it("非数组拒绝 INVALID_GRID", () => {
    expect(codes(validateGrid("not-a-grid" as unknown as Grid))).toEqual([
      "INVALID_GRID",
    ]);
  });

  it("非数组行拒绝 INVALID_ROW", () => {
    const grid = [[null], "not-a-row", [null]] as unknown as Grid;
    expect(codes(validateGrid(grid))).toContain("INVALID_ROW");
  });

  it("逐个上报非法单元格值并定位到 grid[r][c]", () => {
    const grid = [[60, Number.NaN], [undefined as unknown as Value, "#VALUE!"]];
    const issues = validateGrid(grid);
    expect(codes(issues)).toEqual(["INVALID_VALUE", "INVALID_VALUE"]);
    expect(issues.map((i) => i.path)).toEqual(["grid[0][1]", "grid[1][0]"]);
  });

  it("接受合法错误值、拒绝未知错误码", () => {
    expect(validateGrid([[{ error: "#DIV/0!" }]])).toEqual([]);
    expect(codes(validateGrid([[{ error: "#NOPE" }]]))).toEqual([
      "INVALID_ERROR_CODE",
    ]);
  });
});

// ---------------------------------------------------------------------------
// 公式放置位置校验
// ---------------------------------------------------------------------------

describe("validateFormulaCell", () => {
  it("接受界内位置 C2、A1、T200", () => {
    for (const cell of ["C2", "A1", "T200", "c2", "$C$2"]) {
      expect(validateFormulaCell(cell, BOUNDS_200x20), cell).toEqual([]);
    }
  });

  it("界外位置拒绝 CELL_OUT_OF_BOUNDS", () => {
    for (const cell of ["U1", "A201", "AA1"]) {
      expect(codes(validateFormulaCell(cell, BOUNDS_200x20)), cell).toEqual([
        "CELL_OUT_OF_BOUNDS",
      ]);
    }
  });

  it("畸形地址拒绝 INVALID_CELL_ADDRESS", () => {
    for (const cell of ["", "C", "2", "C0", "A-1", 42, null] as unknown[]) {
      expect(codes(validateFormulaCell(cell, BOUNDS_200x20))).toEqual([
        "INVALID_CELL_ADDRESS",
      ]);
    }
  });
});

// ---------------------------------------------------------------------------
// 测试案例校验
// ---------------------------------------------------------------------------

describe("validateTestCase", () => {
  it("合法案例无问题", () => {
    expect(
      validateTestCase(
        validCase({ inputPatch: { B2: 60 }, expected: "通过" }),
        BOUNDS_200x20,
      ),
    ).toEqual([]);
  });

  it("空 id 拒绝 INVALID_CASE_ID", () => {
    expect(codes(validateTestCase(validCase({ id: "" }), BOUNDS_200x20))).toEqual([
      "INVALID_CASE_ID",
    ]);
  });

  it("formulaCell 界外拒绝 CELL_OUT_OF_BOUNDS 且路径为 cases 字段", () => {
    const issues = validateTestCase(validCase({ formulaCell: "U1" }), BOUNDS_200x20, "cases[0]");
    expect(codes(issues)).toEqual(["CELL_OUT_OF_BOUNDS"]);
    expect(issues[0]?.path).toBe("cases[0].formulaCell");
  });

  it("inputPatch 键界外或畸形分别报错", () => {
    expect(
      codes(validateTestCase(validCase({ inputPatch: { U1: 1 } }), BOUNDS_200x20)),
    ).toEqual(["CELL_OUT_OF_BOUNDS"]);
    expect(
      codes(validateTestCase(validCase({ inputPatch: { XX: 1 } }), BOUNDS_200x20)),
    ).toEqual(["INVALID_CELL_ADDRESS"]);
  });

  it("inputPatch 值非法按路径上报", () => {
    const issues = validateTestCase(
      validCase({ inputPatch: { B2: Number.NaN } }),
      BOUNDS_200x20,
    );
    expect(codes(issues)).toEqual(["INVALID_VALUE"]);
    expect(issues[0]?.path).toBe("testCase.inputPatch.B2");
  });

  it("inputPatch 非对象拒绝 INVALID_INPUT_PATCH", () => {
    expect(
      codes(
        validateTestCase(
          validCase({ inputPatch: "B2" as unknown as Record<string, Value> }),
          BOUNDS_200x20,
        ),
      ),
    ).toEqual(["INVALID_INPUT_PATCH"]);
  });

  it("缺失 expected（undefined）拒绝 INVALID_VALUE：FR03 强制期望值", () => {
    const testCase = validCase();
    delete (testCase as Partial<TestCase>).expected;
    expect(codes(validateTestCase(testCase, BOUNDS_200x20))).toEqual([
      "INVALID_VALUE",
    ]);
  });

  it("tags 必须为字符串数组，note 必须为字符串", () => {
    expect(
      codes(
        validateTestCase(
          validCase({ tags: "边界" as unknown as string[] }),
          BOUNDS_200x20,
        ),
      ),
    ).toEqual(["INVALID_TAGS"]);
    expect(
      codes(
        validateTestCase(validCase({ tags: [1] as unknown as string[] }), BOUNDS_200x20),
      ),
    ).toEqual(["INVALID_TAGS"]);
    expect(
      codes(
        validateTestCase(validCase({ note: 42 as unknown as string }), BOUNDS_200x20),
      ),
    ).toEqual(["INVALID_NOTE"]);
  });
});

describe("validateTestCases", () => {
  it("接受 1 个与 30 个案例", () => {
    expect(validateTestCases([validCase()], BOUNDS_200x20)).toEqual([]);
    const thirty = Array.from({ length: 30 }, (_, i) => validCase({ id: `c${i}` }));
    expect(validateTestCases(thirty, BOUNDS_200x20)).toEqual([]);
  });

  it("0 个案例拒绝 TOO_FEW_CASES，31 个拒绝 TOO_MANY_CASES", () => {
    expect(codes(validateTestCases([], BOUNDS_200x20))).toEqual(["TOO_FEW_CASES"]);
    const thirtyOne = Array.from({ length: 31 }, (_, i) => validCase({ id: `c${i}` }));
    expect(codes(validateTestCases(thirtyOne, BOUNDS_200x20))).toEqual([
      "TOO_MANY_CASES",
    ]);
  });

  it("重复 id 只在第二次出现处报 DUPLICATE_CASE_ID", () => {
    const issues = validateTestCases(
      [validCase({ id: "c1" }), validCase({ id: "c1" }), validCase({ id: "c2" })],
      BOUNDS_200x20,
    );
    expect(codes(issues)).toEqual(["DUPLICATE_CASE_ID"]);
    expect(issues[0]?.path).toBe("cases[1].id");
  });

  it("非数组拒绝 INVALID_CASES", () => {
    expect(codes(validateTestCases("x" as unknown as TestCase[], BOUNDS_200x20))).toEqual([
      "INVALID_CASES",
    ]);
  });

  it("逐个案例的问题路径带 cases[i] 前缀", () => {
    const issues = validateTestCases(
      [validCase(), validCase({ id: "c2", formulaCell: "U1" })],
      BOUNDS_200x20,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe("cases[1].formulaCell");
  });
});

// ---------------------------------------------------------------------------
// 变异体校验
// ---------------------------------------------------------------------------

describe("validateMutants", () => {
  it("接受空集合与 64 个合法变异体", () => {
    expect(validateMutants([])).toEqual([]);
    const sixtyFour = Array.from({ length: 64 }, (_, i) =>
      validMutant({ id: `m${i}` }),
    );
    expect(validateMutants(sixtyFour)).toEqual([]);
  });

  it("65 个拒绝 TOO_MANY_MUTANTS", () => {
    const sixtyFive = Array.from({ length: 65 }, (_, i) =>
      validMutant({ id: `m${i}` }),
    );
    expect(codes(validateMutants(sixtyFive))).toEqual(["TOO_MANY_MUTANTS"]);
  });

  it("非法算子、空公式、重复 id 分别报错", () => {
    expect(
      codes(validateMutants([validMutant({ operator: "M08" as never })])),
    ).toEqual(["INVALID_MUTANT_OPERATOR"]);
    expect(codes(validateMutants([validMutant({ formula: "  " })]))).toEqual([
      "INVALID_MUTANT_FORMULA",
    ]);
    expect(
      codes(validateMutants([validMutant({ id: "m1" }), validMutant({ id: "m1" })])),
    ).toEqual(["DUPLICATE_MUTANT_ID"]);
  });

  it("changedSpan 必须为公式内的合法半开区间", () => {
    expect(validateMutants([validMutant({ changedSpan: [6, 7] })])).toEqual([]);
    const formula = validMutant().formula;
    expect(
      codes(validateMutants([validMutant({ changedSpan: [7, 6] })])),
    ).toEqual(["INVALID_CHANGED_SPAN"]);
    expect(
      codes(validateMutants([validMutant({ changedSpan: [-1, 2] })])),
    ).toEqual(["INVALID_CHANGED_SPAN"]);
    expect(
      codes(validateMutants([validMutant({ changedSpan: [0, formula.length + 1] })])),
    ).toEqual(["INVALID_CHANGED_SPAN"]);
    expect(
      codes(validateMutants([validMutant({ changedSpan: [0, formula.length] })])),
    ).toEqual([]);
  });

  it("非数组拒绝 INVALID_MUTANTS", () => {
    expect(codes(validateMutants("x" as unknown as Mutant[]))).toEqual([
      "INVALID_MUTANTS",
    ]);
  });
});

// ---------------------------------------------------------------------------
// 组合入口
// ---------------------------------------------------------------------------

describe("validateRunInput", () => {
  it("合法表格 + 合法案例无问题", () => {
    const grid = makeGrid(5, 5);
    expect(validateRunInput(grid, [validCase({ formulaCell: "C2" })])).toEqual([]);
  });

  it("表格合法时案例位置按实际表格尺寸判定", () => {
    const grid = makeGrid(3, 3);
    const issues = validateRunInput(grid, [validCase({ formulaCell: "D2" })]);
    expect(codes(issues)).toEqual(["CELL_OUT_OF_BOUNDS"]);
  });

  it("表格非法时不叠加误导性越界报错", () => {
    const grid = makeGrid(201, 3);
    const issues = validateRunInput(grid, [validCase({ formulaCell: "C2" })]);
    expect(codes(issues)).toEqual(["GRID_TOO_MANY_ROWS"]);
  });
});
