# P014 公式试车台 FormulaWitness — T012 复审报告（针对 2 条 P1 修复）

- **任务：** P014-T012 复审（T012 审查报告 §8 要求的修复后复审）
- **复审者：** 独立复审会话（与 T001–T011、DEFECT-001 修复、T012 审查、两处 P1 修复的施工会话均不同；只复审，不改代码）
- **复审时间：** 2026-11-06 19:00–19:10 UTC
- **工作目录：** `~/workspace/p014-formulawitness/`
- **复审对象版本：** T012 审查之后 + P1-1 与 P1-2 修复（测试 432 个、E2E 15 条）
- **产出：** 本文件 `docs/reviews/INDEPENDENT_REVIEW_REREVIEW.md`

## 0. 结论（先说）

**通过：2 条 P1 均已修复并经独立复核证实；未发现新的 P0/P1。可进入 T013。**

| 严重度 | 数量 | 说明 |
|---|---:|---|
| P0 | 0 | 无 |
| P1 | 0 | P1-1、P1-2 均已修复（见 §2、§3） |
| P2 | 11 | 沿用 T012 审查的 11 条 P2（见 §5）；其中 P2-1/P2-2 的“接受为有记录的偏离”尚未登记到独立的 T013/T014 决策记录文件，须由 T013 登记（见 §5.1） |

**复审者亲自复跑的证据（非引用他人结果）：** typecheck exit 0；`npm test` **432/432**（15 个测试文件）；`npm run test:golden` **49/49**；`npm run test:e2e` **15/15**（36.5s，真实浏览器 + 真实 Worker）；`npm run build` exit 0；P95 自跑 **mean 225.7ms、P95 400.2ms、pass=true**（门槛 ≤1500ms）。P1-1 新增 E2E 单跑 **1/1 通过**；P1-2 复审者自写探针 3 个场景全部通过（见 §3）。

---

## 1. 复审方法与亲自复跑的证据

### 1.1 读过的文件

- 审查报告：`docs/reviews/INDEPENDENT_REVIEW.md` 全文（§2 的 P1-1/P1-2、§8 的复审要求）。
- 修复交接：`handoffs/P014-T012-FIX-P1-1.md`、`handoffs/P014-T012-FIX-P1-2.md` 全文。
- 修复后的源码（逐行读完修复相关部分）：`src/ui/App.tsx`（`invalidateReport` 与三处 handler、JSX 绑定）、`src/engine/hyperformula.ts`（`HyperFormulaEngine.evaluate` 的恢复逻辑，与 `EvaluationSession` 对照）、`src/ui/FormulaEditor.tsx` / `GridEditor.tsx` / `CaseEditor.tsx`（disabled 透传）、`tests/e2e/ui.spec.ts:184`（新增 P1-1 回归测试）、`tests/unit/hyperformula.test.ts`（新增 3 个 P1-2 对照测试）、`handoffs/P014-T003.md` §9（修正后的指引）。

### 1.2 复审者亲自运行的命令（非引用他人结果）

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | exit 0（`tsc --noEmit`） |
| `npm test` | **432/432 通过，15 个测试文件** |
| `npm run test:golden` | **49/49 通过**（48 逐例 + 1 结构检查） |
| `npm run test:e2e` | **15/15 通过**（36.5s） |
| P1-1 新增 E2E 单跑 | `npx playwright test tests/e2e/ui.spec.ts -g "改输入后旧报告失效"`：**1/1 通过**（5.5s） |
| `npm run build` | exit 0（4.91s） |
| P95 计时（`tests/perf/p95-timing.ts`，复审者自跑） | **mean 225.7ms、P95 400.2ms、max 421.3ms、pass=true**（门槛 1500ms；与审查者自跑 397.3ms、修复方两次运行 306.7/395.0ms 一致量级） |
| 冻结规格校验（`SPEC_MANIFEST.json`） | **5/5 OK**（PROJECT_BOOK.md/.docx、IMPLEMENTATION_PLAN.md/.docx、IDEATION_REPORT.md） |

### 1.3 复审者自写的探针（/tmp，不动项目树）

- **P1-2 探针** `/tmp/t012-rereview-p12.mts`（esbuild 打包后 node 运行）：3 个场景，见 §3。
- 未另写 P1-1 探针：P1-1 是 UI 状态机问题，已通过读源码（§2.1）+ 新增 E2E 单跑（§2.2）复核；另抽查了三个编辑器的 disabled 透传。

---

## 2. P1-1 复核：改输入后旧报告失效 ✅ 已修复

### 2.1 代码复核（读源码确认）

