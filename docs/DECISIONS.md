# P014 公式试车台 FormulaWitness — 决策记录

- **项目：** P014（SPEC_VERSION 1.0.0）
- **建立：** T013（2026-11-06），登记 T012 独立审查与复审裁决的“接受为有记录的偏离 / 已知限制”。
- **性质：** 本文件是工作记录，不是冻结规格的修订。冻结规格（`SPEC_MANIFEST.json` 所列 5 份文件）未因此改动；任何与冻结规格的偏差均在此登记，供 GPT 终审核对，以免被当作“未发现的合同违反”。

## D-001：`validateFormula` 返回平行类型，不并入 T002 冻结的 28 码（T012 P2-1，接受）

- **事实：** 实施计划 §2.3 写 `validateFormula(formula, policy): ValidationResult`，但 T002 冻结的 `ValidationIssueCode`（28 码）中没有任何公式类码。T003 定义了平行类型 `FormulaIssueCode` / `FormulaIssue` / `FormulaValidationResult`（`src/core/formula-policy.ts`），与 `ValidationResult` 同形（code + path + message，另加精确位置 span）。
- **裁决（T012 审查 §3 P2-1，复审确认）：接受为有记录的偏离，不回 T002 修订。**
- **理由：** 平行类型与 `ValidationResult` 同形，全部调用方一致使用新类型，无混用；向冻结 union 加码属于合同变更，成本大于收益。
- **来源：** `docs/reviews/INDEPENDENT_REVIEW.md` §3 P2-1、§7；`handoffs/P014-T003.md` §8.1。

## D-002：引擎 SPILL / LIC 错误码无冻结码，按 `#ERROR!` 计（T012 P2-2，接受）

- **事实：** 引擎 10 种 ErrorType 中 8 种无损映射到冻结 9 码；SPILL / LIC 不在冻结 9 码中，适配层按 `#ERROR!` 计，原始字符串保留在 `unmappedError`（`src/engine/hyperformula.ts`）。
- **裁决（T012 审查 §3 P2-2，复审确认）：接受。**
- **理由：** 未静默放宽（原始串保留）；两者对策略合法的公式均不可达（动态数组被策略拒绝；`licenseKey` 固定为 `'gpl-v3'`）。测试已钉死该分支。
- **来源：** `docs/reviews/INDEPENDENT_REVIEW.md` §3 P2-2、§7；`handoffs/P014-T003.md` §8.2。

## D-003：`#NULL!` 与 `""` 引擎语义差异（T012 P2-3，接受为已知限制，已向用户披露）

- **事实：**
  1. 输入 `{ error: "#NULL!" }` 的单元格在引擎内退化为字符串 `"#NULL!"`。后果：用户输入 `#NULL!` 错误格并期望公式返回 `#NULL!` 时，基线会报 FAIL（字符串 vs 错误对象，`TYPE_MISMATCH`）。
  2. 策略按 Excel 语法接受字符串内 `""` 转义，但引擎求值返回 `#ERROR!`。后果：含 `""` 的公式通过策略校验，却在求值时得到 `#ERROR!`。
- **裁决（T012 审查 §3 P2-3）：机制本身是引擎限制，可以接受；但须向用户披露。**
- **处理（T013）：** 已在 `src/core/mutation-runner.ts` 的 `standardLimitations()` 中补一条披露文案（第 4 条），随每份报告的 limitations 一并展示与导出。仅改文案一处，未改任何求值逻辑。
- **来源：** `docs/reviews/INDEPENDENT_REVIEW.md` §3 P2-3、§7；`handoffs/P014-T003.md` §8.3。

## D-004：版本号与布局文面勘误（T012 P2-9）

- **版本号：** `package.json` 的 `version` 在 T013 由 `"0.1.0-skeleton"` 改为 `"1.0.0"`（去掉 `-skeleton`）。仅改版本字段，未改依赖与脚本。
- **布局漂移（实施计划 §2 与实现不一致，功能等价，以实现为准）：**
  - 计划写 `src/data/presets.ts`，实际为 `src/ui/presets.ts`。
  - 计划写 `ui/StatusBanner.tsx`，实际实现为 `src/ui/statusTexts.ts` + `App.tsx` 内联横幅。
  - 计划写 `src/worker/formula.worker.ts`（已实现）；另有 `src/worker/worker-client.ts`（T008 新增的宿主侧客户端，计划未单列）。
- **处理：** 本条即勘误记录；计划原文不改。

## D-005：T012 审查对 T003–T008 遗留决策的裁决（全部接受）

以下裁决引自 `docs/reviews/INDEPENDENT_REVIEW.md` §7，复审未推翻；登记于此供终审核对：

