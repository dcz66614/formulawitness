/**
 * P014-T009 测试：UI 层纯逻辑助手（format / statusTexts / runInput）。
 *
 * Node 环境（Vitest）直接测试，不依赖 DOM；组件本身的行为
 * 由 tests/e2e/ui.spec.ts 在真实浏览器中覆盖。
 */
import { describe, expect, it } from "vitest";
import { formatValue, gridToTsv, parseCellValue, parseTsv } from "../../src/ui/format.js";
import { PRESET_FORMULA, PRESET_GRID, presetToDrafts } from "../../src/ui/presets.js";
import {
  buildRunPayload,
  draftToTestCase,
  isExpectedMissing,
  newCaseDraft,
} from "../../src/ui/runInput.js";
import { BOUNDARY_BANNER, STATUS_TEXTS } from "../../src/ui/statusTexts.js";

describe("formatValue / parseCellValue", () => {
  it("五类值与文本双向转换", () => {
    expect(formatValue(null)).toBe("");
    expect(formatValue(60)).toBe("60");
    expect(formatValue(0.5)).toBe("0.5");
    expect(formatValue(true)).toBe("TRUE");
    expect(formatValue(false)).toBe("FALSE");
    expect(formatValue("通过")).toBe("通过");
    expect(formatValue({ error: "#DIV/0!" })).toBe("#DIV/0!");
  });

  it("解析：空白、数字、布尔、错误码、字符串", () => {
    expect(parseCellValue("")).toBeNull();
    expect(parseCellValue("60")).toBe(60);
    expect(parseCellValue(" 60.5 ")).toBe(60.5);
    expect(parseCellValue("-3")).toBe(-3);
    expect(parseCellValue("TRUE")).toBe(true);
    expect(parseCellValue("false")).toBe(false);
    expect(parseCellValue("#DIV/0!")).toEqual({ error: "#DIV/0!" });
    expect(parseCellValue("#value!")).toEqual({ error: "#VALUE!" });
    expect(parseCellValue("通过")).toBe("通过");
    // 非有限数字文本落回字符串（validateValue 拒绝 NaN 输入）。
    expect(parseCellValue("NaN")).toBe("NaN");
    expect(parseCellValue("Infinity")).toBe("Infinity");
  });

  it("P1-3：字符串输入保真——空格不被静默修剪或丢弃", () => {
    // 只有真正空的输入才是空白；纯空格是非空字符串。
    expect(parseCellValue(" ")).toBe(" ");
    expect(parseCellValue("   ")).toBe("   ");
    // 前后空格原样保留。
    expect(parseCellValue(" A ")).toBe(" A ");
    expect(parseCellValue("  通过  ")).toBe("  通过  ");
    // 数字/布尔/错误码仍按去空白后判定（Excel 式宽容）。
    expect(parseCellValue(" 60 ")).toBe(60);
    expect(parseCellValue(" TRUE ")).toBe(true);
    expect(parseCellValue(" #DIV/0! ")).toEqual({ error: "#DIV/0!" });
  });

  it("P2-7：0x/0b 文本不再被 Number() 误判为数字", () => {
    expect(parseCellValue("0x10")).toBe("0x10");
    expect(parseCellValue("0b101")).toBe("0b101");
    expect(parseCellValue("0o17")).toBe("0o17");
    // 科学计数法仍为数字。
    expect(parseCellValue("1e3")).toBe(1000);
    expect(parseCellValue("1.5e-2")).toBe(0.015);
  });

  it("format 与 parse 往返", () => {
    const values = [null, 60, 0, -1.5, true, false, "通过", { error: "#N/A" }] as const;
    for (const value of values) {
      expect(parseCellValue(formatValue(value))).toEqual(value);
    }
  });

  it("P1-3：含空格的字符串往返不失真", () => {
    for (const value of [" ", "   ", " A ", "  通过  "] as const) {
      expect(parseCellValue(formatValue(value))).toBe(value);
    }
    // 空字符串 "" 在输入框中无法与空白 null 区分（与 Excel 单元格一致）：
    // formatValue("") 为 ""，再解析回 null；"" 只能经公式产生，不能经输入框输入。
    expect(formatValue("")).toBe("");
    expect(parseCellValue("")).toBeNull();
  });
});

