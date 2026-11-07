/**
 * P014 公式试车台 FormulaWitness — 基线执行与类型/容差比较测试（T006）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.2（容差 1e-9、字符串/布尔严格
 * 比较）、§7.3（TestCase、CaseResult、BaselineStatus）、§7.4（runBaseline
 * 契约）、§4（FR04/FR05）；实施计划 §4（P014-T006）、§7.1（容差）、
 * §7.2（不变量 1、8）。
 *
 * 覆盖：
 * - compareValues：容差边界（1e-9 内外）、类型不同 vs 数值超容差的
 *   原因区分、空白与错误值、NaN 防御；
 * - applyInputPatch：覆盖生效、原表不被改动、非法/越界地址抛错；
 * - runBaseline：inputPatch + formulaCell 平移、BASELINE_FAILED
 *   （status "FAIL"）判定、INCOMPLETE（非法公式/表格/案例/越界
 *   formulaCell）判定、错误值与空白案例；
 * - 48 个 golden cases 全部经 runBaseline 对照（期望值来自独立手工
 *   oracle，见 tests/golden/GOLDEN_FORMULAS.json；本文件只调用生产
 *   runBaseline 求实际值，不生成期望值）。
 */
import { describe, expect, it } from "vitest";
import {
  applyInputPatch,
  compareValues,
  runBaseline,
  valuesEqual,
} from "../../src/core/compare.js";
import {
  NUMBER_TOLERANCE,
  type Grid,
  type TestCase,
  type Value,
} from "../../src/core/types.js";
import goldenRaw from "../../tests/golden/GOLDEN_FORMULAS.json";

/** Golden case（与 GOLDEN_FORMULAS.json 的结构一致）。 */
interface GoldenCase {
  id: string;
  group: string;
  formula: string;
  grid: Grid;
  formulaCell: string;
  expected: Value;
  derivation: string;
  tags: string[];
  note: string;
}

/** Golden 文件顶层结构。 */
interface GoldenFile {
  schemaVersion: string;
  engine: string;
  tolerance: number;
  authoring: string;
  cases: GoldenCase[];
}

const golden = goldenRaw as unknown as GoldenFile;

/** 值的人类可读描述（用于失败信息）。 */
function describeValue(value: Value): string {
  if (value === null) {
    return "空白";
  }
  if (typeof value === "object") {
    return value.error;
  }
  return JSON.stringify(value);
}

/** 构造一个最小合法测试案例（其余字段取默认值）。 */
function makeCase(
  id: string,
  expected: Value,
  inputPatch: Record<string, Value> = {},
  formulaCell = "C2",
): TestCase {
  return { id, inputPatch, formulaCell, expected, tags: [], note: "" };
}

describe("compareValues：数字容差", () => {
  it("完全相等与浮点舍入误差（0.1+0.2 vs 0.3）在容差内", () => {
    const r = compareValues(0.1 + 0.2, 0.3);
    expect(r.equal).toBe(true);
    expect(r.reason).toBe("EQUAL");
    expect(r.difference).toBeLessThanOrEqual(NUMBER_TOLERANCE);
    expect(valuesEqual(0.1 + 0.2, 0.3)).toBe(true);
  });

  it("差值恰为 1e-9 时相等（边界含端点）", () => {
    const r = compareValues(1e-9, 0);
    expect(r.equal).toBe(true);
    expect(r.reason).toBe("EQUAL");
    expect(r.difference).toBe(1e-9);
  });

  it("差值 5e-10 在容差内", () => {
    expect(compareValues(1.0000000005, 1).equal).toBe(true);
  });

  it("差值 2e-9 超出容差，理由为 NUMBER_OUT_OF_TOLERANCE", () => {
    const r = compareValues(1.000000002, 1);
    expect(r.equal).toBe(false);
    expect(r.reason).toBe("NUMBER_OUT_OF_TOLERANCE");
    expect(r.difference).toBeGreaterThan(NUMBER_TOLERANCE);
    expect(valuesEqual(1.000000002, 1)).toBe(false);
  });

  it("0 与 -0 相等", () => {
    expect(compareValues(0, -0).equal).toBe(true);
  });

  it("NaN 与任何数字都不相等（防御分支；validateValue 本就拒绝 NaN 输入）", () => {
    const r = compareValues(Number.NaN, 1);
    expect(r.equal).toBe(false);
    expect(r.reason).toBe("NUMBER_OUT_OF_TOLERANCE");
  });
});

