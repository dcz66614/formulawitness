/**
 * P014-T005：M01–M07 变异生成与去重测试（src/core/mutators.ts）。
 *
 * 覆盖：七类算子（每类至少 3 个 fixture 公式，源自 golden FW-A–FW-F 与
 * 边界构造）、去重（规范化公式）、INVALID 标注（M06 位置条件 +
 * 生成器保证返回的变异体全部通过 validateFormula）、64 上限、稳定 ID、
 * changedSpan（变异公式内半开区间）、变异解释。
 * 本文件只测变异生成，不执行公式：KILLED/SURVIVED 与运行时等价性
 * （EQUIVALENT_SUSPECTED）判定属于后续 T007 runner；此处只断言
 * 疑似等价变异体（如 A2*1 → A2/1）照常生成、不被生成器过滤。
 */
import { describe, expect, it } from "vitest";
import {
  generateMutants,
  m06Eligibility,
  normalizeFormula,
} from "../../src/core/mutators.js";
import { validateFormula } from "../../src/core/formula-policy.js";
import type { Mutant } from "../../src/core/types.js";

const BOUNDS_10x5 = { rows: 10, cols: 5 };
const CELLS_TWO = ["C2", "C3"];

function formulas(mutants: Mutant[]): string[] {
  return mutants.map((m) => m.formula);
}

function byId(mutants: Mutant[], id: string): Mutant {
  const found = mutants.find((m) => m.id === id);
  expect(found).toBeDefined();
  return found as Mutant;
}

function byOperator(mutants: Mutant[], operator: string): Mutant[] {
  return mutants.filter((m) => m.operator === operator);
}

describe("M01 比较边界", () => {
  it(">= → >（项目书 §5.5 样例）", () => {
    const mutants = generateMutants('=IF(B2>=60,"通过","补考")', BOUNDS_10x5);
    const m01 = byOperator(mutants, "M01");
    expect(m01).toHaveLength(1);
    expect(m01[0]?.formula).toBe('=IF(B2>60,"通过","补考")');
    expect(m01[0]?.id).toBe("M01-001");
    expect(m01[0]?.changedSpan).toEqual([6, 7]);
    expect(m01[0]?.formula.slice(6, 7)).toBe(">");
    expect(m01[0]?.explanation).toContain("M01");
    expect(m01[0]?.explanation).toContain("B2>=60");
    expect(m01[0]?.explanation).toContain(JSON.stringify(m01[0]?.formula));
  });

  it("AND 内两个边界各变一次（>= 与 <=）", () => {
    const mutants = generateMutants(
      '=IF(AND(B2>=60,B2<=100),"通过","补考")',
      BOUNDS_10x5,
    );
    expect(formulas(byOperator(mutants, "M01"))).toEqual([
      '=IF(AND(B2>60,B2<=100),"通过","补考")',
      '=IF(AND(B2>=60,B2<100),"通过","补考")',
    ]);
  });

  it("OR 内 > 与 < 各变一次", () => {
    const mutants = generateMutants(
      '=IF(OR(A2>0,B2<0),"混合","其他")',
      BOUNDS_10x5,
    );
    expect(formulas(byOperator(mutants, "M01"))).toEqual([
      '=IF(OR(A2>=0,B2<0),"混合","其他")',
      '=IF(OR(A2>0,B2<=0),"混合","其他")',
    ]);
  });

  it("不碰 = 与 <>", () => {
    expect(byOperator(generateMutants("=A2=B2", BOUNDS_10x5), "M01")).toHaveLength(0);
    expect(byOperator(generateMutants("=A2<>B2", BOUNDS_10x5), "M01")).toHaveLength(0);
    expect(byOperator(generateMutants("=A2=B2", BOUNDS_10x5), "M02")).toHaveLength(0);
    expect(byOperator(generateMutants("=A2<>B2", BOUNDS_10x5), "M02")).toHaveLength(0);
  });
});