describe("parseTsv / gridToTsv", () => {
  it("制表符分列、换行分行、空单元格为空白", () => {
    const grid = parseTsv("A\t60\nB\t59\n\t5");
    expect(grid).toEqual([
      ["A", 60],
      ["B", 59],
      [null, 5],
    ]);
  });

  it("兼容 CRLF，末尾空行忽略，行长不一按最长行补 null", () => {
    const grid = parseTsv("1\t2\r\n3\r\n\r\n");
    expect(grid).toEqual([
      [1, 2],
      [3, null],
    ]);
  });

  it("全空输入返回 1×1 空白表", () => {
    expect(parseTsv("")).toEqual([[null]]);
    expect(parseTsv("\n\n")).toEqual([[null]]);
  });

  it("gridToTsv 与 parseTsv 往返", () => {
    const grid = [
      [null, 60, "通过"],
      [null, 59, "补考"],
    ] as const;
    expect(parseTsv(gridToTsv(grid as never))).toEqual(grid);
  });

  it("P1-3：TSV 中含空格的单元格原样保留", () => {
    expect(parseTsv(" \t60")).toEqual([[" ", 60]]);
    expect(parseTsv("A\t \nB\t60")).toEqual([
      ["A", " "],
      ["B", 60],
    ]);
    const grid = [[null, " ", " A "]] as const;
    expect(parseTsv(gridToTsv(grid as never))).toEqual(grid);
  });
});

describe("statusTexts", () => {
  it("§6.2 八条文案一字不改", () => {
    expect(STATUS_TEXTS.FORMULA_UNSUPPORTED).toBe(
      "此公式超出首版支持范围；未执行、未判断。",
    );
    expect(STATUS_TEXTS.EXPECTED_MISSING).toBe(
      "先填写期望结果；工具不会替你猜业务答案。",
    );
    expect(STATUS_TEXTS.BASELINE_FAILED).toBe(
      "原公式与至少一个期望样例不一致；尚未计算测试集强度。",
    );
    expect(STATUS_TEXTS.BASELINE_PASSED).toBe(
      "原式通过当前样例；这不代表其他数据也正确。",
    );
    expect(STATUS_TEXTS.MUTANT_SURVIVED).toBe(
      "这类常见错误尚未被当前样例区分；考虑增加边界案例。",
    );
    expect(STATUS_TEXTS.MUTANT_KILLED).toBe("此样例区分了原式与该变异体。");
    expect(STATUS_TEXTS.MUTANT_INVALID).toBe(
      "该变异不适用于当前公式；不计入评分。",
    );
    expect(STATUS_TEXTS.CLEARED).toBe(
      "本次试车输入已从应用状态清空；已导出的文件不受影响。",
    );
  });

  it("顶部边界文案为 §6.1 原文", () => {
    expect(BOUNDARY_BANNER).toBe(
      "本工具只验证你填写的样例；不判断业务规则是否正确",
    );
  });
});

describe("draftToTestCase", () => {
  it("字符串期望正常转换，标签按逗号拆分", () => {
    const draft = newCaseDraft("c1");
    draft.expectedKind = "string";
    draft.expectedText = "通过";
    draft.tagsText = "阈值, 边界";
    draft.note = "备注";
    draft.patches = [{ address: "B2", value: "59" }];
    const converted = draftToTestCase(draft);
    expect(converted.ok).toBe(true);
    expect(converted.testCase).toEqual({
      id: "c1",
      inputPatch: { B2: 59 },
      formulaCell: "C2",
      expected: "通过",
      tags: ["阈值", "边界"],
      note: "备注",
    });
  });

  it("数字/布尔/空白/错误码四种期望类型", () => {
    const num = { ...newCaseDraft("n"), expectedKind: "number" as const, expectedText: "60" };
    expect(draftToTestCase(num).testCase?.expected).toBe(60);
    const bool = { ...newCaseDraft("b"), expectedKind: "boolean" as const, expectedText: "TRUE" };
    expect(draftToTestCase(bool).testCase?.expected).toBe(true);
    const blank = { ...newCaseDraft("k"), expectedKind: "blank" as const };
    expect(draftToTestCase(blank).testCase?.expected).toBeNull();
    const err = { ...newCaseDraft("e"), expectedKind: "error" as const, expectedText: "#DIV/0!" };
    expect(draftToTestCase(err).testCase?.expected).toEqual({ error: "#DIV/0!" });
  });

  it("期望值未填时转换失败（FR03）", () => {
    const draft = newCaseDraft("c1");
    draft.expectedKind = "string";
    draft.expectedText = "";
    const converted = draftToTestCase(draft);
    expect(converted.ok).toBe(false);
    expect(converted.testCase).toBeNull();
    expect(converted.issues.length).toBeGreaterThan(0);
    const badNum = { ...newCaseDraft("c2"), expectedKind: "number" as const, expectedText: "abc" };
    expect(draftToTestCase(badNum).ok).toBe(false);
    const badBool = { ...newCaseDraft("c3"), expectedKind: "boolean" as const, expectedText: "是" };
    expect(draftToTestCase(badBool).ok).toBe(false);
  });

  it("P1-3：字符串期望保真——纯空格是已填写的期望值，空字符串须显式勾选", () => {
    // 纯空格 " " 是合法的期望值，不再被当作“未填写”。
    const space = {
      ...newCaseDraft("c1"),
      expectedKind: "string" as const,
      expectedText: " ",
    };
    const convertedSpace = draftToTestCase(space);
    expect(convertedSpace.ok).toBe(true);
    expect(convertedSpace.testCase?.expected).toBe(" ");
    expect(isExpectedMissing(space)).toBe(false);

    // 空字符串 "" 只能通过显式勾选表达（与“未填写”区分，与空白 null 区分）。
    const emptyChecked = {
      ...newCaseDraft("c2"),
      expectedKind: "string" as const,
      expectedText: "",
      expectedEmptyString: true,
    };
    const convertedEmpty = draftToTestCase(emptyChecked);
    expect(convertedEmpty.ok).toBe(true);
    expect(convertedEmpty.testCase?.expected).toBe("");
    expect(isExpectedMissing(emptyChecked)).toBe(false);

    // 未勾选且文本为空：仍是未填写。
    const emptyUnchecked = {
      ...newCaseDraft("c3"),
      expectedKind: "string" as const,
      expectedText: "",
      expectedEmptyString: false,
    };
    expect(draftToTestCase(emptyUnchecked).ok).toBe(false);
    expect(isExpectedMissing(emptyUnchecked)).toBe(true);

    // 前后空格的期望值原样保留。
    const padded = {
      ...newCaseDraft("c4"),
      expectedKind: "string" as const,
      expectedText: " A ",
    };
    expect(draftToTestCase(padded).testCase?.expected).toBe(" A ");
  });

  it("P1-3：inputPatch 的值不被静默修剪", () => {
    const draft = newCaseDraft("c1");
    draft.expectedKind = "string";
    draft.expectedText = "空格";
    draft.patches = [
      { address: "B2", value: " " },
      { address: "B3", value: " A " },
    ];
    const converted = draftToTestCase(draft);
    expect(converted.ok).toBe(true);
    expect(converted.testCase?.inputPatch).toEqual({ B2: " ", B3: " A " });
  });

  it("P1-3：isExpectedMissing 与 App/CaseEditor 共用同一口径", () => {
    expect(
      isExpectedMissing({ ...newCaseDraft("a"), expectedKind: "blank" }),
    ).toBe(false);
    expect(
      isExpectedMissing({
        ...newCaseDraft("b"),
        expectedKind: "number",
        expectedText: "   ",
      }),
    ).toBe(true);
    expect(
      isExpectedMissing({
        ...newCaseDraft("c"),
        expectedKind: "number",
        expectedText: "60",
      }),
    ).toBe(false);
  });
});

