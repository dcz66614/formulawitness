/**
 * P014-T010 测试：清空试车（clearTrial.ts）。
 *
 * 验收依据：PROJECT_BOOK.md §3 步骤 9（清空内存状态）、§4 FR12
 * （清空后不再引用旧输入）。清空后的编辑状态：公式为空、表格为
 * 1×1 空白、案例列表为空；每次调用返回全新对象。
 */
import { describe, expect, it } from "vitest";
import { buildClearedState } from "../../src/ui/clearTrial.js";

describe("buildClearedState", () => {
  it("公式为空、表格 1×1 空白、案例列表为空", () => {
    const cleared = buildClearedState();
    expect(cleared.formula).toBe("");
    expect(cleared.grid).toEqual([[null]]);
    expect(cleared.drafts).toEqual([]);
  });

  it("每次调用返回全新对象，改动返回值不影响下一次调用", () => {
    const first = buildClearedState();
    first.grid[0]![0] = 99;
    first.drafts.push({
      id: "c1",
      formulaCell: "C2",
      expectedKind: "string",
      expectedText: "通过",
      expectedEmptyString: false,
      tagsText: "",
      note: "",
      patches: [],
    });
    const second = buildClearedState();
    expect(second.grid).toEqual([[null]]);
    expect(second.drafts).toEqual([]);
  });
});