describe("M02 比较方向", () => {
  it(">= → <=（项目书 §5.5 样例）", () => {
    const mutants = generateMutants('=IF(B2>=60,"通过","补考")', BOUNDS_10x5);
    const m02 = byOperator(mutants, "M02");
    expect(m02).toHaveLength(1);
    expect(m02[0]?.formula).toBe('=IF(B2<=60,"通过","补考")');
    expect(m02[0]?.id).toBe("M02-001");
  });

  it("AND 内两个方向各变一次", () => {
    const mutants = generateMutants(
      '=IF(AND(B2>=60,B2<=100),"通过","补考")',
      BOUNDS_10x5,
    );
    expect(formulas(byOperator(mutants, "M02"))).toEqual([
      '=IF(AND(B2<=60,B2<=100),"通过","补考")',
      '=IF(AND(B2>=60,B2>=100),"通过","补考")',
    ]);
  });

  it("OR 内 > 与 < 互换", () => {
    const mutants = generateMutants(
      '=IF(OR(A2>0,B2<0),"混合","其他")',
      BOUNDS_10x5,
    );
    expect(formulas(byOperator(mutants, "M02"))).toEqual([
      '=IF(OR(A2<0,B2<0),"混合","其他")',
      '=IF(OR(A2>0,B2>0),"混合","其他")',
    ]);
  });
});

describe("M03 算术替换", () => {
  it.each([
    ["=A2+B2", "=A2-B2"],
    ["=A2*B2", "=A2/B2"],
    ["=A2/B2", "=A2*B2"],
    ["=A2-B2", "=A2+B2"],
  ])("%s → %s", (formula, expected) => {
    const mutants = generateMutants(formula, BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M03"))).toEqual([expected]);
  });

  it("ABS 内 - → +，且 ^ 不变异", () => {
    const mutants = generateMutants("=ABS(A2^2-B2)", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M03"))).toEqual(["=ABS(A2^2+B2)"]);
    // ^ 不在 M03 的替换表里：没有任何变异体改动 ^。
    expect(mutants.every((m) => m.formula.includes("^"))).toBe(true);
  });

  it("一串四则运算每个运算符各变一次", () => {
    const mutants = generateMutants("=A2+B2-C2*D2/E2^F2", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M03"))).toEqual([
      "=A2-B2-C2*D2/E2^F2",
      "=A2+B2+C2*D2/E2^F2",
      "=A2+B2-C2/D2/E2^F2",
      "=A2+B2-C2*D2*E2^F2",
    ]);
  });
});

describe("M04 范围缩短", () => {
  it("SUM 末端行 -1", () => {
    const mutants = generateMutants("=SUM(B2:B5)", BOUNDS_10x5);
    const m04 = byOperator(mutants, "M04");
    expect(m04).toHaveLength(1);
    expect(m04[0]?.formula).toBe("=SUM(B2:B4)");
    expect(m04[0]?.changedSpan).toEqual([5, 10]);
    expect(m04[0]?.formula.slice(5, 10)).toBe("B2:B4");
  });

  it("COUNTIF 末端行 -1", () => {
    const mutants = generateMutants('=COUNTIF(A2:A8,"完成")', BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M04"))).toEqual([
      '=COUNTIF(A2:A7,"完成")',
    ]);
  });

  it("SUMIF 两个范围各缩短一次", () => {
    const mutants = generateMutants('=SUMIF(A2:A8,"A",B2:B8)', BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M04"))).toEqual([
      '=SUMIF(A2:A7,"A",B2:B8)',
      '=SUMIF(A2:A8,"A",B2:B7)',
    ]);
  });

  it("单行范围不缩短（会反转范围）", () => {
    expect(
      byOperator(generateMutants("=SUM(A2:A2)", BOUNDS_10x5), "M04"),
    ).toHaveLength(0);
  });

  it("反转范围不缩短", () => {
    expect(
      byOperator(generateMutants("=SUM(A10:A2)", BOUNDS_10x5), "M04"),
    ).toHaveLength(0);
  });
});

