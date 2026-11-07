/**
 * P014 公式试车台 FormulaWitness — UI 编辑状态 → Worker 输入（T009）
 *
 * 职责：把 UI 里的可编辑案例草稿转换为冻结的 TestCase，并组装一次
 * Worker 任务的完整输入（公式校验 + 输入校验 + 变异体生成）。
 * 纯函数，不依赖 DOM，可在 Node（Vitest）中直接测试。
 *
 * 约束（项目书 §4 FR03、§5.2）：
 * - 每个测试案例必须有期望值；期望值缺失或非法时不生成任务，
 *   返回中文问题列表（界面显示 EXPECTED_MISSING 文案）。
 * - 公式未通过策略校验时同样不生成任务。
 */
import {
  policyForArgumentSeparator,
  validateFormula,
  type ArgumentSeparator,
} from "../core/formula-policy.js";
import { generateMutants } from "../core/mutators.js";
import type { Grid, TestCase, Value } from "../core/types.js";
import {
  gridBoundsOf,
  validateRunInput,
} from "../core/validate.js";
import type { WorkerRunPayload } from "../worker/protocol.js";
import { formatValue, parseCellValue } from "./format.js";

/** 期望值的输入类型（UI 层）：与冻结 Value 的五类一一对应。 */
export type ExpectedKind = "number" | "string" | "boolean" | "blank" | "error";

/** 案例编辑草稿（UI 层状态，可序列化、可直接受控于输入框）。 */
export interface CaseDraft {
  id: string;
  formulaCell: string;
  /** 期望值类型；"blank" 表示空白 null。 */
  expectedKind: ExpectedKind;
  /** 期望值原始文本（number/boolean/error/string 共用；blank 时忽略）。 */
  expectedText: string;
  /**
   * 终审 R1 P1-3：kind 为 string 时，勾选表示期望值就是空字符串 ""
   *（与“未填写”区分——空字符串在输入框中无法与未填写区分，因此用
   * 显式勾选表达；与空白 null（kind "blank"）仍是两回事）。
   */
  expectedEmptyString: boolean;
  /** 标签，逗号分隔的原始文本。 */
  tagsText: string;
  note: string;
  /** 输入覆盖：地址与值的原始文本对。 */
  patches: Array<{ address: string; value: string }>;
}

/** 新案例草稿的默认值（公式默认放 C2，期望值未填）。 */
export function newCaseDraft(id: string): CaseDraft {
  return {
    id,
    formulaCell: "C2",
    expectedKind: "string",
    expectedText: "",
    expectedEmptyString: false,
    tagsText: "",
    note: "",
    patches: [],
  };
}

/**
 * 期望值是否未填写（App 与 CaseEditor 共用同一口径，P1-3）。
 * - blank：已选“空白”，不算未填。
 * - string：文本为空且未勾选“空字符串”时未填；纯空格 " " 是已填写的
 *   期望值（与空白 null 区分）；勾选“空字符串”时已填写 ""。
 * - number/boolean/error：去空白后为空即未填（其余非法值由
 *   draftToTestCase 报具体问题）。
 */
export function isExpectedMissing(draft: CaseDraft): boolean {
  if (draft.expectedKind === "blank") {
    return false;
  }
  if (draft.expectedKind === "string") {
    return draft.expectedText === "" && !draft.expectedEmptyString;
  }
  return draft.expectedText.trim() === "";
}

export interface DraftConversion {
  ok: boolean;
  /** ok 时为转换后的 TestCase；否则为 null。 */
  testCase: TestCase | null;
  /** 转换失败时的中文问题（至少一条）。 */
  issues: string[];
}

/**
 * 把一条案例草稿转换为冻结的 TestCase。
 * 期望值缺失（number/boolean/error/string 类型下文本为空，或
 * number/boolean/error 文本无法解析）时返回 ok: false，
 * 调用方按 FR03 显示“先填写期望结果”文案。
 */
