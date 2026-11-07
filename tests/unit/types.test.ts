/**
 * P014-T002 类型契约测试。
 * 目的：冻结常量与核心类型形状与 PROJECT_BOOK.md 1.0.0 §5.2、§5.3、§7.3 一致。
 * 类型本身的形状由本文件能通过 `npm run typecheck` 证明（非法字面量会在
 * 编译期报错）；本文件另在运行期断言冻结常量的取值。
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FORMULA_CELL,
  ERROR_CODES,
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  MAX_MUTANTS,
  MAX_TEST_CASES,
  MIN_TEST_CASES,
  MUTANT_OPERATORS,
  MUTANT_STATUSES,
  NUMBER_TOLERANCE,
  REPORT_SCHEMA_VERSION,
  type Mutant,
  type MutantResult,
  type RunReport,
  type TestCase,
  type Value,
} from "../../src/core/types.js";

describe("冻结边界常量", () => {
  it("表格最多 200 行 × 20 列", () => {
    expect(MAX_GRID_ROWS).toBe(200);
    expect(MAX_GRID_COLS).toBe(20);
  });

  it("测试案例 1–30 个，变异体最多 64 个", () => {
    expect(MIN_TEST_CASES).toBe(1);
    expect(MAX_TEST_CASES).toBe(30);
    expect(MAX_MUTANTS).toBe(64);
  });

  it("数字容差为绝对误差 1e-9", () => {
    expect(NUMBER_TOLERANCE).toBe(1e-9);
  });

  it("formulaCell 默认位置为 C2", () => {
    expect(DEFAULT_FORMULA_CELL).toBe("C2");
  });

  it("报告 schema 版本为 formulawitness.report/1", () => {
    expect(REPORT_SCHEMA_VERSION).toBe("formulawitness.report/1");
  });
});

describe("冻结枚举", () => {
  it("错误码包含 7 个标准 Excel 码与引擎可产生的 #CYCLE!、#ERROR!", () => {
    expect(ERROR_CODES).toEqual([
      "#DIV/0!",
      "#VALUE!",
      "#REF!",
      "#NAME?",
      "#N/A",
      "#NUM!",
      "#NULL!",
      "#CYCLE!",
      "#ERROR!",
    ]);
  });

  it("变异算子为 M01–M07，共 7 个", () => {
    expect(MUTANT_OPERATORS).toEqual(["M01", "M02", "M03", "M04", "M05", "M06", "M07"]);
  });

  it("变异体状态共 5 类", () => {
    expect(MUTANT_STATUSES).toEqual([
      "KILLED",
      "SURVIVED",
      "INVALID",
      "TIMEOUT",
      "EQUIVALENT_SUSPECTED",
    ]);
  });
});

describe("类型形状（编译期 + 运行期）", () => {
  it("Value 覆盖数字/字符串/布尔/空白/错误对象", () => {
    const values: Value[] = [60, "通过", true, null, { error: "#VALUE!" }];
    expect(values).toHaveLength(5);
  });

  it("TestCase 按项目书 §7.3 含全部字段", () => {
    const testCase: TestCase = {
      id: "c1",
      inputPatch: { B2: 60 },
      formulaCell: "C2",
      expected: "通过",
      tags: ["边界"],
      note: "",
    };
    expect(testCase.formulaCell).toBe("C2");
  });

  it("Mutant 按项目书 §7.3 含 changedSpan 半开区间", () => {
    const mutant: Mutant = {
      id: "m1",
      operator: "M01",
      formula: '=IF(B2>60,"通过","补考")',
      changedSpan: [6, 7],
      explanation: "比较边界：> 改为 >=",
    };
    expect(mutant.changedSpan).toEqual([6, 7]);
  });

  it("RunReport 含五类计数，基线失败时 mutationScore 为 null", () => {
    const killed: MutantResult = {
      mutantId: "m1",
      status: "KILLED",
      killedByCaseId: "c1",
      actual: "补考",
      expected: "通过",
      reason: "边界案例区分了原式与变异体",
    };
    const report: RunReport = {
      schemaVersion: REPORT_SCHEMA_VERSION,
      engineVersion: "hyperformula@3.5.0",
      originalFormula: '=IF(B2>=60,"通过","补考")',
      baseline: "FAIL",
      cases: [{ caseId: "c1", actual: "补考", expected: "通过", pass: false }],
      mutants: [killed],
      mutationScore: null,
      counts: { KILLED: 1, SURVIVED: 0, INVALID: 0, TIMEOUT: 0, EQUIVALENT_SUSPECTED: 0 },
      limitations: ["期望值由用户提供；工具不验证业务规则"],
    };
    expect(report.mutationScore).toBeNull();
    expect(report.counts.KILLED).toBe(1);
  });
});