describe("M05 范围扩展", () => {
  it("SUM 末端行 +1（边界内）", () => {
    const mutants = generateMutants("=SUM(B2:B5)", BOUNDS_10x5);
    const m05 = byOperator(mutants, "M05");
    expect(m05).toHaveLength(1);
    expect(m05[0]?.formula).toBe("=SUM(B2:B6)");
  });

  it("COUNTIF 末端行 +1", () => {
    const mutants = generateMutants('=COUNTIF(A2:A8,"完成")', BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M05"))).toEqual([
      '=COUNTIF(A2:A9,"完成")',
    ]);
  });

  it("单行范围可扩展一行", () => {
    const mutants = generateMutants("=SUM(A2:A2)", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M05"))).toEqual(["=SUM(A2:A3)"]);
  });

  it("末端已在表格边界时不扩展", () => {
    const mutants = generateMutants("=SUM(B2:B5)", { rows: 5, cols: 5 });
    expect(byOperator(mutants, "M05")).toHaveLength(0);
    // M04 仍可缩短。
    expect(formulas(byOperator(mutants, "M04"))).toEqual(["=SUM(B2:B4)"]);
  });

  it("反转范围不扩展", () => {
    expect(
      byOperator(generateMutants("=SUM(A10:A2)", BOUNDS_10x5), "M05"),
    ).toHaveLength(0);
  });
});

describe("M06 引用锁定切换", () => {
  it("相对 → 绝对：每个引用各变一次", () => {
    const mutants = generateMutants("=A2+B2", BOUNDS_10x5, {
      formulaCells: CELLS_TWO,
    });
    expect(formulas(byOperator(mutants, "M06"))).toEqual([
      "=$A$2+B2",
      "=A2+$B$2",
    ]);
    const first = byId(mutants, "M06-001");
    expect(first.changedSpan).toEqual([1, 5]);
    expect(first.formula.slice(1, 5)).toBe("$A$2");
    expect(first.explanation).toContain("相对引用");
    expect(first.explanation).toContain("绝对引用");
  });

  it("绝对 → 相对", () => {
    const mutants = generateMutants("=$A$2+B2", BOUNDS_10x5, {
      formulaCells: CELLS_TWO,
    });
    expect(formulas(byOperator(mutants, "M06"))).toEqual([
      "=A2+B2",
      "=$A$2+$B$2",
    ]);
  });

  it("半锁定互换：$A2 ↔ A$2", () => {
    const mutants = generateMutants("=$A2+B$2", BOUNDS_10x5, {
      formulaCells: CELLS_TWO,
    });
    expect(formulas(byOperator(mutants, "M06"))).toEqual([
      "=A$2+B$2",
      "=$A2+$B2",
    ]);
    expect(byId(mutants, "M06-001").explanation).toContain("列锁定");
    expect(byId(mutants, "M06-001").explanation).toContain("行锁定");
  });

  it("范围两端各变一次，不重复", () => {
    const mutants = generateMutants("=SUM(B2:B5)", BOUNDS_10x5, {
      formulaCells: CELLS_TWO,
    });
    expect(formulas(byOperator(mutants, "M06"))).toEqual([
      "=SUM($B$2:B5)",
      "=SUM(B2:$B$5)",
    ]);
  });

  it("未提供 formulaCells 时默认不生成 M06", () => {
    expect(
      byOperator(generateMutants("=A2+B2", BOUNDS_10x5), "M06"),
    ).toHaveLength(0);
  });

  it("只覆盖一个位置时不生成 M06", () => {
    expect(
      byOperator(
        generateMutants("=A2+B2", BOUNDS_10x5, { formulaCells: ["C2"] }),
        "M06",
      ),
    ).toHaveLength(0);
  });

  it("重复的同一位置只算一个，不生成 M06", () => {
    expect(
      byOperator(
        generateMutants("=A2+B2", BOUNDS_10x5, {
          formulaCells: ["C2", "C2"],
        }),
        "M06",
      ),
    ).toHaveLength(0);
  });

  it("地址大小写不敏感：C2 与 c3 算两个位置", () => {
    expect(
      byOperator(
        generateMutants("=A2+B2", BOUNDS_10x5, {
          formulaCells: ["C2", "c3"],
        }),
        "M06",
      ),
    ).toHaveLength(2);
  });
});

