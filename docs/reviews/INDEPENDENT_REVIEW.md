# P014 公式试车台 FormulaWitness — 独立代码 / 安全 / 许可证审查报告

- **任务：** P014-T012（独立代码/安全/许可证审查）
- **审查者：** 独立审查会话（与 T001–T011 及 DEFECT-001 修复的施工会话均不同；只审查，不改代码）
- **审查时间：** 2026-11-06 18:42–19:00 UTC
- **工作目录：** `~/workspace/p014-formulawitness/`
- **审查对象版本：** T011 + DEFECT-001 修复之后的状态（测试 429 个、E2E 14 条、P95 已修复）
- **产出：** 本文件 `docs/reviews/INDEPENDENT_REVIEW.md`

## 0. 结论（先说）

**不通过（有条件）：发现 2 条 P1，必须修复后复审；另有 11 条 P2。**

| 严重度 | 数量 | 说明 |
|---|---:|---|
| P0 | 0 | 无阻塞性/数据丢失/安全致命问题 |
| P1 | 2 | 必须在发布前修复：① UI 旧报告在改输入后不失效（违反实施计划 §7.2 不变量 6）；② `HyperFormulaEngine` 同一实例多次求值会读到旧公式的残留结果（已复现；现行产品路径未命中，但导出的类 + 交接指引会把调用方引向它） |
| P2 | 11 | 应修或明确接受：合同漂移、引擎语义差异未向用户披露、若干稳健性与文面问题 |

**通过的部分（实测佐证）：** 全量验收命令由审查者亲自重跑全部通过（见 §1）；M01–M07 变异算子与评分公式对照项目书逐项一致；离线 0 外部请求；许可证无冲突（见 §5）；DEFECT-001 修复有效，P95 由审查者自跑 397.3ms（门槛 1500ms）。

本报告的 P1/P2 均不由审查者自行修复——按任务要求，修复须另开任务，由主控决定。

---

## 1. 审查方法与亲自复跑的证据

### 1.1 读过的文件（全部，不是只看文件名）

- 规格：`~/workspace/P014_PROJECT_BOOK.md` 1.0.0 全文、`~/workspace/P014_IMPLEMENTATION_PLAN.md` 全文、`docs/GOLDEN_ORACLE.md`、`docs/DEPENDENCY_AUDIT.md`、`docs/ENVIRONMENT.md`。
- 源码（共 5,801 行，逐文件读完）：`src/core/` 7 个文件（types、validate、formula-policy、mutators、compare、mutation-runner、report）、`src/engine/hyperformula.ts`、`src/worker/` 3 个文件、`src/ui/` 10 个文件、`src/main.tsx`。
- 测试与证据：`tests/golden/GOLDEN_FORMULAS.json`（48 例全量结构核对）、各单元测试的断言方式（抽查）、`tests/e2e/` 4 个 spec、`tests/perf/p95-timing.ts`、`evidence/test-logs/` 的 P95 JSON。
- 交接：`handoffs/` 全部 13 份（T001–T011 + DEFECT-001-FIX）。

### 1.2 审查者亲自运行的命令（非引用他人结果）

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | **429/429 通过，15 个测试文件** |
| `npm run test:golden` | **49/49 通过**（48 逐例 + 1 结构检查） |
| `npm run test:e2e` | **14/14 通过**（37.2s，真实浏览器 + 真实 Worker） |
| `npm run build` | exit 0（Worker chunk 819.31 kB、主 JS 271.06 kB、CSS 2.58 kB） |
| P95 计时（`tests/perf/p95-timing.ts`，审查者自跑） | **mean 222.8ms、P95 397.3ms、pass=true**（门槛 ≤1500ms；修复前主控自跑为 8862.5ms） |

### 1.3 审查者自写的探针（/tmp，不动项目树）

三支探针（`/tmp/t012-probe*.ts`，esbuild 打包后 node 运行），结果见 §2 各条：

