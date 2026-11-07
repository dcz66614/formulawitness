/**
 * P014-T003/T006/T007 补充：EvaluationSession 与 evaluateFormula 的
 * 对照测试（DEFECT-001 修复）。
 *
 * 会话复用只改变求值成本，不改变求值语义：同一（公式、表格、
 * formulaCell）下，会话结果必须与每次新建实例的 evaluateFormula
 * 逐项一致（value、relocatedFormula、rawError、unmappedError）。
 * 残留场景、错误值、尺寸变化、销毁语义均有覆盖。
 */
import { describe, expect, it } from "vitest";
import {
  EvaluationSession,
  evaluateFormula,
  type EngineResult,
} from "../../src/engine/hyperformula.js";
import { applyInputPatch } from "../../src/core/compare.js";
import type { Grid } from "../../src/core/types.js";

function stripResult(result: EngineResult): EngineResult {
  return { ...result };
}

describe("EvaluationSession：与 evaluateFormula 逐项一致", () => {
  it("13 个支持函数 + 错误码：单会话连续求值与新实例一致", () => {
    const grid: Grid = [
      [1, 2, "x"],
      [3, 4, "a"],
      [null, 0, "完成"],
      [5, -2, "A"],
    ];
    const formulas: Array<[string, string]> = [
      ["=SUM(A1:B2)", "C1"],
      ["=AVERAGE(A1:A4)", "C1"],
      ["=COUNT(A1:B4)", "C1"],
      ["=COUNTA(A1:C4)", "C1"],
      ["=IF(B2>=60,\"通过\",\"补考\")", "C2"],
      ["=AND(A1>0,B1>0)", "C1"],
      ["=OR(A1>0,B1>0)", "C1"],
      ["=SUMIF(A1:A4,\"a\",B1:B4)", "C1"],
      ["=COUNTIF(C1:C4,\"完成\")", "D1"],
      ["=ROUND(A1,2)", "C1"],
      ["=MIN(A1:B4)", "C1"],
      ["=MAX(A1:B4)", "C1"],
      ["=ABS(B4)", "C1"],
      ["=1/0", "C1"],
      ["=A1+A3", "C1"], // A3 为空白 → 1
      ["=C2+1", "C2"], // 自引用 → #CYCLE!
    ];
    const session = new EvaluationSession(grid);
    try {
      for (const [formula, cell] of formulas) {
        expect(stripResult(session.evaluate(formula, grid, cell))).toEqual(
          stripResult(evaluateFormula(formula, grid, cell)),
        );
      }
    } finally {
      session.destroy();
    }
  });

  it("T003 钉死的残留场景：会话内 =$C$2+1 在 D2 得 1，不是 61", () => {
    const grid: Grid = [
      [null, 60, null],
      [null, 59, null],
    ];
    const session = new EvaluationSession(grid);
    try {
      expect(session.evaluate("=B2+1", grid, "C2").value).toBe(60);
      expect(session.evaluate("=$C$2+1", grid, "D2").value).toBe(1);
    } finally {
      session.destroy();
    }
  });

  it("交替 formulaCell 与 inputPatch：逐项与新实例一致", () => {
    const grid: Grid = [
      [null, null, null],
      [null, 60, null],
      [null, 59, null],
      [null, 100, null],
    ];
    const steps: Array<{
      formula: string;
      patch: Record<string, number>;
      cell: string;
    }> = [
      { formula: '=IF(B2>=60,"通过","补考")', patch: {}, cell: "C2" },
      { formula: '=IF(B2>=60,"通过","补考")', patch: { B2: 59 }, cell: "C3" },
      { formula: "=B2+1", patch: {}, cell: "D2" },
      { formula: "=$B$2+1", patch: { B2: 10 }, cell: "C4" },
      { formula: "=SUM(B2:B4)", patch: { B3: 0 }, cell: "C2" },
      { formula: '=IF(B2>=60,"通过","补考")', patch: {}, cell: "C2" },
      { formula: "=B3*2", patch: { B2: 5 }, cell: "D3" },
    ];
    const session = new EvaluationSession(grid);
    try {
      for (const step of steps) {
        const patched = applyInputPatch(grid, step.patch);
        expect(
          stripResult(session.evaluate(step.formula, patched, step.cell)),
        ).toEqual(
          stripResult(evaluateFormula(step.formula, patched, step.cell)),
        );
      }
    } finally {
      session.destroy();
    }
  });

  it("patch 覆盖上一个公式格：恢复值与新实例一致", () => {
    const grid: Grid = [
      [null, 60, null],
      [null, 59, null],
    ];
    const session = new EvaluationSession(grid);
    try {
      // 先在 C2 放公式，再把 C2 本身 patch 成 7，求引用 $C$2 的公式。
      expect(session.evaluate("=B2+1", grid, "C2").value).toBe(60);
      const patched = applyInputPatch(grid, { C2: 7 });
      expect(stripResult(session.evaluate("=$C$2+1", patched, "D2"))).toEqual(
        stripResult(evaluateFormula("=$C$2+1", patched, "D2")),
      );
      // 再回到无 patch 的表，C2 应恢复为原始空白。
      expect(session.evaluate("=$C$2+1", grid, "D2").value).toBe(1);
    } finally {
      session.destroy();
    }
  });

  it("错误值往返：#DIV/0!、#N/A 与 #NULL! 退化均与新实例一致", () => {
    const grid: Grid = [
      [{ error: "#DIV/0!" }, 1],
      [{ error: "#N/A" }, 2],
      [{ error: "#NULL!" }, 3],
    ];
    const session = new EvaluationSession(grid);
    try {
      for (const formula of ["=A1", "=A2", "=A3", "=SUM(B1:B3)"]) {
        expect(stripResult(session.evaluate(formula, grid, "C1"))).toEqual(
          stripResult(evaluateFormula(formula, grid, "C1")),
        );
      }
    } finally {
      session.destroy();
    }
  });

  it("表格尺寸变化：整表重置分支与新实例一致", () => {
    const small: Grid = [
      [1, 2],
      [3, 4],
    ];
    const large: Grid = [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ];
    const session = new EvaluationSession(small);
    try {
      // 注意：公式按基位 C2 书写，放到 C1 会把 A1 上移为无效的 A0
      // （新实例同样得 #REF!），故此处用 C2 做对照。
      expect(stripResult(session.evaluate("=SUM(A1:B2)", small, "C2"))).toEqual(
        stripResult(evaluateFormula("=SUM(A1:B2)", small, "C2")),
      );
      expect(stripResult(session.evaluate("=SUM(A1:C3)", large, "C2"))).toEqual(
        stripResult(evaluateFormula("=SUM(A1:C3)", large, "C2")),
      );
      // 再回到小表，仍一致。
      expect(stripResult(session.evaluate("=SUM(A1:B2)", small, "C2"))).toEqual(
        stripResult(evaluateFormula("=SUM(A1:B2)", small, "C2")),
      );
    } finally {
      session.destroy();
    }
  });

  it("同一序列跑两次：结果确定一致", () => {
    const grid: Grid = [
      [3, 10, 3],
      [3, 10, 3],
    ];
    const run = (): EngineResult[] => {
      const session = new EvaluationSession(grid);
      try {
        return [
          session.evaluate("=SUM(A1:C2)", grid, "D1"),
          session.evaluate("=A1+B1", grid, "D2"),
          session.evaluate("=IF(B2>=10,\"是\",\"否\")", grid, "D1"),
        ];
      } finally {
        session.destroy();
      }
    };
    expect(run()).toEqual(run());
  });

  it("非法输入与销毁语义", () => {
    expect(() => new EvaluationSession([[]])).toThrow("输入表格非法");
    const session = new EvaluationSession([[1]]);
    expect(session.destroyed).toBe(false);
    expect(session.engineVersion).toBe("3.5.0");
    expect(() => session.evaluate("=NOW()", [[1]])).toThrow("未通过策略校验");
    expect(() => session.evaluate("=A1", [[1]], "ZZZ")).toThrow(RangeError);
    session.destroy();
    expect(session.destroyed).toBe(true);
    expect(() => session.evaluate("=A1", [[1]])).toThrow("已销毁");
    session.destroy(); // 重复销毁无副作用。
  });
});

describe("EvaluationSession：分号风格（NEW-P2-2）", () => {
  it("分号分隔的公式在会话内求值，与 evaluateFormula 逐项一致", () => {
    const grid: Grid = [
      [1, 2, null],
      [3, 4, null],
    ];
    const session = new EvaluationSession(grid, { argumentSeparator: ";" });
    try {
      expect(
        session.evaluate("=SUM(A1:A2;B1)", grid, "C2").value,
      ).toBe(6);
      expect(
        session.evaluate('=IF(B2>=60;"通过";"补考")', [[null, null], [null, 60]], "C2").value,
      ).toBe("通过");
      expect(
        evaluateFormula('=IF(B2>=60;"通过";"补考")', [[null, null], [null, 60]], "C2", "C2", {
          argumentSeparator: ";",
        }).value,
      ).toBe("通过");
    } finally {
      session.destroy();
    }
  });
});
