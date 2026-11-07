/**
 * P014-T003：HyperFormula 适配层测试（src/engine/hyperformula.ts）。
 *
 * 覆盖：13 个支持函数的真实求值；错误码到 T002 冻结 9 码的映射
 *（含 SPILL/LIC 两个冻结码之外的引擎码）；引用平移的端到端求值；
 * 策略门禁（未通过策略的公式绝不送进引擎）；实例生命周期。
 * 引擎行为以实测为准（探针见 handoffs/P014-T003.md §6）。
 *
 * 注意：除非测试本身在验平移，formulaCell 一律用默认 C2（与基准
 * 相同，无平移），避免平移改写被测引用。
 */
import { describe, expect, it } from "vitest";
import {
  CellError,
  DetailedCellError,
  ErrorType,
} from "hyperformula";
import {
  ENGINE_VERSION,
  HyperFormulaEngine,
  evaluateFormula,
  mapEngineValue,
} from "../../src/engine/hyperformula.js";
import type { Grid, Value } from "../../src/core/types.js";

describe("evaluateFormula：13 个支持函数真实求值", () => {
  it("项目书 §5.5 示例：IF 阈值分类", () => {
    // B2 在第 2 行，表格须有 2 行。
    expect(evaluateFormula('=IF(B2>=60,"通过","补考")', [[null, null], [null, 60]]).value).toBe("通过");
    expect(evaluateFormula('=IF(B2>=60,"通过","补考")', [[null, null], [null, 59]]).value).toBe("补考");
    expect(evaluateFormula('=IF(B2>=60,"通过","补考")', [[null, null], [null, 0]]).value).toBe("补考");
  });

  it("汇总与统计函数", () => {
    expect(evaluateFormula("=SUM(A1:A3)", [[1], [2], [3]]).value).toBe(6);
    expect(evaluateFormula("=AVERAGE(A1:A3)", [[1], [2], [3]]).value).toBe(2);
    expect(evaluateFormula("=COUNT(A1:A4)", [[1], ["x"], [null], [4]]).value).toBe(2);
    expect(evaluateFormula("=COUNTA(A1:A4)", [[1], ["x"], [null], [4]]).value).toBe(3);
    expect(evaluateFormula("=MIN(A1:A3)", [[3], [1], [2]]).value).toBe(1);
    expect(evaluateFormula("=MAX(A1:A3)", [[3], [1], [2]]).value).toBe(3);
    expect(evaluateFormula("=ABS(A1)", [[-7]]).value).toBe(7);
    expect(evaluateFormula("=ROUND(A1,2)", [[2.3456]]).value).toBe(2.35);
  });

  it("条件统计函数", () => {
    const grid: Grid = [
      ["a", 10],
      ["b", 20],
      [null, 30],
      ["a", -5],
    ];
    expect(evaluateFormula('=SUMIF(A1:A4,"a",B1:B4)', grid).value).toBe(5);
    expect(evaluateFormula('=COUNTIF(A1:A4,"a")', grid).value).toBe(2);
  });

  it("逻辑函数与比较返回布尔值", () => {
    expect(evaluateFormula("=AND(A1>0,B1>0)", [[1, 2]]).value).toBe(true);
    expect(evaluateFormula("=OR(A1>0,B1>0)", [[-1, -2]]).value).toBe(false);
    expect(evaluateFormula("=A1<>B1", [[1, 2]]).value).toBe(true);
  });

  it("空白单元格求值为空白（null）", () => {
    expect(evaluateFormula("=C1", [[1, 2]]).value).toBeNull();
  });

  it("引擎版本为冻结的 3.5.0", () => {
    expect(ENGINE_VERSION).toBe("3.5.0");
    expect(evaluateFormula("=A1", [[1]]).engineVersion).toBe("3.5.0");
  });
});