- **探针 1：** 反转范围 `=SUM(A5:A2)`——策略接受，引擎返回 14，与 `SUM(A2:A5)` 一致（引擎会归一化反转范围；与 Excel 行为一致）。**无问题。**
- **探针 2：** `HyperFormulaEngine` 同一实例多次求值——复现残留（见 P1-2）。
- **探针 3：** 手工传入 M06 变异体且 M06 未启用时 `runMutationSuite` 的报告——未出现重复 mutantId（见 P2-5 的降级说明）。

### 1.4 未覆盖的范围（诚实说明）

- **Windows：NOT_TESTED**（本机为 Linux；与 T001–T011 一致）。
- **真人可用性 / 用户价值：未测**（USER_VALUE_NOT_MEASURED；属立项诚实限制，不在本任务范围）。
- **Golden 期望值的全面独立重推导：未做。** 只抽查了 FW-D05（`[A,a,A,B,A,a,A]` 中 A/a 逐项清点为 6，与 JSON 的 expected 6 一致）与 P95 场景基准值 118（52 + 66，手算一致）。48 例的逐项重推导是 T004 独立会话的工作，本审查不重复声称。
- **依赖许可：** 只核对了锁文件与已安装包的 license 字段（见 §5）；51 个未安装的可选平台包以锁文件元数据为准（与 T001 审计方法一致）。

---

## 2. P1 问题（必须修复后复审）

### P1-1：改公式 / 样本 / 期望后，旧报告继续显示为当前结果（违反实施计划 §7.2 不变量 6）

- **位置：** `src/ui/App.tsx`。
- **违反的契约：** 实施计划 §7.2 不变量 6——“用户改公式/样本/Expected 后，旧报告失效。”
- **事实：** `report` 状态只在两处被写入：运行完成/超时（`App.tsx:110,121`）与清空试车（`App.tsx:172` 的 `setReport(null)`）。公式、样本、案例的编辑回调直接接 state setter（`App.tsx:330` 的 `onFormulaChange={setFormula}`、`App.tsx:335` 的 `onGridChange={setGrid}`、`App.tsx:340` 的 `onDraftsChange={setDrafts}`），没有任何 effect 或回调在输入变化时清空/标记旧报告。唯一的 `useEffect`（`App.tsx:70`）只管理 Worker 客户端生命周期。
- **复现（代码级确定，无需猜测）：** 运行预置示例 → 见证区显示“运行完成，基线通过”与变异杀死率 100% → 把公式改成另一个公式（或改一个样本值）→ 见证区仍显示旧报告与旧杀死率，运行状态文案仍为“运行完成”。
- **危害：** 本产品的全部价值就是“别把旧结论当成当前公式的结论”。用户改了公式后看到的仍是上一份 100% 的报告，恰好是产品要防止的误读。部分缓解：见证区显示 `report.originalFormula`，细心的用户能对出公式不同——但这依赖用户主动比对，不构成“失效”。
- **修复方向（供主控另开任务）：** 任一输入（公式/样本/案例草稿）变化时，把 `report`/`reportMutants`/`reportCases` 置空并把运行状态回到 idle（或在见证区明确标注“该报告对应旧输入，已失效”）。修复后补一条 E2E：运行 → 改公式 → 见证区不再展示旧报告。

### P1-2：`HyperFormulaEngine` 同一实例多次求值会读到旧公式的残留结果

- **位置：** `src/engine/hyperformula.ts:138–227`（类 `HyperFormulaEngine`，`evaluate()` 在 173 行，`setCellContents` 在 201 行）。
- **复现（审查者探针实测）：**
  - 网格 `[[1,2,null,null],[3,4,null,null]]`（C2 为空白）。
  - 同一实例：`evaluate("=A2+100", "C2")` → `103`（正确）；随后 `evaluate("=$C$2", "D2")` → **`103`**。
  - 全新实例对照：`evaluateFormula("=$C$2", grid, "D2")` → **`null`**（C2 为空白，正确）。
  - 结论：第二次求值读到了第一次留在 C2 的公式结果，而不是当前表格的原始值。