describe("buildRunPayload", () => {
  it("预置示例组装成功，变异体非空且含 M01/M02/M07", () => {
    const built = buildRunPayload(PRESET_FORMULA, PRESET_GRID, presetToDrafts());
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    expect(built.payload.formula).toBe(PRESET_FORMULA);
    expect(built.payload.cases).toHaveLength(5);
    expect(built.payload.mutants.length).toBeGreaterThan(0);
    const operators = new Set(built.payload.mutants.map((m) => m.operator));
    expect(operators.has("M01")).toBe(true);
    expect(operators.has("M02")).toBe(true);
    expect(operators.has("M07")).toBe(true);
    // 覆盖 5 个不同 formulaCell 位置，M06 应生成。
    expect(operators.has("M06")).toBe(true);
  });

  it("公式不支持时不生成任务", () => {
    const built = buildRunPayload("=NOW()", PRESET_GRID, presetToDrafts());
    expect(built.ok).toBe(false);
    if (built.ok) {
      return;
    }
    expect(built.issues[0]).toContain("公式未通过策略校验");
  });

  it("NEW-P2-2：分号风格下分号公式可组装，逗号公式被拒", () => {
    const semi = buildRunPayload(
      '=IF(B2>=60;"通过";"补考")',
      PRESET_GRID,
      presetToDrafts(),
      ";",
    );
    expect(semi.ok).toBe(true);
    if (!semi.ok) {
      return;
    }
    expect(semi.payload.argumentSeparator).toBe(";");
    expect(semi.payload.mutants.length).toBeGreaterThan(0);
    // 分号风格下逗号分隔的公式不合法。
    const comma = buildRunPayload(
      '=IF(B2>=60,"通过","补考")',
      PRESET_GRID,
      presetToDrafts(),
      ";",
    );
    expect(comma.ok).toBe(false);
    // 默认仍为 Excel 风格：逗号公式可组装。
    const def = buildRunPayload(PRESET_FORMULA, PRESET_GRID, presetToDrafts());
    expect(def.ok).toBe(true);
  });

  it("期望值未填时不生成任务", () => {
    const drafts = presetToDrafts();
    const first = drafts[0];
    if (first !== undefined) {
      first.expectedText = "";
    }
    const built = buildRunPayload(PRESET_FORMULA, PRESET_GRID, drafts);
    expect(built.ok).toBe(false);
  });
});