describe("compareValues：字符串 / 布尔 / 空白 / 错误值", () => {
  it("字符串严格比较", () => {
    expect(compareValues("通过", "通过").equal).toBe(true);
    const r = compareValues("通过", "补考");
    expect(r.equal).toBe(false);
    expect(r.reason).toBe("STRING_MISMATCH");
  });

  it("布尔严格比较", () => {
    expect(compareValues(true, true).equal).toBe(true);
    const r = compareValues(true, false);
    expect(r.equal).toBe(false);
    expect(r.reason).toBe("BOOLEAN_MISMATCH");
  });

  it("空白与空白相等；空白与空字符串/0/错误值均为 BLANK_MISMATCH", () => {
    expect(compareValues(null, null).equal).toBe(true);
    expect(compareValues(null, "").reason).toBe("BLANK_MISMATCH");
    expect(compareValues(null, 0).reason).toBe("BLANK_MISMATCH");
    expect(compareValues(null, false).reason).toBe("BLANK_MISMATCH");
    expect(compareValues(null, { error: "#VALUE!" }).reason).toBe(
      "BLANK_MISMATCH",
    );
    expect(compareValues("", null).reason).toBe("BLANK_MISMATCH");
  });

  it("错误码严格比较：同码相等，不同码为 ERROR_MISMATCH", () => {
    expect(
      compareValues({ error: "#DIV/0!" }, { error: "#DIV/0!" }).equal,
    ).toBe(true);
    const r = compareValues({ error: "#DIV/0!" }, { error: "#VALUE!" });
    expect(r.equal).toBe(false);
    expect(r.reason).toBe("ERROR_MISMATCH");
  });
});

describe("compareValues：类型不同 vs 数值超容差的区分", () => {
  it("数字 vs 字符串为 TYPE_MISMATCH（不是 NUMBER_OUT_OF_TOLERANCE）", () => {
    expect(compareValues(60, "60").reason).toBe("TYPE_MISMATCH");
    expect(compareValues("60", 60).reason).toBe("TYPE_MISMATCH");
  });

  it("布尔 vs 数字、字符串 vs 布尔均为 TYPE_MISMATCH", () => {
    expect(compareValues(true, 1).reason).toBe("TYPE_MISMATCH");
    expect(compareValues("true", true).reason).toBe("TYPE_MISMATCH");
    expect(compareValues(1, true).reason).toBe("TYPE_MISMATCH");
  });

  it("错误对象 vs 同名字符串为 TYPE_MISMATCH", () => {
    expect(compareValues({ error: "#DIV/0!" }, "#DIV/0!").reason).toBe(
      "TYPE_MISMATCH",
    );
  });

  it("数值接近但超容差与类型不同理由不同：1.000000002 vs 1 是超容差，60 vs '60' 是类型不同", () => {
    expect(compareValues(1.000000002, 1).reason).toBe(
      "NUMBER_OUT_OF_TOLERANCE",
    );
    expect(compareValues(60, "60").reason).toBe("TYPE_MISMATCH");
  });
});

describe("applyInputPatch", () => {
  const base: Grid = [
    [null, null, null],
    [null, 0, null],
  ];

  it("覆盖生效：B2 由 0 改为 60", () => {
    const patched = applyInputPatch(base, { B2: 60 });
    expect(patched[1]?.[1]).toBe(60);
    expect(patched[0]?.[1]).toBe(null);
  });

  it("不改动原表格（返回新表格、行也是新数组）", () => {
    const patched = applyInputPatch(base, { B2: 60, A2: "x" });
    expect(base[1]?.[1]).toBe(0);
    expect(base[1]?.[0]).toBe(null);
    expect(patched).not.toBe(base);
    expect(patched[1]).not.toBe(base[1]);
  });

  it("可覆盖为空白与错误值", () => {
    const patched = applyInputPatch(base, {
      A2: null,
      B2: { error: "#VALUE!" },
    });
    expect(patched[1]?.[0]).toBe(null);
    expect(patched[1]?.[1]).toEqual({ error: "#VALUE!" });
  });

  it("非法地址与越界地址抛 RangeError", () => {
    expect(() => applyInputPatch(base, { A0: 1 })).toThrow(RangeError);
    expect(() => applyInputPatch(base, { C99: 1 })).toThrow(RangeError);
    expect(() => applyInputPatch(base, { Z2: 1 })).toThrow(RangeError);
  });
});