| 事项 | 裁决 |
|---|---|
| T003 §8.1 公式问题码平行 union | 接受为有记录的偏离（见 D-001） |
| T003 §8.2 SPILL / LIC 无冻结码 | 接受（见 D-002） |
| T003 §8.3 `#NULL!` 输入退化 | 接受为已知限制，已披露（见 D-003） |
| T005 §6.1 M06 默认不生成 | 接受；与项目书 §5.3 的 INVALID 语义一致，由 runner 层补足 |
| T005 §6.1 changedSpan 指向变异公式 | 接受；项目书 §7.3 未明确指向哪一个公式，UI 不展示 span，测试已钉死该约定 |
| T006 §1.3 机器状态用冻结 `"FAIL"`、界面显示 `BASELINE_FAILED` | 接受；与冻结 `BaselineStatus` 与 §6.2 文案一致 |
| T006 §1.3 输入非法/求值抛错 → INCOMPLETE，不抛错 | 接受；与“不伪造结果、不显示为 PASS”的原则一致 |
| T007 §6 M06 合成 INVALID | 接受；否则项目书 §5.3“否则记为 INVALID”无法在报告中兑现 |
| T007 §6 TIMEOUT 本层不产出 | 接受；T008 已实现（Worker 层合成 TIMEOUT 报告） |
| T007 §6 score 不舍入 | 接受；项目书 §5.4 未要求舍入，UI 展示时用 `toFixed(2)` |
| T008 §6 默认超时 30s | 接受；项目书未冻结数值，P95 目标 1.5s，30s 为宽松安全网 |
| T008 §6 新任务取代旧任务时不终止 Worker | 接受；revision 丢弃机制已保证迟到结果不更新 UI（有测试与 E2E 覆盖） |
| T008 §6 engineVersion 来自 Worker 的 baseline 进度消息 | 接受；避免 HyperFormula 进主线程 bundle 的合理设计 |
| T008 §6 超时报告不含已完成变异体的部分结果 | 接受；limitations 已注明“超时前已完成的变异体结果未知，未单独列出” |

## D-006：其余 P2（T012 P2-4～P2-11，不阻塞，登记为已知项）

- P2-4（无进行中任务时 Worker 报错留死 Worker）、P2-5（M06 合成去重按公式而非 id）、P2-6（CaseEditor 同 id 的 React key 冲突）、P2-7（`parseCellValue` 的 0x/0b 解析）、P2-8（取消测试依赖时间窗口）、P2-10（40 个 mutation fixtures 口径，§8.2 硬门槛每类 ≥3 已满足）、P2-11（GridEditor TSV 文本框不同步）：均为 T012 审查已记录的低优先级项，复审确认未恶化；本次不修复，留待后续维护。
- P2-9 见 D-004。
- 已知局限（非本次发现，终审须保留）：USER_VALUE_NOT_MEASURED（0 名真人参与者）；Windows NOT_TESTED；51 个未安装可选平台包的许可取自锁文件元数据，升级依赖或换平台须重新审计。

## D-007：SPEC_MANIFEST.json 的 license 字段修正（终审 R1 NEW-P2-1）

- **事实：** `SPEC_MANIFEST.json:9` 的 `license` 为 `GPL-3.0-or-later (subject to T001 dependency/license audit)`，与 `package.json:16` 的 `GPL-3.0-only` 不一致；T001 依赖/许可证审计结论为项目 GPL-3.0-only（HyperFormula GPL-3.0-only，142 依赖中唯一 GPL 家族依赖）。
- **处理（FIX-R1-01）：** 将 `SPEC_MANIFEST.json` 的 license 字段改为 `GPL-3.0-only`。
- **说明：** `SPEC_MANIFEST.json` 本身不是 5 份冻结规格之一（它是 5 份文件的清单与哈希记录）；5 份冻结规格文件正文与 SHA 未变，修正后重新核对 5/5 OK。

## D-008：Excel / Google Sheets 语法风格选择器（终审 R1 NEW-P2-2，已实现）

- **事实：** 项目书 line 59（§3 步骤 1）写“新建试车：选择 Excel 风格或 Google Sheets 风格语法配置（MVP 默认 Excel 风格逗号分隔）”，但快照 A 的 UI 没有选择器。
- **处理（FIX-R1-01）：已实现最小选择器，不是偏离。** 公式阶段新增“语法风格”下拉（默认 Excel 风格逗号分隔；Sheets 风格用分号分隔函数参数，数字仍用小数点）；选择变化时旧报告失效（与改公式同等处理）。
- **实现范围（分隔符只决定函数参数之间接受哪种记号）：**
  - `FormulaPolicy` 新增 `argumentSeparator: "," | ";"`（默认 ","），`policyForArgumentSeparator()` 取策略；解析器在参数循环中按策略接受分隔符，报错文案按风格区分。
  - 引擎（`HyperFormulaEngine` / `EvaluationSession` / `evaluateFormula`）按分隔符配 `functionArgSeparator`（HyperFormula 3.5.0 实测支持；分号公式在默认配置下报解析错误，已用探针确认）。
  - 变异体生成（`generateMutants`）与引用平移（`relocateFormula`）均为原文 span 拼接，分隔符原样保留；`runBaseline` / `runMutationSuite` / `WorkerRunPayload` 透传分隔符（缺省即 ","）。
  - 默认 Excel 模式下全部既有行为与 Golden 不变（全量测试 454/454、golden 49/49、E2E 22/22 含新增分号用例）。