- **根因：** `evaluate()` 只把新公式写入目标格，从不清理上一次求值留在其他格的公式。`EvaluationSession`（DEFECT-001 修复，`hyperformula.ts:313–407`）恰恰修了这个问题（求值前恢复上一个公式格），但 `HyperFormulaEngine` 没有同等保护。
- **为什么是 P1 而不是 P0：** 现行产品路径未命中——grep 确认生产代码中没有任何 `new HyperFormulaEngine`（只在 `tests/unit/hyperformula.test.ts:228,232` 中使用）；运行路径用 `evaluateFormula`（每次新建实例）或 `EvaluationSession`（带恢复逻辑）。所以这不是现行线上错误，而是**已导出的公共类的静默错误语义**。
- **为什么仍是 P1：** ① 该类是导出的 API，文件头注释（136 行）写“用完须调 destroy()”，未说明“一个实例只能求值一次”；② T003 交接 §9 明确写“如需同一实例多次求值，用 `HyperFormulaEngine`”——交接指引会把后续调用方（T013/T014 或维护者）直接引向这个坑；③ 失败模式是静默算错值，正是本产品最不能接受的失效形式。
- **修复方向（供主控另开任务，三选一）：** (a) 让 `HyperFormulaEngine.evaluate()` 像 `EvaluationSession` 一样在求值前恢复上一个公式格（并补对照测试）；或 (b) 明确单次求值语义——第二次 `evaluate()` 抛错，并在注释中写明；或 (c) 不再导出该类，调用方只用 `evaluateFormula` / `EvaluationSession`。同时修正 T003 交接 §9 的指引。

---

## 3. P2 问题（应修或明确接受）

### P2-1：`validateFormula` 的返回类型与实施计划 §2.3 的字面签名不一致（平行 union）

- **位置：** `src/core/formula-policy.ts`（`FormulaIssueCode` / `FormulaIssue` / `FormulaValidationResult` 独立定义）；计划 §2.3 写 `validateFormula(formula, policy): ValidationResult`，但 T002 冻结的 `ValidationIssueCode`（28 码）中没有任何公式类码。
- **审查裁决：接受为有记录的偏离，不要求回 T002 修订。** 理由：平行类型与 `ValidationResult` 同形（code + path + message，另加精确位置 span），全部调用方一致使用新类型，无混用；向冻结 union 加码属于合同变更，成本大于收益。但必须在 T013/T014 的决策记录中登记这一偏离，以免 GPT 终审时被当作“未发现的合同违反”。

### P2-2：引擎 SPILL / LIC 错误码无冻结码，按 `#ERROR!` 计

- **位置：** `src/engine/hyperformula.ts` 的 `ENGINE_ERROR_TYPE_TO_CODE` 与 `mapEngineValue`。
- **审查裁决：接受。** 8 种引擎 ErrorType 无损映射；SPILL/LIC 不在冻结 9 码中，适配层按 `#ERROR!` 计并把原始字符串保留在 `unmappedError`，未静默放宽；两者对策略合法的公式均不可达（动态数组被策略拒绝；`licenseKey` 固定为 `'gpl-v3'`）。测试已钉死该分支。

### P2-3：两处引擎语义差异只记在代码注释与交接里，未向用户披露

- **事实：**
  1. 输入 `{ error: "#NULL!" }` 的单元格在引擎内退化为字符串 `"#NULL!"`（`hyperformula.ts` 文件头注释与 T003 §5 已记录，测试已钉死）。后果：用户输入 `#NULL!` 错误格并期望公式返回 `#NULL!` 时，基线会报 FAIL（字符串 vs 错误对象，`TYPE_MISMATCH`），而用户无法从界面知道原因。
  2. 策略按 Excel 语法接受字符串内 `""` 转义，但引擎求值返回 `#ERROR!`（T003 §6.2 已记录）。后果：含 `""` 的公式通过策略校验，却在求值时得到 `#ERROR!`。
- **审查裁决：** 机制本身是引擎限制，可以接受；但应在使用界面或报告 limitations 中披露（例如在 `standardLimitations()` 中加一条，或在 FormulaEditor 的支持说明中加一句）。目前标准 limitations（三条）未提及这两点。

### P2-4：Worker 客户端在无进行中任务时收到 worker 错误，会留下一个已死的 Worker