describe("m06Eligibility 判定", () => {
  it("未提供覆盖信息：不启用", () => {
    const result = m06Eligibility(undefined);
    expect(result.enabled).toBe(false);
    expect(result.distinctCells).toBe(0);
    expect(result.reason).toContain("INVALID");
  });

  it("一个位置：不启用，原因写明至少需要 2 个", () => {
    const result = m06Eligibility(["C2"]);
    expect(result.enabled).toBe(false);
    expect(result.distinctCells).toBe(1);
    expect(result.reason).toContain("INVALID");
  });

  it("两个位置：启用", () => {
    const result = m06Eligibility(["C2", "C3"]);
    expect(result.enabled).toBe(true);
    expect(result.distinctCells).toBe(2);
  });

  it("无效地址不计入", () => {
    expect(m06Eligibility(["xx"]).distinctCells).toBe(0);
    expect(m06Eligibility(["C2", "xx"]).distinctCells).toBe(1);
    expect(m06Eligibility([]).enabled).toBe(false);
  });
});

describe("M07 常量邻近替换", () => {
  it("60 → 61 与 59（先 +1 后 -1）", () => {
    const mutants = generateMutants('=IF(B2>=60,"通过","补考")', BOUNDS_10x5);
    const m07 = byOperator(mutants, "M07");
    expect(formulas(m07)).toEqual([
      '=IF(B2>=61,"通过","补考")',
      '=IF(B2>=59,"通过","补考")',
    ]);
    expect(m07.map((m) => m.id)).toEqual(["M07-001", "M07-002"]);
    expect(m07[0]?.changedSpan).toEqual([8, 10]);
    expect(m07[0]?.formula.slice(8, 10)).toBe("61");
    expect(m07[0]?.explanation).toContain("+1");
    expect(m07[1]?.explanation).toContain("-1");
  });

  it("ROUND 的精度参数 2 → 3 与 1", () => {
    const mutants = generateMutants("=ROUND(A2/B2,2)", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M07"))).toEqual([
      "=ROUND(A2/B2,3)",
      "=ROUND(A2/B2,1)",
    ]);
  });

  it("0 → 1 与 -1（-1 变体写作一元负号）", () => {
    const mutants = generateMutants("=A2+0", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M07"))).toEqual(["=A2+1", "=A2+-1"]);
  });

  it("字符串里的数字不动", () => {
    const mutants = generateMutants('=COUNTIF(A2:A8,">=60")', BOUNDS_10x5);
    expect(byOperator(mutants, "M07")).toHaveLength(0);
    expect(
      mutants.some(
        (m) => m.formula.includes("61") || m.formula.includes("59"),
      ),
    ).toBe(false);
  });

  it("小数常量不碰", () => {
    const mutants = generateMutants("=A2*2.5", BOUNDS_10x5);
    expect(byOperator(mutants, "M07")).toHaveLength(0);
  });

  it("科学计数法常量不碰", () => {
    const mutants = generateMutants("=A2*1E3", BOUNDS_10x5);
    expect(byOperator(mutants, "M07")).toHaveLength(0);
  });

  it("非安全整数常量不碰", () => {
    const mutants = generateMutants("=A2+9007199254740993", BOUNDS_10x5);
    expect(byOperator(mutants, "M07")).toHaveLength(0);
    expect(formulas(byOperator(mutants, "M03"))).toEqual([
      "=A2-9007199254740993",
    ]);
  });
});