describe("evaluateFormula：引用平移端到端", () => {
  it("公式从 C2 平移到 C3/C5，相对引用跟着走", () => {
    const grid: Grid = [
      [null, null, null], // 第 1 行
      [null, 59, null], // B2=59
      [null, 70, null], // B3=70
      [null, 60, null], // B4=60
      [null, 50, null], // B5=50
    ];
    const atC2 = evaluateFormula('=IF(B2>=60,"通过","补考")', grid, "C2");
    expect(atC2.value).toBe("补考");
    expect(atC2.relocatedFormula).toBe('=IF(B2>=60,"通过","补考")');
    const atC3 = evaluateFormula('=IF(B2>=60,"通过","补考")', grid, "C3");
    expect(atC3.value).toBe("通过");
    expect(atC3.relocatedFormula).toBe('=IF(B3>=60,"通过","补考")');
    const atC5 = evaluateFormula('=IF(B2>=60,"通过","补考")', grid, "C5");
    expect(atC5.value).toBe("补考");
    expect(atC5.relocatedFormula).toBe('=IF(B5>=60,"通过","补考")');
  });

  it("绝对引用不随平移移动", () => {
    const grid: Grid = [
      [null, 60, null],
      [null, 59, null],
      [null, 70, null],
    ];
    const result = evaluateFormula("=$B$2+1", grid, "C4");
    expect(result.value).toBe(60);
    expect(result.relocatedFormula).toBe("=$B$2+1");
  });

  it("平移出界的引用替换为 #REF! 并由引擎求值", () => {
    // 公式写在 C2、引用 B1；平移到 C1 后 B1 → B0，出界。
    const result = evaluateFormula("=B1+1", [[null, 5]], "C1");
    expect(result.relocatedFormula).toBe("=#REF!+1");
    expect(result.value).toEqual({ error: "#REF!" });
    expect(result.rawError).toBe("#REF!");
  });

  it("baseCell 可指定：公式按其他基准书写", () => {
    const grid: Grid = [
      [null, 60, null],
      [null, 59, null],
    ];
    // 公式按 C3 书写（B3=59），在 C3 求值不平移。
    const result = evaluateFormula('=IF(B3>=60,"通过","补考")', grid, "C3", "C3");
    expect(result.value).toBe("补考");
    expect(result.relocatedFormula).toBe('=IF(B3>=60,"通过","补考")');
  });
});

describe("evaluateFormula：错误码映射", () => {
  it("除零报 #DIV/0!", () => {
    const result = evaluateFormula("=1/0", [[1]]);
    expect(result.value).toEqual({ error: "#DIV/0!" });
    expect(result.rawError).toBe("#DIV/0!");
    expect(result.unmappedError).toBeNull();
  });

  it("文本参与算术报 #VALUE!", () => {
    const result = evaluateFormula("=A1+A2", [["x"], [1]]);
    expect(result.value).toEqual({ error: "#VALUE!" });
    expect(result.rawError).toBe("#VALUE!");
  });

  it("循环引用报 #CYCLE!", () => {
    // 公式放在 C2、引用 C2 自身 → 循环。
    const result = evaluateFormula("=C2+1", [[1]]);
    expect(result.value).toEqual({ error: "#CYCLE!" });
    expect(result.rawError).toBe("#CYCLE!");
  });

  it("裸范围作公式报 #VALUE!", () => {
    const result = evaluateFormula("=A1:B2", [[1, 2]]);
    expect(result.value).toEqual({ error: "#VALUE!" });
  });

  it("输入错误值无损往返（除 #NULL!，见下一条）", () => {
    const grid: Grid = [[{ error: "#DIV/0!" }]];
    expect(evaluateFormula("=A1", grid).value).toEqual({ error: "#DIV/0!" });
    const grid2: Grid = [[{ error: "#N/A" }]];
    expect(evaluateFormula("=A1", grid2).value).toEqual({ error: "#N/A" });
  });

  it("已知限制：输入错误值 #NULL! 在引擎内退化为字符串", () => {
    // HyperFormula 的错误字面量表不含 NULL，buildFromArray 时
    // "#NULL!" 被当作普通字符串存入。此测试把该限制钉死：
    // 若未来引擎版本改变行为，测试会响亮失败而不是静默改语义。
    const grid: Grid = [[{ error: "#NULL!" }]];
    const result = evaluateFormula("=A1", grid);
    expect(result.value).toBe("#NULL!");
  });
});