- **位置：** `src/worker/worker-client.ts:276–285`（`handleWorkerError` 在 `current === null` 时直接返回，不重建 Worker）。
- **事实：** `spawnWorker` 注册的 `onerror` 在 Worker 脚本加载失败等场景下触发；若此时无进行中任务，`handleWorkerError` 直接返回，`workerCount` 仍为 1，但该 Worker 已死。随后 `run()` 会向死 Worker 发消息，直到 30s 超时才终止重建——用户每次重试都要等一次超时。
- **建议：** `handleWorkerError` 在 `current === null` 时也终止并重建 Worker（或至少把 `worker` 置空，使下一次 `run()` 重建）。

### P2-5：M06 合成 INVALID 的去重按公式而非 id，手工传入的变异体列表可能出现重复 mutantId

- **位置：** `src/core/mutation-runner.ts:170–174`（`synthesizeM06InvalidResults` 内按 `normalizeFormula` 去重）。
- **事实：** 审查者探针 3 用真实产品路径验证过——手工传入一个 M06 变异体且 M06 未启用时，报告中只有一个 `M06-001`（合成列表与传入列表的公式相同，被正确去重），**无重复**。风险只存在于调用方手工构造 id 与公式不一致的列表时（例如传入 `id: "M06-001"` 但公式不是生成器会产出的那个），此时合成结果可能带相同 id 不同公式。`runMutationSuite` 是导出 API，产品内路径（`buildRunPayload` → `generateMutants`）不会触发。
- **建议：** 合成时同时按 id 去重（id 已存在即跳过），或在 `validateMutants` 层面对 id 冲突做防御。低优先级。

### P2-6：CaseEditor 允许两个案例取相同 id，React key 会冲突

- **位置：** `src/ui/CaseEditor.tsx:93`（`<li key={draft.id}>`）。
- **事实：** 用户可把两个案例的 id 文本改成相同值；运行时的 `validateRunInput` 会以 `DUPLICATE_CASE_ID` 拒绝执行，所以不会算出错误结果，但编辑器本身在 id 重复期间会出现 React key 冲突的渲染异常（列表错位/输入框内容串位）。
- **建议：** 列表 key 改用稳定下标或内部唯一键，id 只作业务字段。

### P2-7：`parseCellValue` 把十六进制 / 二进制 / 科学计数法文本解析为数字

- **位置：** `src/ui/format.ts:57`（`Number(trimmed)`）。
- **事实：** `"0x10"` → 16、`"0b101"` → 5、`"1e3"` → 1000；Excel 会把前两者当文本。`"NaN"` / `"Infinity"` 已正确落回字符串。
- **建议：** 数字解析只接受十进制字面量（例如 `/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/`），其余落回字符串。影响面小（只影响用户在样本格里输入这类文本时）。

### P2-8：E2E 取消测试依赖重负载时间窗口，引擎再提速会再次失效

- **位置：** `tests/e2e/ui.spec.ts` 的取消测试（DEFECT-001 修复后已改为 200×20 大表场景，窗口约 7 秒）。
- **事实：** T009 交接已预言过一次失效，DEFECT-001 修复后确实失效了一次并改了场景。当前窗口约 7 秒，短期内稳定；但测试的通过条件本质上是“取消点击落在运行窗口内”，属于时间竞态。
- **建议：** 按 T009 的建议，未来改为注入可控慢速 Worker（需改生产代码，另开任务）；本次不强制。

### P2-9：文面与布局漂移（不影响功能）

- `package.json` 的 `version` 仍为 `"0.1.0-skeleton"`。
- 实施计划 §2 的布局写 `src/data/presets.ts`，实际为 `src/ui/presets.ts`；布局写 `ui/StatusBanner.tsx`，实际实现为 `statusTexts.ts` + App 内联横幅。功能等价，只是计划文本与实现不一致。
- **建议：** T013 打包时统一修正（版本号改为 1.0.0；计划布局以实现为准做勘误记录）。

### P2-10：实施计划 §7.1 的“40 个 mutation fixtures”目标未完全达成