- `src/ui/App.tsx` 新增 `invalidateReport()`：置空 `report` / `reportMutants` / `reportCases` / `baselineProgress` / `baselineEngineVersion` / `inputIssues` / `pendingExport`，`runState` 回到 `"idle"`，`runMessage` 清空。见证区随即回到“尚未运行”，状态栏回到“就绪”。与审查报告要求的“把 `report`/`reportMutants`/`reportCases` 置空并把运行状态回到 idle”一致。
- 三处输入回调全部改走带失效的 handler（`handleFormulaChange` / `handleGridChange` / `handleDraftsChange`），JSX 中不再有 `onFormulaChange={setFormula}` 这类直连 setter 的写法（`App.tsx:377,382,387`）。`loadPreset` 先调 `invalidateReport()` 再填预置值；`clearTrial` 本就置空报告。
- 守卫正确：handler 只在 `report !== null || runState !== "idle"` 时才调用 `invalidateReport()`，无报告且已是 idle 时不重复重置（“已加载示例”等提示得以保留）。
- 运行中不会误触失效，已确认：三个编辑器均把 `disabled={runState === "running"}` 透传到全部输入控件与操作按钮（`FormulaEditor.tsx:40`、`GridEditor.tsx:93,96,99,102,130,147,152,158`、`CaseEditor.tsx:111,123,143,160,177,194,229,243,256,262,274`）；操作栏的“加载示例”“清空试车”按钮运行中同样禁用。因此输入回调不可能在运行中触发。
- 附带清理合理：`inputIssues` 描述的是旧输入的校验问题，随旧报告一并清空正确；`pendingExport` 在报告不存在时关闭确认框合理（`confirmExport` 本就有 `report === null` 的守卫）。

### 2.2 新增 E2E 复核（复审者单跑）

- `tests/e2e/ui.spec.ts:184`“改输入后旧报告失效：运行 → 改公式/改期望 → 见证区不再展示旧报告”，复审者单跑：**1/1 通过**（5.5s）。
- 测试覆盖：运行预置示例得 100% 杀死率 → 公式 `>=60` 改 `>60` → 见证区杀死率计数 0、“运行完成，基线通过”计数 0、“尚未运行……”可见、状态栏为“就绪”；公式改回重跑 → 报告重现；期望 c1 由“通过”改“补考” → 旧报告再次消失。
- 样本（Grid）变化未单开 E2E：走同一 `invalidateReport` helper，代码路径与公式/期望完全相同。接受（同一函数、同一守卫，无分支差异）。

### 2.3 结论

P1-1 **已修复**。实施计划 §7.2 不变量 6（“用户改公式/样本/Expected 后，旧报告失效”）现已满足。

---

## 3. P1-2 复核：HyperFormulaEngine 同一实例多次求值残留 ✅ 已修复

### 3.1 代码复核（读源码确认）

- 修复选三选一中的 **(a)**：`HyperFormulaEngine.evaluate()` 在写新公式前，把上一个公式格恢复为构造时表格在该位置的原始值（`loadedRaw[prev.row-1]?.[prev.col-1] ?? null`，超出原表范围则恢复为空白）；与新公式格相同时跳过（下面直接覆盖）。与 `EvaluationSession` 的恢复逻辑同源，语义统一。
- 同源性核对：`EvaluationSession` 从**当前**表格恢复，`HyperFormulaEngine` 从**构造时**表格恢复——两者等价，因为 `HyperFormulaEngine` 的表格在构造后永不变化。正确。
- 边界情况核对：
  - 校验失败 / 地址非法时抛错发生在恢复之前，`lastFormulaCell` 保持原值；下一次成功求值会先恢复旧格——无残留泄漏。
  - 同一格连续求值时跳过恢复（直接覆盖），正确。
  - 恢复写入本身是幂等的（恢复为原始值后再次恢复无变化）。
  - `evaluateFormula`（每次新建实例）未动；`EvaluationSession` 未动。
- T003 交接 §9 指引已修正（`handoffs/P014-T003.md:163`）：写明修复后语义（求值前恢复上一个公式格、超出原表范围恢复为空白、无残留）并指向 `handoffs/P014-T012-FIX-P1-2.md`；批量求值优先用 `EvaluationSession`。原误导性指引已消除。

### 3.2 复审者自写探针（/tmp/t012-rereview-p12.mts，esbuild 打包后 node 运行）

| 场景 | 结果 |
|---|---|
| A：审查报告原复现。网格 `[[1,2,null,null],[3,4,null,null]]`（C2 空白）：同一实例 `=A2+100 @ C2` → 103；随后 `=$C$2 @ D2` → **null**（修复前为 103）；全新实例对照 → null | ✅ 通过 |
| B：上一个公式格恢复为构造时原始值（非空白格）。网格 `[[10,20,30],[40,50,60]]`：`=A2+1 @ C1`（按 C2 基准书写，平移后 `=A1+1`）→ 11；随后 `=$C$1 @ D1` → **30**（原始值；修复前为 11）；全新实例对照 → 30 | ✅ 通过 |
| C：6 步往返序列逐项对照每次新建实例（C2 → D2 → C2 → D3 → D2 → C2，含跨格往返）：同一实例结果与 `evaluateFormula` 逐项一致，6/6 | ✅ 通过 |

### 3.3 新增单元测试复核

