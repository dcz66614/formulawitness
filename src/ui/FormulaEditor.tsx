/**
 * P014 公式试车台 — 公式编辑区（T009）
 *
 * 项目书 §6.1：大输入框、语法状态、函数支持范围、解析错误位置。
 * 公式校验用 T003 的 validateFormula，输入即时校验，不执行公式。
 */
import { useMemo } from "react";
import {
  SUPPORTED_FUNCTIONS,
  policyForArgumentSeparator,
  validateFormula,
  type ArgumentSeparator,
} from "../core/formula-policy.js";
import { STATUS_TEXTS } from "./statusTexts.js";

/** 语法风格（项目书 line 59）：Excel 风格 / Google Sheets 风格。 */
export type SyntaxStyle = "excel" | "sheets";

/** 语法风格对应的函数参数分隔符。 */
export function syntaxStyleToSeparator(style: SyntaxStyle): ArgumentSeparator {
  return style === "sheets" ? ";" : ",";
}

interface FormulaEditorProps {
  formula: string;
  onFormulaChange: (formula: string) => void;
  disabled: boolean;
  /** 语法风格；省略时为 Excel 风格（逗号分隔，全部既有行为不变）。 */
  syntaxStyle?: SyntaxStyle;
  onSyntaxStyleChange?: (style: SyntaxStyle) => void;
}

export function FormulaEditor({
  formula,
  onFormulaChange,
  disabled,
  syntaxStyle = "excel",
  onSyntaxStyleChange,
}: FormulaEditorProps): React.JSX.Element {
  const validation = useMemo(
    () =>
      validateFormula(
        formula,
        policyForArgumentSeparator(syntaxStyleToSeparator(syntaxStyle)),
      ),
    [formula, syntaxStyle],
  );
  const firstIssue = validation.issues[0];
  return (
    <section aria-labelledby="formula-heading">
      <h2 id="formula-heading">公式</h2>
      <p>
        粘贴 AI 给出的单个公式（例如{" "}
        <code>=IF(B2&gt;=60,&quot;通过&quot;,&quot;补考&quot;)</code>）。
        只处理单个公式、单张工作表。
      </p>
      <div>
        <label htmlFor="syntax-style">语法风格</label>{" "}
        <select
          id="syntax-style"
          value={syntaxStyle}
          onChange={(event) =>
            onSyntaxStyleChange?.(event.target.value as SyntaxStyle)
          }
          disabled={disabled}
          aria-describedby="syntax-style-hint"
        >
          <option value="excel">Excel 风格（逗号分隔参数）</option>
          <option value="sheets">Google Sheets 风格（分号分隔参数）</option>
        </select>
        <span id="syntax-style-hint">
          默认 Excel 风格；Sheets 风格用分号分隔函数参数，数字仍用小数点。
        </span>
      </div>
      <label htmlFor="formula-input">公式</label>
      <textarea
        id="formula-input"
        value={formula}
        onChange={(event) => onFormulaChange(event.target.value)}
        disabled={disabled}
        rows={3}
        spellCheck={false}
        aria-describedby="formula-status"
      />
      <p id="formula-status" role="status">
        {validation.ok ? (
          <>
            公式可用。
            {validation.functionsUsed.length > 0
              ? `用到支持的函数：${validation.functionsUsed.join("、")}。`
              : "未用到函数。"}
          </>
        ) : (
          <>
            {STATUS_TEXTS.FORMULA_UNSUPPORTED}
            {firstIssue !== undefined && (
              <>
                {" "}
                {firstIssue.message}（位置 {firstIssue.span[0]}–
                {firstIssue.span[1]}，代码 {firstIssue.code}）
              </>
            )}
          </>
        )}
      </p>
      <h3>首版支持的函数（共 13 个）</h3>
      <p>{SUPPORTED_FUNCTIONS.join("、")}</p>
      <p>
        支持的运算：+、-、*、/、^；比较：=、&lt;&gt;、&gt;、&gt;=、&lt;、&lt;=。
        易变函数（NOW、TODAY、RAND 等）、跨表引用、外部引用、结构化表引用一律拒绝。
      </p>
    </section>
  );
}