- **事实：** `tests/unit/mutators.test.ts` 中 `generateMutants(` 调用 54 次，但去重后的输入公式为 18 个（T005 交接的口径：M01/M02 各 3 公式、M03 5、M04/M05 各 3、M06 4、M07 3，共 24 个公式级 fixture——与审查者计数的 18 个去重输入公式口径不同，差额来自同一公式在不同 bounds/options 下的多次调用）。
- **审查裁决：** 项目书 §8.2 的硬门槛是“每类至少 3 个可用 fixture”，已满足（各算子均有独立 describe 块与多公式覆盖）；§7.1 的 40 是策略目标而非机器门槛。记为观察项，不阻塞。

### P2-11：GridEditor 的 TSV 文本框在单元格编辑后不同步

- **位置：** `src/ui/GridEditor.tsx`（`tsvText` 只在初始化时取自表格，单元格编辑不刷新它，需手动点“从当前表格刷新”）。
- **事实：** 用户先改单元格、再点“应用 TSV”，会把旧 TSV 文本覆盖回表格——属于“上一步编辑丢失”的陷阱，但每次应用前用户能看到文本框内容，且有刷新按钮。低优先级。

---

## 4. 逐模块审查结论

| 模块 | 结论 |
|---|---|
| `core/types.ts`（227 行） | 通过。冻结边界（200×20、1–30 案例、≤64 变异体、容差 1e-9、默认 C2、schemaVersion）与项目书 §5.2/§7.3 一致；9 个冻结错误码与 T003 的引擎映射核对一致。 |
| `core/validate.ts`（509 行） | 通过。尺寸/值/地址/案例/变异体校验完整；非法输入返回 `{code,path,message}` 而不抛错；`validateRunInput` 在表格非法时放宽案例边界以避免叠加误导报错，处理得当。 |
| `core/formula-policy.ts`（799 行） | 通过（除 P2-1 的合同偏离已裁决）。手写词法器 + 递归下降解析器覆盖 13 函数、运算符、范围、锁定引用；拒绝规则（未知函数/易变函数/外链/结构化引用/%/&/;/链式比较/裸名/参数个数）与项目书 §5.1 一致；`relocateFormula` 的相对平移与出界 `#REF!` 正确。抽查：`A1B2` 判裸名、`2A1` 报多余内容、反转范围由引擎归一化（探针 1）。 |
| `core/mutators.ts`（575 行） | 通过。M01–M07 严格按 §5.3 定义；生成顺序固定（M01→M07、从左到右）、规范化去重、64 上限、每候选过 `validateFormula` 重校验；M04 单行不生成、M05 超界不生成、M06 须启用、M07 只碰纯整数常量；变异替换不动字符串字面量（COUNTIF 条件字符串不受 M01/M02/M07 改动）。 |
| `core/compare.ts`（276 行） | 通过。容差 1e-9（含端点）、字符串/布尔/空白/错误码严格比较、6 类失败原因区分“超容差”与“类型不同”；基线门禁 FAIL/INCOMPLETE 语义与 FR05 一致；全部案例共用 `EvaluationSession`，结果与逐例新建实例一致（有对照测试）。 |
| `core/mutation-runner.ts`（416 行） | 通过（除 P2-5 的边缘情况）。基线门禁 → 逐变异体逐案例执行 → 五类分类 → 排序（算子顺序 + id）→ 报告；杀死判定只看变异结果 vs 期望值；KILLED 必有 killedByCaseId 与 actual/expected；M06 未启用时列表内直接 INVALID + 合成应有 M06 同样 INVALID；score 分母只含 K+S；确定性输出（两次运行 JSON 逐字节相同，有测试钉死）。 |
| `core/report.ts`（271 行） | 通过。`computeMutationScore` 不舍入、分母为 0 返回 null；基线未通过时 score 强制 null；counts 覆盖五类；导出 JSON 原样序列化、Markdown 确定性渲染、隐私提醒在末尾；`escapeTableCell` 处理竖线与换行。 |
| `engine/hyperformula.ts`（416 行） | 部分通过——`EvaluationSession` 的隔离保证经审查确认正确（恢复上一个公式格 + 差分写回 + 尺寸变化整表重置；8 个对照测试覆盖残留场景、交替 formulaCell/patch、尺寸变化）；但 `HyperFormulaEngine` 有 P1-2 的残留问题。错误映射 8 种无损 + SPILL/LIC 降级保留 `unmappedError`（P2-2 已裁决接受）。 |
| `worker/protocol.ts`（166 行） | 通过。请求/响应带 jobId + revision；`isWorkerMessage` 做结构校验；`isCurrentMessage` 双条件判迟到；取消与超时不经过消息（符合 §7.4）。 |
| `worker/formula.worker.ts`（118 行） | 通过。started → baseline 进度 → result 的顺序正确；执行抛错转 error 消息；环境守卫只在真正 Worker 内注册 onmessage；基线算两次（进度一次、suite 内一次）是冗余但无害，修后单次成本约 0.3ms。 |
| `worker/worker-client.ts`（400 行） | 通过（除 P2-4）。任意时刻最多 1 个 Worker；revision 单调递增；迟到结果按 jobId + revision 双条件丢弃；新任务取代旧任务时旧任务以 cancelled 结算；取消与超时均终止重建；超时合成报告区分“基线已知未通过”（mutants 为空）与“基线未知”（全部 TIMEOUT 并注明）；`engineVersion` 未收到进度时为 `"unknown"`。 |
| `ui/App.tsx`（367 行） | 部分通过——状态机、运行/取消/导出确认/清空逻辑正确；但有 P1-1（旧报告不失效）。其余：取消时报告为 null、UI 不更新结果；导出先过隐私确认框；运行中清空禁用；`StrictMode` 下客户端创建/释放配对正确。 |
| `ui/FormulaEditor.tsx` 等编辑器 | 通过。公式即时校验并显示首个问题的位置与代码；支持函数表展示；样本表上限 enforced；期望必填（`canRun` 门禁 + `buildRunPayload` 二次校验）；状态文案与 §6.2 一字不改（逐条比对过，见 §6）。 |
| `ui/WitnessPanel.tsx` | 通过。基线卡、五类计数、杀死率只在基线 PASS 且 score 非 null 时显示百分比；KILLED 详情含变异公式、解释与杀死见证表；全部状态用文字表达，不只靠颜色。 |
| `ui/runInput.ts` / `format.ts` / `presets.ts` / `clearTrial.ts` | 通过（除 P2-7、P2-11）。草稿转换、期望必填、TSV 解析/导出、预置示例（与 golden FW-A01–A05 手工期望一致）、清空状态（公式空、1×1 空白表、案例空）均正确。 |