describe("runBaseline：正常执行与 formulaCell 平移", () => {
  it("同一公式 + inputPatch 覆盖不同 B2，三个案例全部通过 → PASS", async () => {
    const grid: Grid = [
      [null, null, null],
      [null, 0, null],
    ];
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, [
      makeCase("case-60", "通过", { B2: 60 }),
      makeCase("case-59", "补考", { B2: 59 }),
      makeCase("case-0", "补考", { B2: 0 }),
    ]);
    expect(result.status).toBe("PASS");
    expect(result.reason).toBeUndefined();
    expect(result.cases).toHaveLength(3);
    expect(result.cases.map((c) => c.pass)).toEqual([true, true, true]);
    expect(result.cases[0]).toEqual({
      caseId: "case-60",
      actual: "通过",
      expected: "通过",
      pass: true,
    });
  });

  it("golden FW-A01 拆成基础表 + patch：B2=60 → 通过", async () => {
    const grid: Grid = [
      [null, null, null],
      [null, null, null],
    ];
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, [
      makeCase("FW-A01", "通过", { B2: 60 }),
    ]);
    expect(result.status).toBe("PASS");
    expect(result.cases[0]?.actual).toBe("通过");
    // 原表未被 patch 改动。
    expect(grid[1]?.[1]).toBe(null);
  });

  it("formulaCell 平移：同一公式在 C2 与 C3 求值，相对引用随行移动", async () => {
    const grid: Grid = [
      [null, null, null],
      [10, 1, null],
      [20, 3, null],
    ];
    const result = await runBaseline("=A2+B2", grid, [
      makeCase("at-C2", 11, {}, "C2"),
      makeCase("at-C3", 23, {}, "C3"),
    ]);
    expect(result.status).toBe("PASS");
    expect(result.cases.map((c) => c.actual)).toEqual([11, 23]);
  });

  it("错误值案例：A2/B2 且 B2=0 → #DIV/0!，与期望一致即通过", async () => {
    const grid: Grid = [
      [null, null, null],
      [10, 0, null],
    ];
    const result = await runBaseline("=A2/B2", grid, [
      makeCase("div-zero", { error: "#DIV/0!" }),
    ]);
    expect(result.status).toBe("PASS");
    expect(result.cases[0]?.actual).toEqual({ error: "#DIV/0!" });
  });

  it("空白案例：A2 为空白时 IF(A2=\"\") 取空分支（与 golden FW-B01 一致）", async () => {
    const grid: Grid = [
      [null, null, null],
      [null, null, null],
    ];
    const result = await runBaseline('=IF(A2="","空","有值")', grid, [
      makeCase("blank", "空"),
      makeCase("zero", "有值", { A2: 0 }),
      makeCase("empty-string", "空", { A2: "" }),
    ]);
    expect(result.status).toBe("PASS");
    expect(result.cases.map((c) => c.actual)).toEqual([
      "空",
      "有值",
      "空",
    ]);
  });
});

