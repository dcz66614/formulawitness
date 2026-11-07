/**
 * P014 公式试车台 FormulaWitness — 清空试车（T010）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §3 步骤 9（清空内存状态）、
 * §4 FR12（清空后不再引用旧输入）、§6.2“清空完成”文案、
 * §9（应用清空不等于系统剪贴板、下载文件或外部记录已删除）。
 *
 * 职责边界：
 * - 本文件只给出“清空后”的编辑状态（公式、样本表、案例草稿）：
 *   公式为空、表格为 1×1 空白、案例列表为空。每次调用返回全新
 *   对象，调用方改动返回值不影响下一次调用。
 * - 报告、变异体列表、基线进度、运行状态等运行侧状态由 App.tsx
 *   的清空动作一并置空（见 App.tsx clearTrial），本文件不管。
 * - 清空只清应用内存状态，不声称删除系统剪贴板或用户自行导出的
 *   文件（§6.2 文案原文即此意）。
 */
import type { Grid } from "../core/types.js";
import type { CaseDraft } from "./runInput.js";

/** 清空后的编辑状态。 */
export interface ClearedTrialState {
  /** 公式输入框：空。 */
  formula: string;
  /** 样本表：1 行 × 1 列空白（GridEditor 的最小尺寸）。 */
  grid: Grid;
  /** 案例草稿：空列表。 */
  drafts: CaseDraft[];
}

/** 返回清空后的编辑状态（每次调用全新对象）。 */
export function buildClearedState(): ClearedTrialState {
  return {
    formula: "",
    grid: [[null]],
    drafts: [],
  };
}