---

## 5. 许可证审查意见

**结论：无冲突。无需替换引擎、无需 ADR、无需购买商业许可。**

- **项目许可：** `package.json` 的 `license` 为 `GPL-3.0-only`；根目录 `LICENSE` 为 GNU GPLv3 全文（35,149 字节）；`THIRD_PARTY_NOTICES.md` 存在（367 行，含 6 个运行时依赖的许可文本）。
- **引擎：** HyperFormula 3.5.0，锁文件与 `node_modules/hyperformula/package.json` 的 license 字段均为 `GPL-3.0-only`；项目使用 `licenseKey: 'gpl-v3'`，即 HyperFormula 的 GPLv3 授权选项，与项目 GPL-3.0 一致。
- **依赖全集：** 锁文件共 142 个包（`lockfileVersion: 3`，与 T001 审计一致）；唯一的 GPL 家族依赖就是 HyperFormula 本身；其余为 MIT / Apache-2.0 / ISC / CC-BY-4.0 / BSD-3-Clause，均与 GPL-3.0 兼容（可作为 GPL-3.0 项目的依赖分发）。未发现 LGPL、AGPL、SSPL、BUSL 或专有许可依赖。
- **运行时进入生产包的依赖（6 个）：** hyperformula（GPL-3.0-only）、chevrotain（Apache-2.0）、tiny-emitter（MIT）、react / react-dom / scheduler（MIT）。均已收录于 `THIRD_PARTY_NOTICES.md`。
- **局限与条件：** ① 51 个未安装的可选平台包（esbuild/rollup 的非 linux-x64 变体）的许可取自锁文件元数据，若后续在其他平台安装或升级依赖，须重新审计；② 本审计只覆盖 npm 依赖，项目不引入其他来源的代码、字体或图片（离线静态应用，无外部 CDN/远程字体——已由源码 grep 佐证）；③ 分发时须遵守 GPL-3.0 的义务（提供源码、保留许可声明与第三方声明），T013 发布包必须包含 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与完整源码及锁文件。