- **来源：** `~/workspace/P014_R1_VERDICT.md` NEW-P2-2；实现见 `src/core/formula-policy.ts`、`src/engine/hyperformula.ts`、`src/ui/FormulaEditor.tsx`、`src/ui/App.tsx`。

## D-009：UI 字符串输入保真修复（终审 R1 P1-3，阻断项，已修复）

- **事实：** 快照 A 的 `parseCellValue` 对输入先 `.trim()`，纯空格 `" "` 变 null、`" A "` 变 `"A"`；Expected 为 string 时空字符串或纯空格被 `missingExpected` 当作未填写；inputPatch 同样经 `.trim()`。Golden FW-B04（A2 = `" "`，期望“有值”）在引擎层通过、经 UI 输入则 FAIL。
- **处理（FIX-R1-01）：**
  - `parseCellValue` 新规则：只有真正空的输入 `""` 才是空白 null；其余一律保留原样（纯空格与前后空格均保留）；错误码 / TRUE / FALSE / 数字仍按去空白后判定（Excel 式宽容，如 `" 60 "` 仍为数字 60）；数字只接受十进制字面量（同时修 P2-7：`"0x10"`、`"0b101"` 不再误判为数字）。
  - Expected：string 类型新增“期望值为空字符串（""）”显式勾选（与“未填写”区分，与空白 null 区分）；纯空格 `" "` 是已填写的期望值；`isExpectedMissing()` 由 App 与 CaseEditor 共用同一口径。
  - inputPatch：补丁文本框的值部分不再 trim（`"B2= "` 的值就是 `" "`）。
  - 新增验收：单元测试（空格保留、0x/0b、TSV 往返、Expected ""/" "、patch 保真）与 E2E（FW-B03/B04 经真实 UI 输入路径重现、Expected ""/" "、inputPatch " "）。
- **已知边界（与 Excel 单元格一致，非缺陷）：** 空字符串 `""` 本身无法经输入框输入（空输入即空白 null）；要得到 `""` 须用公式（如 `=IF(A2=1,"x","")`）。`compareValues()` 严格区分 null 与 `""`，见 compare.ts。
- **来源：** `~/workspace/P014_R1_VERDICT.md` P1-3。

## D-010：其余 P2 的处理（终审 R1，FIX-R1-01）

- **已修复：**
  - P2-4（无进行中任务时 Worker 报错留死 Worker）：`worker-client.ts` 的 `handleWorkerError` 在 `current === null` 时同样终止并重建 Worker；FakeWorker 单元测试钉死（空闲报错后新 Worker 可直接接任务）。
  - P2-5（M06 合成 INVALID 按公式而非 id 去重）：`synthesizeM06InvalidResults` 同时按 id 去重；单元测试用手工伪造的同 id 不同公式列表钉死。
  - P2-6（CaseEditor 重复 id 的 React key 冲突）：列表 key 由 `draft.id` 改为下标（列表只追加/删除、不重排，下标 key 安全）；重复 id 本身仍由 `DUPLICATE_CASE_ID` 在运行时拦截；E2E 钉死同 id 时输入不串位。
  - P2-7（`parseCellValue` 的 0x/0b 解析）：随 P1-3 一并修复，见 D-009。
  - P2-11（GridEditor TSV 文本框不同步）：`useEffect` 在 grid 变化时把 TSV 文本框刷新为当前表格；E2E 钉死改单元格后 TSV 同步。
- **沿用已有结论（不改）：** P2-8（取消测试依赖时间窗口，见 D-006）、P2-10（40 个 mutation fixtures 口径，§8.2 硬门槛每类 ≥3 已满足，见 D-006）。
- **P95 脚本：** `tests/perf/p95-timing.ts` 增加 `mutants.length === 64` 的明确断言（终审 R1 要求；本场景实测生成 64 个，断言通过）。

## 变更记录

| 日期（UTC） | 条目 | 说明 |
|---|---|---|
| 2026-11-06 | D-001～D-006 | T013 建立本文件；D-003 披露文案同日落地于 `standardLimitations()`；D-004 版本号同日改为 1.0.0 |
| 2026-11-06 | D-007～D-010 | FIX-R1-01：SPEC_MANIFEST license 修正、语法风格选择器实现、P1-3 输入保真修复、其余 P2 处理 |