export function draftToTestCase(draft: CaseDraft): DraftConversion {
  const issues: string[] = [];
  if (draft.id.trim() === "") {
    issues.push("测试案例 id 不能为空");
  }
  let expected: Value | undefined;
  switch (draft.expectedKind) {
    case "blank":
      expected = null;
      break;
    case "number": {
      const text = draft.expectedText.trim();
      if (text === "") {
        issues.push(`案例 ${draft.id}：期望值未填写`);
      } else {
        const parsed = Number(text);
        if (!Number.isFinite(parsed)) {
          issues.push(`案例 ${draft.id}：期望值 ${JSON.stringify(text)} 不是有效数字`);
        } else {
          expected = parsed;
        }
      }
      break;
    }
    case "boolean": {
      const upper = draft.expectedText.trim().toUpperCase();
      if (upper === "TRUE") {
        expected = true;
      } else if (upper === "FALSE") {
        expected = false;
      } else {
        issues.push(`案例 ${draft.id}：期望值（布尔）请填 TRUE 或 FALSE`);
      }
      break;
    }
    case "error": {
      const parsed = parseCellValue(draft.expectedText);
      if (typeof parsed === "object" && parsed !== null && "error" in parsed) {
        expected = parsed;
      } else {
        issues.push(
          `案例 ${draft.id}：期望值（错误码）请填 #DIV/0!、#VALUE! 等冻结错误码`,
        );
      }
      break;
    }
    case "string": {
      if (draft.expectedEmptyString) {
        // 显式勾选“期望值为空字符串”：期望就是 ""，不是未填写。
        expected = "";
      } else if (draft.expectedText === "") {
        issues.push(`案例 ${draft.id}：期望值未填写`);
      } else {
        // 原样保留（含纯空格 " " 与前后空格）；不 trim（P1-3）。
        expected = draft.expectedText;
      }
      break;
    }
  }
  if (issues.length > 0 || expected === undefined) {
    return { ok: false, testCase: null, issues };
  }
  const inputPatch: Record<string, Value> = {};
  for (const patch of draft.patches) {
    const address = patch.address.trim();
    if (address === "") {
      continue;
    }
    inputPatch[address] = parseCellValue(patch.value);
  }
  return {
    ok: true,
    testCase: {
      id: draft.id.trim(),
      inputPatch,
      formulaCell: draft.formulaCell.trim(),
      expected,
      tags: draft.tagsText
        .split(",")
        .map((tag) => tag.trim())
        .filter((tag) => tag !== ""),
      note: draft.note,
    },
    issues: [],
  };
}

export type BuildRunPayloadResult =
  | { ok: true; payload: WorkerRunPayload }
  | { ok: false; issues: string[] };

/**
 * 组装一次 Worker 任务的输入。
 * 顺序：① 案例草稿转换（期望值必填）；② 公式策略校验；
 * ③ 表格 + 案例联合校验；④ 生成变异体（传入去重后的
 * formulaCell 列表以启用 M06，见 T005 交接 §7）。
 * 任一步失败即返回 issues，不生成任务、不调用 Worker。
 */
export function buildRunPayload(
  formula: string,
  grid: Grid,
  drafts: CaseDraft[],
  argumentSeparator: ArgumentSeparator = ",",
): BuildRunPayloadResult {
  const cases: TestCase[] = [];
  const issues: string[] = [];
  for (const draft of drafts) {
    const converted = draftToTestCase(draft);
    if (!converted.ok || converted.testCase === null) {
      issues.push(...converted.issues);
    } else {
      cases.push(converted.testCase);
    }
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  const formulaResult = validateFormula(
    formula,
    policyForArgumentSeparator(argumentSeparator),
  );
  if (!formulaResult.ok) {
    const first = formulaResult.issues[0];
    return {
      ok: false,
      issues: [
        first !== undefined
          ? `公式未通过策略校验：${first.message}`
          : "公式未通过策略校验",
      ],
    };
  }
  const runIssues = validateRunInput(grid, cases);
  if (runIssues.length > 0) {
    return {
      ok: false,
      issues: runIssues.map((issue) => `${issue.path}：${issue.message}`),
    };
  }
  const bounds = gridBoundsOf(grid);
  const formulaCells = [...new Set(cases.map((testCase) => testCase.formulaCell))];
  const mutants = generateMutants(formula, bounds, { formulaCells, argumentSeparator });
  return { ok: true, payload: { formula, grid, cases, mutants, argumentSeparator } };
}

/** 展示用：把 TestCase 的期望值渲染回编辑框的 kind + 文本。 */
export function expectedToDraftFields(expected: Value): {
  kind: ExpectedKind;
  text: string;
  /** 期望值为空字符串 "" 时为 true（与“未填写”区分，见 P1-3）。 */
  emptyString: boolean;
} {
  if (expected === null) {
    return { kind: "blank", text: "", emptyString: false };
  }
  if (typeof expected === "number") {
    return { kind: "number", text: String(expected), emptyString: false };
  }
  if (typeof expected === "boolean") {
    return { kind: "boolean", text: expected ? "TRUE" : "FALSE", emptyString: false };
  }
  if (typeof expected === "string") {
    return { kind: "string", text: expected, emptyString: expected === "" };
  }
  return { kind: "error", text: expected.error, emptyString: false };
}

/** 展示用：把 TestCase 的 inputPatch 渲染回编辑框的地址/值对。 */
export function inputPatchToDraftFields(
  inputPatch: Record<string, Value>,
): Array<{ address: string; value: string }> {
  return Object.entries(inputPatch).map(([address, value]) => ({
    address,
    value: formatValue(value),
  }));
}
