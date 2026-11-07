/**
 * P014 公式试车台 FormulaWitness — 内置示例（T009）
 *
 * 项目书 §5.5 的 IF 阈值示例，改写为“样本表直接填数 + 多 formulaCell
 * 填充”的形式：B 列放 5 个分数，5 个案例分别把公式放在 C2–C6，
 * 期望值手工写定（与 golden FW-A01–A05 的手工期望一致）。
 * 应用首次打开即预填本示例，用户可直接运行，也可以全部改掉。
 */
import type { Grid, TestCase } from "../core/types.js";
import type { CaseDraft } from "./runInput.js";

export const PRESET_FORMULA = '=IF(B2>=60,"通过","补考")';

/** 6 行 × 3 列：B2=60、B3=59、B4=61、B5=0、B6=100。 */
export const PRESET_GRID: Grid = [
  [null, null, null],
  [null, 60, null],
  [null, 59, null],
  [null, 61, null],
  [null, 0, null],
  [null, 100, null],
];

export const PRESET_CASES: TestCase[] = [
  { id: "c1", inputPatch: {}, formulaCell: "C2", expected: "通过", tags: ["阈值", "边界"], note: "B2=60，等于阈值" },
  { id: "c2", inputPatch: {}, formulaCell: "C3", expected: "补考", tags: ["阈值"], note: "B3=59，低于阈值" },
  { id: "c3", inputPatch: {}, formulaCell: "C4", expected: "通过", tags: ["阈值"], note: "B4=61，高于阈值" },
  { id: "c4", inputPatch: {}, formulaCell: "C5", expected: "补考", tags: ["阈值", "零值"], note: "B5=0" },
  { id: "c5", inputPatch: {}, formulaCell: "C6", expected: "通过", tags: ["阈值"], note: "B6=100" },
];

/** 把预置 TestCase 转为编辑草稿（供 CaseEditor 直接受控编辑）。 */
export function presetToDrafts(): CaseDraft[] {
  return PRESET_CASES.map((testCase) => ({
    id: testCase.id,
    formulaCell: testCase.formulaCell,
    expectedKind:
      typeof testCase.expected === "string"
        ? ("string" as const)
        : ("blank" as const),
    expectedText:
      typeof testCase.expected === "string" ? testCase.expected : "",
    expectedEmptyString: false,
    tagsText: testCase.tags.join(", "),
    note: testCase.note,
    patches: Object.entries(testCase.inputPatch).map(([address, value]) => ({
      address,
      value:
        value === null
          ? ""
          : typeof value === "object"
            ? value.error
            : String(value),
    })),
  }));
}