describe("mapEngineValue：全部引擎错误类型核对", () => {
  it.each([
    [ErrorType.DIV_BY_ZERO, "#DIV/0!", null],
    [ErrorType.NAME, "#NAME?", null],
    [ErrorType.VALUE, "#VALUE!", null],
    [ErrorType.NUM, "#NUM!", null],
    [ErrorType.NA, "#N/A", null],
    [ErrorType.CYCLE, "#CYCLE!", null],
    [ErrorType.REF, "#REF!", null],
    [ErrorType.ERROR, "#ERROR!", null],
  ] as Array<[ErrorType, string, null]>)("%s → %s（冻结码，无 unmapped）", (type, code) => {
    const raw = new DetailedCellError(new CellError(type), code);
    const mapped = mapEngineValue(raw);
    expect(mapped.value).toEqual({ error: code });
    expect(mapped.rawError).toBe(code);
    expect(mapped.unmappedError).toBeNull();
  });

  it("SPILL 与 LIC 不在冻结 9 码中：按 #ERROR! 计并保留原始字符串", () => {
    for (const [type, rawString] of [
      [ErrorType.SPILL, "#SPILL!"],
      [ErrorType.LIC, "#LICENCE!"],
    ] as Array<[ErrorType, string]>) {
      const raw = new DetailedCellError(new CellError(type), rawString);
      const mapped = mapEngineValue(raw);
      expect(mapped.value).toEqual({ error: "#ERROR!" });
      expect(mapped.rawError).toBe(rawString);
      expect(mapped.unmappedError).toBe(rawString);
    }
  });

  it("非有限数字按 #NUM! 计", () => {
    expect(mapEngineValue(Number.POSITIVE_INFINITY).value).toEqual({ error: "#NUM!" });
    expect(mapEngineValue(Number.NaN).value).toEqual({ error: "#NUM!" });
  });

  it("正常值原样返回", () => {
    expect(mapEngineValue(42)).toEqual({ value: 42, rawError: null, unmappedError: null });
    expect(mapEngineValue("x")).toEqual({ value: "x", rawError: null, unmappedError: null });
    expect(mapEngineValue(true)).toEqual({ value: true, rawError: null, unmappedError: null });
    expect(mapEngineValue(null)).toEqual({ value: null, rawError: null, unmappedError: null });
  });
});

describe("HyperFormulaEngine：策略门禁与生命周期", () => {
  it("未通过策略的公式绝不送进引擎，直接抛错", () => {
    const grid: Grid = [[1]];
    expect(() => evaluateFormula("=NOW()", grid)).toThrow("未通过策略校验");
    expect(() => evaluateFormula("=VLOOKUP(A1,B1,2)", grid)).toThrow("未通过策略校验");
    expect(() => evaluateFormula("=Sheet1!A1", grid)).toThrow("未通过策略校验");
    expect(() => evaluateFormula("SUM(A1)", grid)).toThrow("未通过策略校验");
    expect(() => evaluateFormula("=A1%", grid)).toThrow("未通过策略校验");
  });

  it("非法 formulaCell / baseCell 抛 RangeError", () => {
    const grid: Grid = [[1]];
    expect(() => evaluateFormula("=A1", grid, "ZZZ")).toThrow(RangeError);
    expect(() => evaluateFormula("=A1", grid, "C2", "A0")).toThrow(RangeError);
  });

  it("非法表格在构造时抛错", () => {
    const ragged = [[1], [1, 2]] as unknown as Grid;
    expect(() => new HyperFormulaEngine(ragged)).toThrow("输入表格非法");
  });

  it("同一实例可重复求值同一单元格；销毁后求值抛错", () => {
    const engine = new HyperFormulaEngine([[1, 2]]);
    expect(engine.destroyed).toBe(false);
    expect(engine.evaluate("=SUM(A1:B1)").value).toBe(3);
    expect(engine.evaluate("=A1*10").value).toBe(10);
    engine.destroy();
    expect(engine.destroyed).toBe(true);
    expect(() => engine.evaluate("=A1")).toThrow("已销毁");
    engine.destroy(); // 重复销毁无副作用。
  });

  it("T012 P1-2 回归：同一实例多次求值，旧公式格不残留", () => {
    // 审查者探针复现：=A2+100 在 C2 得 103 后，=$C$2 在 D2 应读到
    // C2 的原始值（空白 null），而不是旧公式的残留结果 103。
    const grid: Grid = [
      [1, 2, null, null],
      [3, 4, null, null],
    ];
    const engine = new HyperFormulaEngine(grid);
    try {
      expect(engine.evaluate("=A2+100", "C2").value).toBe(103);
      expect(engine.evaluate("=$C$2", "D2").value).toBeNull();
    } finally {
      engine.destroy();
    }
  });

  it("T012 P1-2：上一个公式格恢复为构造时表格的原始值", () => {
    // C1 原值为 30：先在 C1 放公式（按 C2 基准书写 "=A2+1"，平移
    // 到 C1 后为 "=A1+1"，得 11），再从 D1 读 $C$1 应得恢复后的
    // 原始值 30，而不是旧公式结果 11。
    const grid: Grid = [
      [10, 20, 30],
      [40, 50, 60],
    ];
    const engine = new HyperFormulaEngine(grid);
    try {
      expect(engine.evaluate("=A2+1", "C1").value).toBe(11);
      expect(engine.evaluate("=$C$1", "D1").value).toBe(30);
    } finally {
      engine.destroy();
    }
  });

  it("T012 P1-2：同一实例多次求值逐项等同于每次新建实例", () => {
    // 同一序列的公式/位置，逐项对照 evaluateFormula（每次新建
    // 实例）的结果；含跨格往返（C2 → D2 → C2 再写回）。
    const grid: Grid = [
      [1, 2, null, null],
      [3, 4, null, null],
    ];
    const steps: Array<[string, string]> = [
      ["=A2+100", "C2"],
      ["=$C$2", "D2"],
      ["=B2*2", "C2"],
      ["=$C$2", "D3"],
      ["=$A$1+$B$1", "D2"],
      ["=A2+100", "C2"],
    ];
    const engine = new HyperFormulaEngine(grid);
    try {
      for (const [formula, cell] of steps) {
        expect(engine.evaluate(formula, cell).value).toEqual(
          evaluateFormula(formula, grid, cell).value,
        );
      }
    } finally {
      engine.destroy();
    }
  });

  it("evaluateFormula 每次新建实例：无跨调用残留", () => {
    // 第一次在 C2 放公式 "=B2+1"（=60）；第二次在 D2 放公式 "=$C$2+1"。
    // 相对引用会随放置移动，须用绝对引用 $C$2 才能指回第一次的格子：
    // 若实例被复用，C2 仍留着旧公式，第二次会读到 60 → 61；
    // 新实例下 C2 在原表中是空白 → 1。
    const grid: Grid = [
      [null, 60, null],
      [null, 59, null],
    ];
    expect(evaluateFormula("=B2+1", grid, "C2").value).toBe(60);
    expect(evaluateFormula("=$C$2+1", grid, "D2").value).toBe(1);
  });

  it("公式结果类型与 Value 冻结集一致", () => {
    const value: Value = evaluateFormula("=1/0", [[1]]).value;
    expect(typeof value === "object" && value !== null && "error" in value).toBe(true);
  });
});