describe("去重与规范化", () => {
  it("normalizeFormula：去空白、统一大小写、字符串原样保留", () => {
    expect(normalizeFormula('=if( b2>=60, "x", "y" )')).toBe(
      '=IF(B2>=60,"x","y")',
    );
    expect(normalizeFormula('=if(a2="xYz",1,2)')).toBe('=IF(A2="xYz",1,2)');
    expect(normalizeFormula('=A2+"a""b"')).toBe('=A2+"a""b"');
    expect(normalizeFormula('=COUNTIF(A2:A8,">=60")')).toBe(
      '=COUNTIF(A2:A8,">=60")',
    );
  });

  it("一批公式：变异体全部唯一、都不等于原式、全部通过策略校验", () => {
    const battery = [
      '=IF(B2>=60,"通过","补考")',
      '=IF(AND(B2>=60,B2<=100),"通过","补考")',
      '=IF(OR(A2>0,B2<0),"混合","其他")',
      "=SUM(B2:B5)",
      '=COUNTIF(A2:A8,"完成")',
      '=SUMIF(A2:A8,"A",B2:B8)',
      "=A2+B2",
      "=A2*B2",
      "=ABS(A2^2-B2)",
      "=ROUND(A2/B2,2)",
      "=$A2+B$2",
      "=A2+0",
      "=A2*1",
      '=COUNTIF(A2:A8,">=60")',
      "=SUM(A2:A2)",
    ];
    for (const formula of battery) {
      const mutants = generateMutants(formula, BOUNDS_10x5, {
        formulaCells: CELLS_TWO,
      });
      const normalized = mutants.map((m) => normalizeFormula(m.formula));
      expect(new Set(normalized).size).toBe(mutants.length);
      expect(normalized).not.toContain(normalizeFormula(formula));
      for (const mutant of mutants) {
        expect(validateFormula(mutant.formula).ok).toBe(true);
        expect(mutant.explanation).toContain(mutant.operator);
        expect(mutant.explanation).toContain(JSON.stringify(mutant.formula));
        expect(mutant.changedSpan[0]).toBeGreaterThanOrEqual(0);
        expect(mutant.changedSpan[1]).toBeGreaterThan(mutant.changedSpan[0]);
        expect(mutant.changedSpan[1]).toBeLessThanOrEqual(
          mutant.formula.length,
        );
      }
    }
  });

  it("范围端点不重复生成 M06（每个引用恰好一次）", () => {
    const mutants = generateMutants("=SUM(B2:B5)", BOUNDS_10x5, {
      formulaCells: CELLS_TWO,
    });
    expect(byOperator(mutants, "M06")).toHaveLength(2);
  });
});