---

## 6. 对照项目书的逐项核对

### 6.1 §5.1 支持范围（冻结）

| 检查项 | 结果 |
|---|---|
| 13 个函数（SUM、AVERAGE、COUNT、COUNTA、IF、AND、OR、SUMIF、COUNTIF、ROUND、MIN、MAX、ABS） | ✅ 代码 `SUPPORTED_FUNCTIONS` 与测试逐项一致；13 个函数全部真实求值通过 |
| 运算符 + - * / ^；比较 = <> > >= < <= | ✅ |
| A1 引用、矩形范围、相对/绝对引用 | ✅ |
| 易变函数、跨表/外部/结构化引用、动态数组、宏 | ✅ 全部拒绝（码与 span 均有测试断言） |

### 6.2 §5.2–§5.4 与 §7.3/§7.4

| 检查项 | 结果 |
|---|---|
| 表格 ≤200×20、案例 1–30、变异体 ≤64、容差 1e-9、默认 formulaCell C2 | ✅ 常量冻结 + 校验测试覆盖 |
| M01–M07 定义（边界/方向/算术/范围缩短/扩展/锁定切换/常量 ±1） | ✅ 逐算子对照实现与 fixture |
| M06 仅 ≥2 个不同 formulaCell 时启用，否则 INVALID | ✅ 生成器 + runner 两层实现（T005/T007） |
| 评分公式 K/(K+S)×100%、INVALID/TIMEOUT/EQUIVALENT_SUSPECTED 不进分母、只展示计数不只展示百分比 | ✅ `report.ts` + 三组手工 oracle 与手算一致 |
| 基线门禁：任一失败即 BASELINE_FAILED，不计算 score | ✅ runner 与 UI 两层实现 |
| 五类分类完备、KILLED 必有 caseId 且 actual != expected | ✅ 纯分类函数 + 测试 |
| Worker 协议 revision/jobId、迟到丢弃、取消终止重建 | ✅ 协议 + 客户端 + E2E 覆盖 |
| `exportReport(report, format): Blob` | ✅ JSON/Markdown、schemaVersion、隐私提醒 |

### 6.3 §6.2 状态文案（逐条比对项目书原文）

8 条文案（公式不支持、期望未填、原式失败、基线通过、变异存活、变异被杀死、变异无效、清空完成）与顶部边界文案，`src/ui/statusTexts.ts` 与项目书原文**一字不改**，逐条比对通过。

### 6.4 §8.2 机器验收门槛（审查者复核）

| 指标 | 门槛 | 核对结果 |
|---|---|---|
| Golden cases | 48/48 | ✅ 审查者自跑 49/49（48 逐例 + 1 结构检查） |
| 变异算子 | M01–M07 每类 ≥3 fixture | ✅ 各算子均有独立 describe 块与多公式覆盖 |
| 基线门禁 | 100% | ✅ |
| 变异分类 | 100% | ✅ |
| 见证可追溯 | 100% KILLED | ✅ |
| mutation score 计算 | 100% | ✅ 三组手工 oracle 与手算一致 |
| 性能目标 | 64×12 P95 ≤1.5s | ✅ 审查者自跑 P95 397.3ms（修复前 8862.5ms） |
| 离线 | 0 外部请求 | ✅ 源码 grep 无外部请求/API + E2E 网络拦截与断网测试通过 |
| UI E2E | ≥12 条 | ✅ 审查者自跑 14/14 |

### 6.5 其余需求抽查