describe("NEW-P2-2：分号风格（Google Sheets）求值", () => {
  it("分号分隔的公式真实求值：SUM / IF / ROUND", () => {
    expect(
      evaluateFormula("=SUM(A1:A2;B1)", [[1, 2], [3, 4]], "C2", "C2", {
        argumentSeparator: ";",
      }).value,
    ).toBe(6);
    expect(
      evaluateFormula('=IF(B2>=60;"通过";"补考")', [[null, null], [null, 60]], "C2", "C2", {
        argumentSeparator: ";",
      }).value,
    ).toBe("通过");
    expect(
      evaluateFormula('=IF(B2>=60;"通过";"补考")', [[null, null], [null, 59]], "C2", "C2", {
        argumentSeparator: ";",
      }).value,
    ).toBe("补考");
    expect(
      evaluateFormula("=ROUND(A1;2)", [[2.3456]], "C2", "C2", {
        argumentSeparator: ";",
      }).value,
    ).toBe(2.35);
  });

  it("分号风格下逗号公式被策略门禁拒绝，不进引擎", () => {
    const grid: Grid = [[1, 2]];
    expect(() =>
      evaluateFormula('=IF(B2>=60,"通过","补考")', grid, "C2", "C2", {
        argumentSeparator: ";",
      }),
    ).toThrow("未通过策略校验");
  });

  it("同一实例在分号风格下多次求值无残留（与 P1-2 同源）", () => {
    const grid: Grid = [
      [1, 2, null, null],
      [3, 4, null, null],
    ];
    const engine = new HyperFormulaEngine(grid, { argumentSeparator: ";" });
    try {
      expect(engine.evaluate("=A2+100", "C2").value).toBe(103);
      expect(engine.evaluate("=$C$2", "D2").value).toBeNull();
    } finally {
      engine.destroy();
    }
  });

  it("默认仍为 Excel 风格：分号公式被拒", () => {
    expect(() => evaluateFormula("=SUM(A1:A2;B1)", [[1, 2], [3, 4]])).toThrow(
      "未通过策略校验",
    );
  });
});