- `tests/unit/hyperformula.test.ts` 新增 3 个 P1-2 对照测试（回归场景、恢复为原始值、6 步序列逐项对照），均在本次复审重跑的 432/432 内通过。复审者探针的场景 A/B 与新增测试的断言一致，场景 C 与新增测试的 6 步序列一致——探针与测试互相独立印证（探针是复审者自写，未引用测试代码）。

### 3.4 结论

P1-2 **已修复**。同一实例多次求值现与每次新建实例逐项一致，旧公式残留已消除。

---

## 4. 是否引入新的 P0/P1：未发现

- **P1-1 修复范围：** 只改 `src/ui/App.tsx` 与 `tests/e2e/ui.spec.ts`。`invalidateReport` 的附带清理（`inputIssues`、`pendingExport`）经 §2.1 核对合理；守卫防止无谓重置；运行中编辑器禁用防止误触。全量测试 432/432、E2E 15/15 均通过。未发现新问题。
- **P1-2 修复范围：** 只改 `src/engine/hyperformula.ts`、新增 3 个单元测试、改写 `handoffs/P014-T003.md` §9 一处指引。恢复逻辑经 §3.1 边界核对与 §3.2 三场景探针验证；全量测试 432/432、golden 49/49、E2E 15/15 均通过。未发现新问题。
- 两处修复均未改冻结规格文件（§1.2 校验 5/5 OK）、冻结类型与错误码、package/lock、tsconfig。

---

## 5. P2 状态与遗留事项

### 5.1 P2-1 / P2-2 的“接受为有记录的偏离”登记情况

- T012 审查裁决 P2-1（平行 union）与 P2-2（SPILL/LIC 按 `#ERROR!` 计）为**接受**，条件是“登记到 T013/T014 的决策记录”。
- 复审核查：项目树内**尚无独立的决策记录文件**（无 `docs/DECISIONS.md` 或同类文件；grep 仅在 `docs/reviews/INDEPENDENT_REVIEW.md` 与 `handoffs/P014-T003.md:164` 找到相关记载）。这是预期的——T013 尚未执行，决策记录应在 T013 打包时建立。
- **要求：T013 必须在决策记录中登记 P2-1 与 P2-2 的接受裁决**（含理由：平行类型同形、向冻结 union 加码成本大于收益；SPILL/LIC 不可达 + `unmappedError` 保留），以免 GPT 终审时被当作“未发现的合同违反”。此项不阻塞本次复审通过（登记责任在 T013，不在复审范围）。

### 5.2 其余 P2（沿用 T012 审查结论，不阻塞）

- P2-3（`#NULL!` 与 `""` 语义差异须向用户披露）：机制已接受，披露尚未做。建议 T013 在 `standardLimitations()` 或 FormulaEditor 支持说明中补一句；或在 T013 决策记录中明确接受为“已知限制、暂不披露”。不阻塞复审通过。
- P2-4（无进行中任务时 Worker 报错留死 Worker）、P2-5（M06 合成去重按公式而非 id）、P2-6（CaseEditor 同 id 的 React key 冲突）、P2-7（`parseCellValue` 的 0x/0b 解析）、P2-8（取消测试依赖时间窗口）、P2-9（版本号与布局文面漂移）、P2-10（40 个 mutation fixtures 口径）、P2-11（GridEditor TSV 文本框不同步）：均为 T012 审查已记录的低优先级项，未在本次复审中发现恶化；其中 P2-9 的版本号与布局勘误建议在 T013 打包时统一处理。

### 5.3 未覆盖范围（与 T012 审查一致）

- Windows NOT_TESTED；真人可用性 / 用户价值未测（USER_VALUE_NOT_MEASURED）；Golden 期望值未全面独立重推导（复审者只抽查了探针场景 B 的基准值与 P1-2 测试的期望值）。

---

## 6. 复审结论

**通过。2 条 P1 均已修复并经独立复核证实（代码复核 + 复审者自写探针 + 新增回归测试单跑 + 全量命令重跑），未发现新的 P0/P1。可进入 T013。**

T013 须带走的事项：
1. 在决策记录中登记 P2-1 与 P2-2 的接受裁决（见 §5.1）。
2. 处理 P2-3 的披露（补 limitations 文案，或在决策记录中明确接受为已知限制）。
3. 按 T012 审查 §5 的条件，发布包须含 `LICENSE` + `THIRD_PARTY_NOTICES.md` + 完整源码与锁文件。

## 7. 复审记录

- **复审者未改动任何源代码、测试、配置与冻结规格文件。** 复审探针全部写在 `/tmp`（`/tmp/t012-rereview-p12.mts` 及其 esbuild 产物、`/tmp/t012-rereview-p95.mjs` 及其输出），未写入项目树；`docs/reviews/INDEPENDENT_REVIEW_REREVIEW.md`（本文件）是本次任务的唯一新增文件。
- **复跑命令与结果：** 见 §1.2（typecheck exit 0；测试 432/432；golden 49/49；E2E 15/15；build exit 0；P95 自跑 400.2ms）。
- **5 个冻结规格文件：** 复审期间未改动（`SPEC_MANIFEST.json` 校验 5/5 OK）。