- **FR03（期望必填）：** UI 层 `canRun` 门禁 + `buildRunPayload` 二次校验 + `validateRunInput` 的 expected 校验，三层一致。✅
- **FR11（离线与隐私）：** 源码 grep 无 localStorage / sessionStorage / fetch / XMLHttpRequest / sendBeacon / WebSocket / 外部 URL；`index.html` 无外部资源；E2E 网络拦截 0 外部请求、断网后重跑通过。✅
- **FR12（清空与取消）：** 清空置空全部编辑与运行状态；取消时报告为 null、UI 不更新。✅（但 P1-1 的“改输入后旧报告不失效”与 FR12/不变量 6 相关，见 §2。）
- **FR13（中文可访问界面）：** 键盘可操作（按钮/输入框均为原生控件）、状态均有文本（`role="status"` / `role="alert"` / `aria-label`）、结果不只靠颜色。✅（未做屏幕阅读器实测，属抽查范围。）

---

## 7. 对前期遗留决策的裁决（T003–T008 交接中“请主控决定”的事项）

审查者按项目书与实施计划逐项裁决如下（供主控确认；裁决本身不改代码）：

| 事项 | 裁决 |
|---|---|
| T003 §8.1 公式问题码未并入冻结 28 码（平行 union） | **接受为有记录的偏离**（见 P2-1）；登记到 T013/T014 决策记录，不回 T002 修订 |
| T003 §8.2 SPILL / LIC 无冻结码 | **接受**（见 P2-2）；防御分支 + `unmappedError` 保留，未静默放宽 |
| T003 §8.3 `#NULL!` 输入退化 | **接受为已知限制，但须向用户披露**（见 P2-3） |
| T005 §6.1 M06 默认不生成 | **接受**；与项目书 §5.3 的 INVALID 语义一致，由 runner 层补足 |
| T005 §6.1 changedSpan 指向变异公式 | **接受**；项目书 §7.3 未明确指向哪一个公式，UI 不展示 span，测试已钉死该约定 |
| T006 §1.3 机器状态用冻结 `"FAIL"`、界面显示 `BASELINE_FAILED` | **接受**；与冻结 `BaselineStatus` 与 §6.2 文案一致 |
| T006 §1.3 输入非法/求值抛错 → INCOMPLETE，不抛错 | **接受**；与“不伪造结果、不显示为 PASS”的原则一致 |
| T007 §6 M06 合成 INVALID | **接受**；否则项目书 §5.3“否则记为 INVALID”无法在报告中兑现 |
| T007 §6 TIMEOUT 本层不产出 | **接受**；T008 已实现（Worker 层合成 TIMEOUT 报告） |
| T007 §6 score 不舍入 | **接受**；项目书 §5.4 未要求舍入，UI 展示时用 `toFixed(2)` |
| T008 §6 默认超时 30s | **接受**；项目书未冻结数值，P95 目标 1.5s，30s 为宽松安全网 |
| T008 §6 新任务取代旧任务时不终止 Worker | **接受**；revision 丢弃机制已保证迟到结果不更新 UI（有测试与 E2E 覆盖） |
| T008 §6 engineVersion 来自 Worker 的 baseline 进度消息 | **接受**；避免 HyperFormula 进主线程 bundle 的合理设计 |
| T008 §6 超时报告不含已完成变异体的部分结果 | **接受**；limitations 已注明“超时前已完成的变异体结果未知，未单独列出” |

---

## 8. 审查记录

- **审查者未改动任何源代码、测试、配置与冻结规格文件。** 审查探针全部写在 `/tmp`（`/tmp/t012-probe*.ts` 及其 esbuild 产物），未写入项目树；`docs/reviews/INDEPENDENT_REVIEW.md`（本文件）是本次任务的唯一新增文件。
- **复跑命令与结果：** 见 §1.2（typecheck exit 0；测试 429/429；golden 49/49；E2E 14/14；build exit 0；P95 自跑 397.3ms）。
- **5 个冻结规格文件：** 审查期间未改动（`SPEC_MANIFEST.json` 校验由主控在各任务验收时执行；本审查未重算其 SHA，但未发现任何任务改动规格的记录）。
- **审查结论：** 2 条 P1 未解决，T012 验收标准“0 未解决 P0/P1”**未达成**。请主控为 P1-1 与 P1-2 另开修复任务；修复完成后须对这两处复审（建议复审时重跑本报告 §1.2 的全量命令 + P1 对应的新增回归测试），再进入 T013。
