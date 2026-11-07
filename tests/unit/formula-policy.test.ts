/**
 * P014-T003：公式 allowlist 测试（src/core/formula-policy.ts）。
 *
 * 覆盖：13 个支持函数的正向可执行形状；未知函数 / 外链 / 易变函数 /
 * 不支持运算符与语法的拒绝；参数个数核对；引用平移（relocateFormula）。
 * 本文件只测策略判定，不执行公式（求值见 tests/unit/hyperformula.test.ts）。
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FORMULA_POLICY,
  policyForArgumentSeparator,
  relocateFormula,
  validateFormula,
  type FormulaIssueCode,
} from "../../src/core/formula-policy.js";
import { parseCellAddress } from "../../src/core/validate.js";

function expectReject(formula: string, code: FormulaIssueCode): void {
  const result = validateFormula(formula);
  expect(result.ok).toBe(false);
  expect(result.issues.length).toBeGreaterThan(0);
  expect(result.issues[0]?.code).toBe(code);
}

function expectAccept(formula: string): string[] {
  const result = validateFormula(formula);
  expect(result.ok).toBe(true);
  expect(result.issues).toEqual([]);
  return result.functionsUsed;
}

describe("validateFormula：13 个支持函数正向", () => {
  const cases: Array<[string, string[]]> = [
    ["=SUM(A1:B2)", ["SUM"]],
    ["=AVERAGE(A1:A5)", ["AVERAGE"]],
    ["=COUNT(A1:A5)", ["COUNT"]],
    ["=COUNTA(A1:A5)", ["COUNTA"]],
    ['=IF(B2>=60,"通过","补考")', ["IF"]],
    ["=AND(A1>0,B1>0)", ["AND"]],
    ["=OR(A1>0,B1>0)", ["OR"]],
    ['=SUMIF(A2:A8,"A",B2:B8)', ["SUMIF"]],
    ['=COUNTIF(A2:A8,"完成")', ["COUNTIF"]],
    ["=ROUND(A1,2)", ["ROUND"]],
    ["=MIN(A1:A5)", ["MIN"]],
    ["=MAX(A1:A5)", ["MAX"]],
    ["=ABS(A1)", ["ABS"]],
    // 多函数嵌套 + 混合运算。
    ['=IF(SUM(A1:A3)>100,ROUND(AVERAGE(B1:B3),1),"低")', ["AVERAGE", "IF", "ROUND", "SUM"]],
    ["=SUM(A1,B1,C1)", ["SUM"]],
    ["=IF(A1>0,1)", ["IF"]], // IF 允许 2 个参数。
    ["=SUMIF(A1:A5,\">0\")", ["SUMIF"]], // SUMIF 允许 2 个参数。
  ];
  it.each(cases)("%s 通过并报告用到的函数", (formula, expected) => {
    expect(expectAccept(formula)).toEqual(expected);
  });

  it("运算符与比较全覆盖", () => {
    expectAccept("=A1+B1-C1*D1/E1^F1");
    expectAccept("=A1=B1");
    expectAccept("=A1<>B1");
    expectAccept("=A1>B1");
    expectAccept("=A1>=B1");
    expectAccept("=A1<B1");
    expectAccept("=A1<=B1");
    expectAccept("=-A1");
    expectAccept("=--A1");
    expectAccept("=+A1");
    expectAccept("=(A1+B1)*C1");
  });

  it("引用形态：绝对/混合/小写/范围", () => {
    expectAccept("=$A$1+$B2+A$3");
    expectAccept("=sum(a1:b2)"); // 函数名与引用大小写不敏感。
    expectAccept("=A1");
    expectAccept("=42");
    expectAccept("=1.5e-3+.5+5.");
    expectAccept('="通过"');
  });

  it("空白与字符串转义按 Excel 语法接受", () => {
    expectAccept("=SUM( A1 )");
    expectAccept("= A1");
    expectAccept("=SUM(A1 , B1)");
    expectAccept('="a""b"'); // "" 转义；引擎求值时返回 #ERROR!（已知差异，见适配层）。
  });

  it("自定义策略被遵守", () => {
    const result = validateFormula("=LEN(A1)", {
      allowedFunctions: [...DEFAULT_FORMULA_POLICY.allowedFunctions, "LEN"],
      volatileFunctions: DEFAULT_FORMULA_POLICY.volatileFunctions,
      argumentSeparator: DEFAULT_FORMULA_POLICY.argumentSeparator,
    });
    expect(result.ok).toBe(true);
    expect(result.functionsUsed).toEqual(["LEN"]);
  });
});

describe("validateFormula：未知函数拒绝", () => {
  it.each([
    "=VLOOKUP(A1,B1:C2,2)",
    "=XLOOKUP(A1,B1:B2,C1:C2)",
    "=LEN(A1)",
    "=NOT(A1)",
    "=CONCAT(A1,B1)",
    "=SEQUENCE(3)",
    "=TRUE()",
    "=FALSE()",
    "=LOG10(A1)",
  ])("%s 报 UNKNOWN_FUNCTION", (formula) => {
    expectReject(formula, "UNKNOWN_FUNCTION");
  });
});

describe("validateFormula：易变函数拒绝", () => {
  it.each([
    "=NOW()",
    "=TODAY()",
    "=RAND()",
    "=RANDBETWEEN(1,10)",
    "=OFFSET(A1,1,0)",
    "=INDIRECT(A1)",
    "=INFO(\"osversion\")",
    "=CELL(\"address\",A1)",
  ])("%s 报 VOLATILE_FUNCTION", (formula) => {
    expectReject(formula, "VOLATILE_FUNCTION");
  });

  it("易变函数嵌套在支持函数内同样拒绝", () => {
    expectReject("=SUM(A1,NOW())", "VOLATILE_FUNCTION");
  });
});

describe("validateFormula：外部引用与结构化引用拒绝", () => {
  it.each([
    "=Sheet1!A1",
    "=Sheet1!A1+B1",
    "=[Book.xlsx]Sheet1!A1",
    "='Sheet 1'!A1",
    "=Table1[Col]",
  ])("%s 报 EXTERNAL_REFERENCE", (formula) => {
    expectReject(formula, "EXTERNAL_REFERENCE");
  });

  it("公式内中文字符（非字符串内）报 UNSUPPORTED_SYNTAX", () => {
    expectReject("=Table1[数量]", "UNSUPPORTED_SYNTAX");
  });
});

describe("validateFormula：不支持的运算符与语法拒绝", () => {
  it("百分号与连接符报 UNSUPPORTED_OPERATOR", () => {
    expectReject("=A1%", "UNSUPPORTED_OPERATOR");
    expectReject("=A1&B1", "UNSUPPORTED_OPERATOR");
  });

  it("动态数组与数组常量报 UNSUPPORTED_SYNTAX", () => {
    expectReject("=A1#", "UNSUPPORTED_SYNTAX");
    expectReject("={1,2}", "UNSUPPORTED_SYNTAX");
  });

  it("分号分隔参数报 UNSUPPORTED_SYNTAX", () => {
    expectReject("=SUM(A1;B1)", "UNSUPPORTED_SYNTAX");
  });

  it("括号不平衡与空表达式报 UNSUPPORTED_SYNTAX", () => {
    expectReject("=SUM(", "UNSUPPORTED_SYNTAX");
    expectReject("=SUM(A1:B2", "UNSUPPORTED_SYNTAX");
    expectReject("=", "UNSUPPORTED_SYNTAX");
    expectReject("=1+", "UNSUPPORTED_SYNTAX");
    expectReject("=A1)", "UNSUPPORTED_SYNTAX");
  });

  it("链式比较报 UNSUPPORTED_SYNTAX", () => {
    expectReject("=A1>B1>C1", "UNSUPPORTED_SYNTAX");
  });

  it("逗号出现在函数外报 UNSUPPORTED_SYNTAX", () => {
    expectReject("=1,5", "UNSUPPORTED_SYNTAX");
  });

  it("裸名（TRUE/FALSE/命名表达式）报 UNKNOWN_NAME", () => {
    expectReject("=TRUE", "UNKNOWN_NAME");
    expectReject("=FALSE", "UNKNOWN_NAME");
    expectReject("=FOO", "UNKNOWN_NAME");
    expectReject("=A1B2", "UNKNOWN_NAME");
  });

  it("行号为 0 的引用报 INVALID_CELL_REFERENCE", () => {
    expectReject("=A0", "INVALID_CELL_REFERENCE");
  });

  it("空公式与缺少 = 报对应码", () => {
    expectReject("", "EMPTY_FORMULA");
    expectReject("SUM(A1)", "MISSING_EQUALS");
    expectReject(" =SUM(A1)", "MISSING_EQUALS"); // 前导空白：引擎会当作字符串。
  });
});

describe("validateFormula：参数分隔符（NEW-P2-2 语法风格选择）", () => {
  const semi = policyForArgumentSeparator(";");

  it("分号风格：分号分隔参数通过，逗号分隔被拒", () => {
    const ok = validateFormula('=IF(B2>=60;"通过";"补考")', semi);
    expect(ok.ok).toBe(true);
    expect(ok.functionsUsed).toEqual(["IF"]);
    const sum = validateFormula("=SUM(A1:A2;B1)", semi);
    expect(sum.ok).toBe(true);
    const comma = validateFormula('=IF(B2>=60,"通过","补考")', semi);
    expect(comma.ok).toBe(false);
    expect(comma.issues[0]?.code).toBe("UNSUPPORTED_SYNTAX");
    expect(comma.issues[0]?.message).toContain("分号");
  });

  it("分号风格：分号后缺少参数仍报 UNSUPPORTED_SYNTAX", () => {
    const result = validateFormula("=SUM(A1;;B1)", semi);
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.code).toBe("UNSUPPORTED_SYNTAX");
  });

  it("默认仍为 Excel 风格：逗号通过，分号被拒", () => {
    expect(validateFormula('=IF(B2>=60,"通过","补考")').ok).toBe(true);
    const result = validateFormula("=SUM(A1:A2;B1)");
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.message).toContain("逗号");
  });

  it("分号风格：引用平移保留分号分隔符", () => {
    const moved = relocateFormula('=IF(B2>=60;"通过";"补考")', { col: 3, row: 2 }, { col: 3, row: 3 });
    expect(moved).toBe('=IF(B3>=60;"通过";"补考")');
  });
});

describe("validateFormula：参数个数核对", () => {
  it.each([
    ["=SUM()", "WRONG_ARGUMENT_COUNT"],
    ["=IF(A1>0)", "WRONG_ARGUMENT_COUNT"],
    ["=IF(A1>0,1,2,3)", "WRONG_ARGUMENT_COUNT"],
    ["=COUNTIF(A1:A5)", "WRONG_ARGUMENT_COUNT"],
    ["=ABS(A1,B1)", "WRONG_ARGUMENT_COUNT"],
    ["=ROUND(A1)", "WRONG_ARGUMENT_COUNT"],
    ["=ROUND(A1,2,3)", "WRONG_ARGUMENT_COUNT"],
  ] as Array<[string, FormulaIssueCode]>)("%s 报 %s", (formula, code) => {
    expectReject(formula, code);
  });
});

describe("validateFormula：问题带精确位置", () => {
  it("未知函数的位置区间指向函数名", () => {
    const result = validateFormula("=SUM(A1)+VLOOKUP(B1,C1,2)");
    expect(result.ok).toBe(false);
    const issue = result.issues[0];
    expect(issue?.code).toBe("UNKNOWN_FUNCTION");
    // VLOOKUP 从下标 9 开始。
    expect(issue?.span).toEqual([9, 16]);
    expect(issue?.message).toContain("VLOOKUP");
  });

  it("易变函数的位置区间指向函数名", () => {
    const result = validateFormula("=A1+NOW()");
    expect(result.issues[0]?.code).toBe("VOLATILE_FUNCTION");
    expect(result.issues[0]?.span).toEqual([4, 7]);
  });
});

describe("relocateFormula：引用平移", () => {
  const c2 = parseCellAddress("C2") as { row: number; col: number };
  const c5 = parseCellAddress("C5") as { row: number; col: number };
  const c1 = parseCellAddress("C1") as { row: number; col: number };
  const b2 = parseCellAddress("B2") as { row: number; col: number };

  it("位移为零时原样返回", () => {
    expect(relocateFormula("=IF(B2>=60,\"x\",\"y\")", c2, c2)).toBe("=IF(B2>=60,\"x\",\"y\")");
  });

  it("向下填充 3 行：相对引用移动，绝对引用不动", () => {
    expect(relocateFormula("=IF(B2>=60,\"x\",\"y\")", c2, c5)).toBe("=IF(B5>=60,\"x\",\"y\")");
    expect(relocateFormula("=$B$2+B2", c2, c5)).toBe("=$B$2+B5");
    expect(relocateFormula("=B$2+$B2", c2, c5)).toBe("=B$2+$B5");
    expect(relocateFormula("=SUM(A1:B2)", c2, c5)).toBe("=SUM(A4:B5)");
    expect(relocateFormula("=SUM($A$1:B2)", c2, c5)).toBe("=SUM($A$1:B5)");
  });

  it("字符串字面量内的引用不移动", () => {
    expect(relocateFormula('=IF(A1="B2",1,0)', c2, c5)).toBe('=IF(A4="B2",1,0)');
  });

  it("移出上边界的引用替换为 #REF!", () => {
    // C2 → C1：B2 → B1（合法），B1 → B0（出界）。
    expect(relocateFormula("=B2+B1", c2, c1)).toBe("=B1+#REF!");
    // 范围任一端出界，整个范围替换为 #REF!。
    expect(relocateFormula("=SUM(A1:B2)", c2, c1)).toBe("=SUM(#REF!)");
  });

  it("列向左移出边界同样替换为 #REF!", () => {
    expect(relocateFormula("=A1+B1", b2, parseCellAddress("A2") as { row: number; col: number })).toBe(
      "=#REF!+A1",
    );
  });

  it("非法公式原样返回（调用方应先校验）", () => {
    expect(relocateFormula("=SUM(", c2, c5)).toBe("=SUM(");
    expect(relocateFormula("SUM(A1)", c2, c5)).toBe("SUM(A1)");
  });
});