describe("runBaseline：基线门禁 BASELINE_FAILED（status FAIL）", () => {
  it("任一案例失败即 FAIL，失败案例逐例记录 actual/expected，其余案例仍给出结果", async () => {
    const grid: Grid = [
      [null, null, null],
      [null, 0, null],
    ];
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, [
      makeCase("case-60", "通过", { B2: 60 }),
      // B2=59 时实际为“补考”，期望故意写错为“通过”。
      makeCase("case-59-wrong", "通过", { B2: 59 }),
      makeCase("case-0", "补考", { B2: 0 }),
    ]);
    expect(result.status).toBe("FAIL");
    expect(result.cases.map((c) => c.pass)).toEqual([true, false, true]);
    expect(result.cases[1]).toEqual({
      caseId: "case-59-wrong",
      actual: "补考",
      expected: "通过",
      pass: false,
    });
  });

  it("期望类型写错也算失败：数字 60 与字符串 '60' 类型不同", async () => {
    const grid: Grid = [
      [null, null, null],
      [10, 1, null],
    ];
    const result = await runBaseline("=A2+B2", grid, [
      makeCase("type-wrong", "11"),
    ]);
    expect(result.status).toBe("FAIL");
    expect(result.cases[0]?.actual).toBe(11);
    expect(result.cases[0]?.pass).toBe(false);
  });
});

describe("runBaseline：无法执行记 INCOMPLETE（不抛错、不显示为 PASS）", () => {
  const grid: Grid = [
    [null, null, null],
    [null, 0, null],
  ];

  it("易变函数公式 NOW() 被策略拒绝 → INCOMPLETE，cases 为空", async () => {
    const result = await runBaseline("=NOW()", grid, [
      makeCase("c1", "x"),
    ]);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
    expect(result.reason).toContain("VOLATILE_FUNCTION");
  });

  it("未知函数 VLOOKUP 被策略拒绝 → INCOMPLETE", async () => {
    const result = await runBaseline("=VLOOKUP(A2,B2:C5,2)", grid, [
      makeCase("c1", "x"),
    ]);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
    expect(result.reason).toContain("UNKNOWN_FUNCTION");
  });

  it("空表格 → INCOMPLETE", async () => {
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', [], [
      makeCase("c1", "通过"),
    ]);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
    expect(result.reason).toContain("表格");
  });

  it("0 个测试案例 → INCOMPLETE（至少需要 1 个）", async () => {
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, []);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
  });

  it("期望值缺失（undefined）→ INCOMPLETE", async () => {
    const badCase = makeCase("c1", undefined as unknown as Value);
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, [
      badCase,
    ]);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
  });

  it("formulaCell 超出表格范围 → INCOMPLETE", async () => {
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, [
      makeCase("c1", "通过", { B2: 60 }, "C99"),
    ]);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
    expect(result.reason).toContain("超出表格范围");
  });

  it("inputPatch 地址越界 → INCOMPLETE", async () => {
    const result = await runBaseline('=IF(B2>=60,"通过","补考")', grid, [
      makeCase("c1", "通过", { B2: 60, Z9: 1 }),
    ]);
    expect(result.status).toBe("INCOMPLETE");
    expect(result.cases).toEqual([]);
  });
});

describe("runBaseline：48 个 golden cases 全部通过", () => {
  it("结构：共 48 个 case（与 T004 的 golden 测试同一份手工 oracle）", () => {
    expect(golden.cases).toHaveLength(48);
    expect(golden.tolerance).toBe(NUMBER_TOLERANCE);
  });

  for (const c of golden.cases) {
    it(`${c.id}: ${c.formula} @${c.formulaCell} → 期望 ${describeValue(c.expected)}`, async () => {
      const testCase: TestCase = {
        id: c.id,
        inputPatch: {},
        formulaCell: c.formulaCell,
        expected: c.expected,
        tags: c.tags,
        note: c.note,
      };
      const result = await runBaseline(c.formula, c.grid, [testCase]);
      if (result.status !== "PASS") {
        throw new Error(
          `${c.id} 基线未通过：status=${result.status}，` +
            `实际 ${result.cases[0] ? describeValue(result.cases[0].actual) : "（无结果）"}，` +
            `期望 ${describeValue(c.expected)}；` +
            `手工推导：${c.derivation}；` +
            `原因：${result.reason ?? "案例失败"}。` +
            `按实施计划 §11，不得改期望值迎合实现，须独立核实语义。`,
        );
      }
      expect(result.cases).toHaveLength(1);
      expect(result.cases[0]?.pass).toBe(true);
    });
  }
});