describe("疑似等价变异体照常生成（运行时分类属于 T007）", () => {
  it("A2*1 → A2/1（对一切输入等价，生成器不过滤）", () => {
    const mutants = generateMutants("=A2*1", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M03"))).toContain("=A2/1");
  });

  it("A2+0 → A2-0（对一切输入等价，生成器不过滤）", () => {
    const mutants = generateMutants("=A2+0", BOUNDS_10x5);
    expect(formulas(byOperator(mutants, "M03"))).toContain("=A2-0");
  });
});

describe("无效公式与边界", () => {
  it.each([
    "=VLOOKUP(A2,B2:C2,2)", // 未知函数
    "=A2+", // 不完整
    "A2+B2", // 缺少 =
    "=NOW()", // 易变函数
    "", // 空公式
  ])("无效公式 %s 返回空数组", (formula) => {
    expect(generateMutants(formula, BOUNDS_10x5)).toEqual([]);
  });

  it("只有 M06 位点的公式在默认下返回空数组", () => {
    expect(generateMutants("=A2", BOUNDS_10x5)).toEqual([]);
    expect(
      generateMutants("=A2", BOUNDS_10x5, { formulaCells: CELLS_TWO }),
    ).toHaveLength(1);
  });

  it("纯常量公式只有 M07", () => {
    const mutants = generateMutants("=1", BOUNDS_10x5);
    expect(formulas(mutants)).toEqual(["=2", "=0"]);
  });

  it("非法表格边界抛 RangeError", () => {
    expect(() => generateMutants("=A2+B2", { rows: 0, cols: 5 })).toThrow(
      RangeError,
    );
    expect(() => generateMutants("=A2+B2", { rows: 201, cols: 5 })).toThrow(
      RangeError,
    );
    expect(() => generateMutants("=A2+B2", { rows: 10, cols: 0 })).toThrow(
      RangeError,
    );
    expect(() => generateMutants("=A2+B2", { rows: 10, cols: 21 })).toThrow(
      RangeError,
    );
  });
});

describe("64 上限与稳定 ID", () => {
  const bigFormula =
    "=IF(AND(B2>=60,B3>=60,B4>=60,B5>=60,B6>=60,B7>=60,B8>=60,B9>=60,B10>=60,B11>=60,B12>=60),SUM(C2:C20)+D2+D3+D4+D5+D6+D7+D8+D9+D10+D11+D12+D13+D14+D15+D16+D17+D18+D19+D20,0)";

  it("恰好 64 个，按算子顺序截断", () => {
    const mutants = generateMutants(bigFormula, { rows: 25, cols: 5 });
    expect(mutants).toHaveLength(64);
    const counts: Record<string, number> = {
      M01: 0,
      M02: 0,
      M03: 0,
      M04: 0,
      M05: 0,
      M06: 0,
      M07: 0,
    };
    for (const m of mutants) {
      counts[m.operator] = (counts[m.operator] ?? 0) + 1;
    }
    expect(counts).toEqual({
      M01: 11,
      M02: 11,
      M03: 19,
      M04: 1,
      M05: 1,
      M06: 0,
      M07: 21,
    });
    // 第 64 个是第 21 个 M07（第 11 个 60 的 +1 变体），0 的变体被截掉。
    expect(mutants[63]?.id).toBe("M07-021");
    expect(mutants[63]?.formula).toContain("B12>=61");
    expect(mutants[63]?.formula).not.toContain(",1)");
  });

  it("同一输入两次调用输出完全一致（ID 稳定）", () => {
    const first = generateMutants(bigFormula, { rows: 25, cols: 5 });
    const second = generateMutants(bigFormula, { rows: 25, cols: 5 });
    expect(second).toEqual(first);
  });

  it("ID 格式为算子-三位序号，按算子分别从 001 编号", () => {
    const mutants = generateMutants('=IF(B2>=60,"通过","补考")', BOUNDS_10x5);
    expect(mutants.map((m) => m.id)).toEqual([
      "M01-001",
      "M02-001",
      "M07-001",
      "M07-002",
    ]);
    for (const m of mutants) {
      expect(m.id).toMatch(/^M0[1-7]-\d{3}$/);
    }
  });
});

describe("NEW-P2-2：分号风格（Google Sheets）变异体生成", () => {
  it("分号公式生成变异体，分隔符原样保留", () => {
    const mutants = generateMutants('=IF(B2>=60;"通过";"补考")', BOUNDS_10x5, {
      argumentSeparator: ";",
    });
    expect(mutants.length).toBeGreaterThan(0);
    for (const mutant of mutants) {
      expect(mutant.formula).toContain(";");
      expect(mutant.formula).not.toContain(",");
    }
    expect(mutants.map((m) => m.id)).toEqual([
      "M01-001",
      "M02-001",
      "M07-001",
      "M07-002",
    ]);
  });

  it("分号风格下逗号公式返回空数组", () => {
    expect(
      generateMutants('=IF(B2>=60,"通过","补考")', BOUNDS_10x5, {
        argumentSeparator: ";",
      }),
    ).toEqual([]);
  });

  it("默认仍为 Excel 风格：分号公式返回空数组", () => {
    expect(generateMutants('=IF(B2>=60;"通过";"补考")', BOUNDS_10x5)).toEqual([]);
  });
});
