/**
 * P014 公式试车台 FormulaWitness — 项目书 §6.2 状态文案映射（T009）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §6.2。文案一字不改地取自项目书，
 * UI 只按机器状态查表取文案，不得自行改写或弱化。
 * “清空完成”文案同样收录于此（清空动作属 T010，本任务只提供文案映射）。
 */

export type UiStatusKey =
  | "FORMULA_UNSUPPORTED"
  | "EXPECTED_MISSING"
  | "BASELINE_FAILED"
  | "BASELINE_PASSED"
  | "MUTANT_SURVIVED"
  | "MUTANT_KILLED"
  | "MUTANT_INVALID"
  | "CLEARED";

/** 项目书 §6.2 原文，一字不改。 */
export const STATUS_TEXTS: Record<UiStatusKey, string> = {
  FORMULA_UNSUPPORTED: "此公式超出首版支持范围；未执行、未判断。",
  EXPECTED_MISSING: "先填写期望结果；工具不会替你猜业务答案。",
  BASELINE_FAILED: "原公式与至少一个期望样例不一致；尚未计算测试集强度。",
  BASELINE_PASSED: "原式通过当前样例；这不代表其他数据也正确。",
  MUTANT_SURVIVED: "这类常见错误尚未被当前样例区分；考虑增加边界案例。",
  MUTANT_KILLED: "此样例区分了原式与该变异体。",
  MUTANT_INVALID: "该变异不适用于当前公式；不计入评分。",
  CLEARED: "本次试车输入已从应用状态清空；已导出的文件不受影响。",
};

/** 顶部边界文案（项目书 §6.1）：页面顶部始终显示。 */
export const BOUNDARY_BANNER =
  "本工具只验证你填写的样例；不判断业务规则是否正确";

/** 四个阶段的名称与顺序（项目书 §6.1）。 */
export const STAGES = [
  { id: "formula", label: "公式" },
  { id: "grid", label: "样本" },
  { id: "cases", label: "期望" },
  { id: "witness", label: "见证" },
] as const;

export type StageId = (typeof STAGES)[number]["id"];
