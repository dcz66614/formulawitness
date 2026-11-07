/**
 * P014 公式试车台 — 期望编辑区（T009）
 *
 * 项目书 §6.1：案例列表，Expected 必填，类型可选；不提供自动
 * “AI 期望值”。每个案例：formulaCell、期望值（类型 + 文本）、
 * 输入覆盖（inputPatch）、标签、备注。
 * 期望值未填时，运行按钮由 App 侧禁用并显示 EXPECTED_MISSING 文案。
 */
import { ERROR_CODES, MAX_TEST_CASES } from "../core/types.js";
import {
  expectedToDraftFields,
  inputPatchToDraftFields,
  isExpectedMissing,
  type CaseDraft,
  type ExpectedKind,
} from "./runInput.js";

interface CaseEditorProps {
  drafts: CaseDraft[];
  onDraftsChange: (drafts: CaseDraft[]) => void;
  disabled: boolean;
}

const EXPECTED_KIND_LABELS: Record<ExpectedKind, string> = {
  number: "数字",
  string: "文本",
  boolean: "布尔",
  blank: "空白",
  error: "错误码",
};

export function CaseEditor({
  drafts,
  onDraftsChange,
  disabled,
}: CaseEditorProps): React.JSX.Element {
  const updateDraft = (index: number, patch: Partial<CaseDraft>): void => {
    onDraftsChange(
      drafts.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)),
    );
  };

  const addDraft = (): void => {
    if (drafts.length >= MAX_TEST_CASES) {
      return;
    }
    const nextId = `c${drafts.length + 1}`;
    const taken = new Set(drafts.map((draft) => draft.id));
    let id = nextId;
    let n = drafts.length + 1;
    while (taken.has(id)) {
      n += 1;
      id = `c${n}`;
    }
    onDraftsChange([
      ...drafts,
      {
        id,
        formulaCell: "C2",
        expectedKind: "string",
        expectedText: "",
        expectedEmptyString: false,
        tagsText: "",
        note: "",
        patches: [],
      },
    ]);
  };

  const removeDraft = (index: number): void => {
    onDraftsChange(drafts.filter((_, i) => i !== index));
  };

  // 期望值是否未填：与 App 共用 runInput.ts 的同一口径（P1-3）。
  const missingExpected = drafts.filter((draft) =>
    isExpectedMissing(draft),
  ).length;

  return (
    <section aria-labelledby="cases-heading">
      <h2 id="cases-heading">期望</h2>
      <p>
        为每个测试案例填写期望结果（必填）。期望值由你提供；工具不会替你猜业务答案，
        也不验证业务规则是否正确。
      </p>
      <p role="status">
        当前 {drafts.length} 个案例（最多 {MAX_TEST_CASES} 个）。
        {missingExpected > 0
          ? `其中 ${missingExpected} 个尚未填写期望结果。`
          : "期望结果均已填写。"}
      </p>
      <ol>
        {drafts.map((draft, index) => {
          return (
            // P2-6：列表 key 用下标而不用 draft.id——用户可把两个案例改成
            // 相同 id，id 作 key 会在 id 重复期间产生 React key 冲突的
            // 渲染异常；列表只追加/删除、不重排，下标 key 安全。重复 id
            // 本身仍由 validateRunInput 的 DUPLICATE_CASE_ID 在运行时拦截。
            <li key={index}>
              <fieldset>
                <legend>
                  案例 {draft.id}
                  {isExpectedMissing(draft) ? "（期望值未填写）" : ""}
                </legend>
                <div>
                  <label htmlFor={`case-${index}-id`}>案例 id</label>{" "}
                  <input
                    id={`case-${index}-id`}
                    type="text"
                    value={draft.id}
                    onChange={(event) =>
                      updateDraft(index, { id: event.target.value })
                    }
                    disabled={disabled}
                  />
                </div>
                <div>
                  <label htmlFor={`case-${index}-cell`}>公式放置单元格</label>{" "}
                  <input
                    id={`case-${index}-cell`}
                    type="text"
                    value={draft.formulaCell}
                    onChange={(event) =>
                      updateDraft(index, { formulaCell: event.target.value })
                    }
                    disabled={disabled}
                    aria-describedby={`case-${index}-cell-hint`}
                  />
                  <span id={`case-${index}-cell-hint`}>
                    默认 C2；同一公式放在不同位置可验证相对/绝对引用。
                  </span>
                </div>
                <div>
                  <label htmlFor={`case-${index}-expected-kind`}>
                    期望值类型
                  </label>{" "}
                  <select
                    id={`case-${index}-expected-kind`}
                    value={draft.expectedKind}
                    onChange={(event) =>
                      updateDraft(index, {
                        expectedKind: event.target.value as ExpectedKind,
                        expectedText: "",
                        expectedEmptyString: false,
                      })
                    }
                    disabled={disabled}
                  >
                    {(Object.keys(EXPECTED_KIND_LABELS) as ExpectedKind[]).map(
                      (kind) => (
                        <option key={kind} value={kind}>
                          {EXPECTED_KIND_LABELS[kind]}
                        </option>
                      ),
                    )}
                  </select>{" "}
                  {draft.expectedKind === "error" ? (
                    <select
                      id={`case-${index}-expected`}
                      value={draft.expectedText}
                      onChange={(event) =>
                        updateDraft(index, { expectedText: event.target.value })
                      }
                      disabled={disabled}
                      aria-label={`案例 ${draft.id} 的期望错误码`}
                    >
                      <option value="">— 请选择错误码 —</option>
                      {ERROR_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  ) : draft.expectedKind === "boolean" ? (
                    <select
                      id={`case-${index}-expected`}
                      value={draft.expectedText}
                      onChange={(event) =>
                        updateDraft(index, { expectedText: event.target.value })
                      }
                      disabled={disabled}
                      aria-label={`案例 ${draft.id} 的期望布尔值`}
                    >
                      <option value="">— 请选择 —</option>
                      <option value="TRUE">TRUE</option>
                      <option value="FALSE">FALSE</option>
                    </select>
                  ) : draft.expectedKind === "blank" ? (
                    <span id={`case-${index}-expected`}>空白（不填值）</span>
                  ) : (
                    <input
                      id={`case-${index}-expected`}
                      type="text"
                      value={draft.expectedText}
                      onChange={(event) =>
                        updateDraft(index, { expectedText: event.target.value })
                      }
                      disabled={
                        disabled ||
                        (draft.expectedKind === "string" &&
                          draft.expectedEmptyString)
                      }
                      placeholder={
                        draft.expectedKind === "number"
                          ? "例如 60"
                          : "例如 通过"
                      }
                      aria-label={`案例 ${draft.id} 的期望值`}
                    />
                  )}
                  {draft.expectedKind === "string" && (
                    <>
                      {" "}
                      <label htmlFor={`case-${index}-expected-empty`}>
                        <input
                          id={`case-${index}-expected-empty`}
                          type="checkbox"
                          checked={draft.expectedEmptyString}
                          onChange={(event) =>
                            updateDraft(index, {
                              expectedEmptyString: event.target.checked,
                            })
                          }
                          disabled={disabled}
                        />
                        期望值为空字符串（""）
                      </label>
                    </>
                  )}
                </div>
                <div>
                  <label htmlFor={`case-${index}-patches`}>
                    输入覆盖（可选，每行“地址=值”，如 B2=59）
                  </label>
                  <textarea
                    id={`case-${index}-patches`}
                    value={draft.patches
                      .map((patch) => `${patch.address}=${patch.value}`)
                      .join("\n")}
                    onChange={(event) => {
                      // P1-3：值部分不 trim——"B2= " 的值就是单个空格 " "，
                      // trim 会把它静默改成 ""（再经 parseCellValue 变成 null）。
                      // 只跳过空行与纯空白行；地址仍去空白；行尾 "\r" 由拆分处理。
                      const patches = event.target.value
                        .split(/\r?\n/)
                        .filter((line) => line.trim() !== "")
                        .map((line) => {
                          const eq = line.indexOf("=");
                          return eq === -1
                            ? { address: line.trim(), value: "" }
                            : {
                                address: line.slice(0, eq).trim(),
                                value: line.slice(eq + 1),
                              };
                        });
                      updateDraft(index, { patches });
                    }}
                    disabled={disabled}
                    rows={2}
                    spellCheck={false}
                  />
                </div>
                <div>
                  <label htmlFor={`case-${index}-tags`}>标签（逗号分隔）</label>{" "}
                  <input
                    id={`case-${index}-tags`}
                    type="text"
                    value={draft.tagsText}
                    onChange={(event) =>
                      updateDraft(index, { tagsText: event.target.value })
                    }
                    disabled={disabled}
                    placeholder="例如 阈值, 边界"
                  />
                </div>
                <div>
                  <label htmlFor={`case-${index}-note`}>备注</label>{" "}
                  <input
                    id={`case-${index}-note`}
                    type="text"
                    value={draft.note}
                    onChange={(event) =>
                      updateDraft(index, { note: event.target.value })
                    }
                    disabled={disabled}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeDraft(index)}
                  disabled={disabled || drafts.length <= 1}
                >
                  删除案例 {draft.id}
                </button>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={addDraft}
        disabled={disabled || drafts.length >= MAX_TEST_CASES}
      >
        添加案例
      </button>
    </section>
  );
}

/** 供 App 复用：把 TestCase 列表渲染回草稿（预置示例用）。 */
export function testCasesToDrafts(
  cases: import("../core/types.js").TestCase[],
): CaseDraft[] {
  return cases.map((testCase) => {
    const fields = expectedToDraftFields(testCase.expected);
    return {
      id: testCase.id,
      formulaCell: testCase.formulaCell,
      expectedKind: fields.kind,
      expectedText: fields.text,
      expectedEmptyString: fields.emptyString,
      tagsText: testCase.tags.join(", "),
      note: testCase.note,
      patches: inputPatchToDraftFields(testCase.inputPatch),
    };
  });
}
