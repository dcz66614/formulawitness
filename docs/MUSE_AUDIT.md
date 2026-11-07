# P014 公式试车台 FormulaWitness — Muse 最终证据审计报告

- **任务：** P014-T014（Muse 最终证据审计与终审交接）
- **审计者：** Muse（T014 独立会话；只审计，不写业务代码，不代替 GPT 终审）
- **审计时间：** 2026-11-06 19:11–19:20 UTC
- **工作目录：** `~/workspace/p014-formulawitness/`
- **审计对象版本：** 冻结快照 A（T013 打包，`release/source.zip`，SHA-256 见 §2）
- **产出：** 本文件 `docs/MUSE_AUDIT.md`、`docs/HANDOFF.md`、`handoffs/P014-T014.md`（三份文件均写于快照 A 冻结之后，**不在** source.zip 内，随快照 A 一并提交终审，见 §6）

## 0. 审计结论（先说）

**通过，无阻塞项。** 全部 13 条功能需求与 9 项 §8.2 机器验收门槛均有真实运行证据；T012 的 2 条 P1 已修复并经独立复审证实；T013 发布包内容经审计者逐项核对无误（哈希、清单、审查包、干净重建记录）。**可提交 GPT 终审。**

| 类别 | 数量 | 说明 |
|---|---:|---|
| 阻塞项（P0/P1 未解决） | 0 | T012 的 2 条 P1 均已修复并复审通过（见 §4） |
| 审计发现（P2 观察项） | 1 | OBS-T014-01：`SHA256SUMS.txt` 裸文件名写法不便一键核对（内容无误，见 §5）；不阻塞 |
| 诚实限制 | 3 | Windows NOT_TESTED；USER_VALUE_NOT_MEASURED；51 个未安装可选平台包许可取自锁文件元数据（见 §7） |
| 未完成事项 | 1 | Drive 归档与回读记录待主控在 T014 之后执行（见 §6）；不属于 T014 的审计范围 |

**审计者亲自重跑的证据（非引用他人结果）：** `npm run typecheck` exit 0；`npm test` **432/432**（15 个测试文件）；`npm run test:golden` **49/49**；`npm run test:e2e` **15/15**（37.7s）；`npm run build` exit 0；P95 计时自跑两次 **353.3ms / 391.9ms**（门槛 ≤1500ms）；冻结规格 **5/5 OK**；source.zip / dist.zip / SHA256SUMS 9 条目 / zip–manifest 三方比对全部核对无误（见 §2、§3）。

---

## 1. 审计方法

### 1.1 读过的文件（全部，不是只看文件名）

- 规格：`~/workspace/P014_PROJECT_BOOK.md` 1.0.0 全文、`~/workspace/P014_IMPLEMENTATION_PLAN.md` 全文、`SPEC_MANIFEST.json`。
- 审查：`docs/reviews/INDEPENDENT_REVIEW.md` 全文（T012，结论不通过（有条件），0 P0 / 2 P1 / 11 P2）、`docs/reviews/INDEPENDENT_REVIEW_REREVIEW.md` 全文（复审，结论通过，0 P0 / 0 P1）。
- 决策：`docs/DECISIONS.md` 全文（D-001～D-006）。
- 打包：`handoffs/P014-T013.md` 全文、`release/RELEASE_METADATA.json`、`release/SOURCE_MANIFEST.csv`（85 行）、`release/SHA256SUMS.txt`（9 条目）、`evidence/REVIEW_INDEX.md`。
- 源码结构：`src/` 24 个文件、`tests/` 15 个单元/golden 测试文件 + 4 个 E2E spec 的清单与关键计数（见 §3.2）；未逐行重读全部 5,801 行源码——代码正确性以 T012 独立审查 + 复审 + 本审计的全量命令重跑为据（见 §1.3 的分工说明）。

### 1.2 审计者亲自运行的命令（非引用他人结果）

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | exit 0（`tsc --noEmit`） |
| `npm test` | **432/432 通过，15 个测试文件** |
| `npm run test:golden` | **49/49 通过**（48 逐例 + 1 结构检查） |
| `npm run test:e2e` | **15/15 通过**（37.7s，真实浏览器 + 真实 Worker） |
| `npm run build` | exit 0（5.32s；Worker chunk 819.31 kB、主 JS 271.23 kB、CSS 2.58 kB） |
| P95 计时（`tests/perf/p95-timing.ts`，审计者自跑两次，64 mutants × 12 cases） | 第 1 次 **mean 243.6ms、P95 353.3ms、pass=true**；第 2 次 **mean 247.9ms、P95 391.9ms、pass=true**（门槛 ≤1500ms；与复审者 400.2ms、T012 审查者 397.3ms 同量级） |
| 冻结规格校验（`SPEC_MANIFEST.json`） | **5/5 OK**（PROJECT_BOOK.md/.docx、IMPLEMENTATION_PLAN.md/.docx、IDEATION_REPORT.md） |
| source.zip / dist.zip SHA-256 | 与 T013 交接与 `RELEASE_METADATA.json` 一致（见 §2） |
| SHA256SUMS.txt 9 条目逐目录核对 | **9/9 OK**（见 §2.3；其中 5 条 REVIEW 文件须从 `evidence/` 核对，见 OBS-T014-01） |
| zip 条目 vs SOURCE_MANIFEST.csv vs 工作树三方比对 | **85/85 一致，0 处哈希不符**（见 §2.4） |

### 1.3 分工说明（哪些结论是本审计亲自验证的，哪些是引用的）

- **本审计亲自验证：** 全量验收命令（上表）、P95 计时两次、冻结规格哈希、发布包全部哈希与清单比对、快照 A 的文件覆盖（§2）、P2-3 披露文案与版本号落位（§2.5）。
- **引用 T012 独立审查的结论（审查者亲自重跑过，见其报告 §1.2）：** 各模块逐行审查结论（§4 的模块表）、§6.2 状态文案逐条比对、许可证全集审计（142 个包）、FR03 三层一致、FR11 离线 grep、Golden 期望值的抽查（FW-D05、P95 基准值 118）。
- **引用复审的结论（复审者亲自验证过，见其报告 §1.2–§1.3）：** P1-1 与 P1-2 的修复复核（代码复核 + 自写探针 + 新增回归测试单跑）。
- **引用 T013 的结论（审计者已逐项复核哈希与清单，见 §2）：** 干净目录重建（`/tmp/p014-clean`，`npm ci` + 全量命令通过，dist 逐字节一致）与确定性打包（两次运行 source.zip SHA 相同）。`/tmp/p014-clean` 目录本身未在本审计中重建（VM 重启即清空；元数据已记录于 `RELEASE_METADATA.json` 的 `cleanRoom` 字段）。

---

## 2. 发布包核对（快照 A）

### 2.1 身份

| 项 | 值 |
|---|---|
| 快照 | A |
| 规格版本 | 1.0.0 |
| 应用版本 | 1.0.0（`package.json`，T013 由 `0.1.0-skeleton` 改为 `1.0.0`，见 §2.5） |
| source.zip | 85 个文件，532,763 字节，SHA-256 `1e4b349a61e4388066cb1a9216b5bee36a94249a43fc5bc09ab556d14f1b8189` |
| dist.zip | 4 个文件，269,821 字节，SHA-256 `263746cbfef5e8be187c893870baf8372d602a2b35f4bb0b8e58a3ead6a7fb8e` |
| 整树指纹 | `9d158ba1758cee44ee3b7bc29d08dcba624ff49715a30001b9ae58593f5f0f1a` |
| 生成时间（UTC） | 2026-11-06T19:07:55.941Z（`RELEASE_METADATA.json`） |
| 环境 | Node v24.22.1、npm 10.9.4、Linux htch-runtime 7.0.0-43-generic x86_64 |

### 2.2 版本控制说明（“commit/hash” 验收项的如实回答）

- **本工作区无 Git 仓库**（`~/workspace/p014-formulawitness/` 下无 `.git`；`evidence/REVIEW_INDEX.md` 亦注明“本仓库无 Git，文件取自工作树”）。因此**不存在 git commit 哈希**；文件身份以 SHA-256 为准：整树指纹（上表）、`release/SOURCE_MANIFEST.csv` 的逐文件 SHA-256、source.zip / dist.zip 的 SHA-256（`release/SHA256SUMS.txt`）。
- T001–T014 的任务交接文件（`handoffs/` 15 份，含 DEFECT-001 修复交接）是过程记录的载体；其中 `handoffs/P014-T013.md` 写于打包之后，不在快照 A 清单内（与 P013 惯例一致）；本审计的三份产出（`docs/MUSE_AUDIT.md`、`docs/HANDOFF.md`、`handoffs/P014-T014.md`）同样写于快照 A 冻结之后，**不在** source.zip 内，随快照 A 一并提交（见 §6）。

### 2.3 SHA256SUMS.txt 核对（审计者亲自核对）

`release/SHA256SUMS.txt` 共 9 个条目，审计者逐目录核对 **9/9 OK**：

| 条目 | 位置 | 核对结果 |
|---|---|---|
| RELEASE_METADATA.json | `release/` | OK |
| SOURCE_MANIFEST.csv | `release/` | OK |
| dist.zip | `release/` | OK |
| source.zip | `release/` | OK |
| REVIEW_INDEX.md | `evidence/` | OK |
| REVIEW_PACK_01.md | `evidence/` | OK |
| REVIEW_PACK_02.md | `evidence/` | OK |
| REVIEW_PACK_03.md | `evidence/` | OK |
| REVIEW_PACK_04.md | `evidence/` | OK |

### 2.4 zip–manifest–工作树三方比对（审计者亲自比对）

- zip 条目 85 个 = `SOURCE_MANIFEST.csv` 85 行；`zip − manifest` 与 `manifest − zip` 均为空集。
- 85 个文件的 zip 内哈希与清单逐项比对：**0 处不符**。
- 覆盖：根目录 18、docs 6、handoffs 14、scripts 1、src 24、tests 22，共 85 个文件（T013 交接 §1.4 的口径；审计者复核 zip 清单一致）。
- 快照 A 内含：`LICENSE`（GPLv3 全文，35,149 字节）、`THIRD_PARTY_NOTICES.md`、`package-lock.json`、5 份冻结规格、`P014_SPEC_BUNDLE.zip`、`docs/DECISIONS.md`、两份审查报告（`INDEPENDENT_REVIEW.md`、`INDEPENDENT_REVIEW_REREVIEW.md`）、14 份交接文件。

### 2.5 T013 两处允许改动的落位核对（审计者亲自核对）

| 改动 | 核对结果 |
|---|---|
| `package.json` 版本号 → `1.0.0` | 工作树 `package.json` 为 `"1.0.0"`；zip 内 `package.json` 同样为 1.0.0（T013 三方比对已确认；审计者复核工作树值） |
| P2-3 披露文案（`standardLimitations()` 第 4 条） | `src/core/mutation-runner.ts:199` 存在该行：“引擎已知语义差异：含 { error: "#NULL!" } 的输入格在引擎内退化为字符串 "#NULL!"；字符串内的 "" 转义可通过校验、但引擎求值返回 #ERROR!。”仅文案一行，未改求值逻辑（T012 复审与 T013 均已确认范围） |

### 2.6 审查包核对

- `evidence/REVIEW_INDEX.md`：基线标签 A；4 批、85 个文件、共 1,049,034 字节；各分批 SHA-256 与 `SHA256SUMS.txt` 一致（审计者 §2.3 已核对）。
- `evidence/REVIEW_PACK_01–04.md`：25 / 25 / 25 / 10 个文件；82 个文本文件全文、3 个二进制文件只列哈希（2 个 .docx + `P014_SPEC_BUNDLE.zip`）；T013 自校验 0 处不符（审计者未逐字重做全文比对——85 个文件的全文子串比对已由 T013 执行并记录；审计者复核了分批哈希与文件数一致）。
- `docs/MUSE_AUDIT.md`、`docs/HANDOFF.md`、`handoffs/P014-T014.md` 不在审查包内（写于快照 A 之后）；终审提交时作为独立文件一并提供（见 §6）。

### 2.7 dist.zip 核对

- 4 个文件：`index.html`（418 B）、`assets/formula.worker-Cqr5fVM5.js`（819,495 B）、`assets/index-BLnkWfqO.js`（271,234 B）、`assets/index-DBNbVIgJ.css`（2,580 B）；与审计者自跑 `npm run build` 的输出量级一致（主 JS 271.23 kB、CSS 2.58 kB、Worker chunk 819.31 kB）。
- T013 的干净重建记录：`/tmp/p014-clean` 中 `npm ci` 成功，全量命令通过（432/432、49/49、15/15），工作树 dist 与干净目录 dist 逐字节一致（`RELEASE_METADATA.json` 的 `cleanRoom.distByteIdentical: true`）。

---

## 3. 需求–测试–证据矩阵

### 3.1 功能需求 FR01–FR13（项目书 §4）

| ID | 需求（项目书 §4） | 实现 | 测试 | 证据 | 审计结论 |
|---|---|---|---|---|---|
| FR01 | 公式输入与语法校验：支持公式可解析；不支持语法明确拒绝 | `src/core/formula-policy.ts`、`src/ui/FormulaEditor.tsx` | `tests/unit/formula-policy.test.ts` | T012 §4 通过；T003 交接 | ✅ 通过 |
| FR02 | 小型表格输入：TSV 粘贴/手工录入，最多 200×20 | `src/core/validate.ts`、`src/ui/GridEditor.tsx` | `tests/unit/validate.test.ts` | T012 §4 通过；T002 交接 | ✅ 通过 |
| FR03 | 用户期望结果输入：每个案例必须有期望值；空缺不得执行评分 | `src/ui/CaseEditor.tsx`、`src/ui/runInput.ts` | `tests/unit/validate.test.ts`、`tests/unit/ui-helpers.test.ts` | T012 §6.5：`canRun` 门禁 + `buildRunPayload` 二次校验 + `validateRunInput` 三层一致 ✅ | ✅ 通过 |
| FR04 | 原公式执行：每例显示 actual/expected/状态 | `src/core/compare.ts`、`src/engine/hyperformula.ts` | `tests/unit/baseline.test.ts`、`tests/golden/golden.test.ts` | T012 §4 通过；审计者自跑 golden 49/49 | ✅ 通过 |
| FR05 | 原公式基线门禁：任一案例失败即 `BASELINE_FAILED`，不显示 mutation score | `src/core/mutation-runner.ts` | `tests/unit/mutation-runner.test.ts`、`tests/unit/baseline.test.ts` | T012 §4 通过；不变量 1（见 §3.3） | ✅ 通过 |
| FR06 | 变异体生成：受限算子变异体，含稳定 ID 与解释 | `src/core/mutators.ts` | `tests/unit/mutators.test.ts`（54 次 `generateMutants(` 调用，12 个 describe 块；M01 12 / M02 10 / M03 10 / M04 10 / M05 8 / M06 21 / M07 18 次提及） | T012 §4 通过；T005 交接 | ✅ 通过 |
| FR07 | 变异体执行：对每个变异体运行相同测试集合并分类结果 | `src/core/mutation-runner.ts` | `tests/unit/mutation-runner.test.ts` | T012 §4 通过；五类分类完备，score 手工 oracle 一致 | ✅ 通过 |
| FR08 | 杀死见证：对 KILLED 显示触发样例与结果差异 | `src/ui/WitnessPanel.tsx` | `tests/e2e/ui.spec.ts` | T012 §4 通过；T009 截图 `evidence/T009-baseline-fail.png`、`evidence/T009-mutant-detail.png` | ✅ 通过 |
| FR09 | 存活变异提示：指出尚未区分的变异类别，不自动编造期望值 | `src/ui/WitnessPanel.tsx`、`src/ui/statusTexts.ts` | `tests/e2e/ui.spec.ts` | T012 §4 通过 | ✅ 通过 |
| FR10 | JSON/Markdown 导出：显式导出、版本化 schema、隐私提醒 | `src/core/report.ts` | `tests/unit/report.test.ts`、`tests/unit/report-export.test.ts`、`tests/e2e/export.spec.ts`（5 条） | T012 §4 通过；T010 交接 | ✅ 通过 |
| FR11 | 离线与隐私：无外部网络请求；无遥测；不写 localStorage | 全源码（grep） | `tests/e2e/offline.spec.ts`（2 条：网络拦截 0 外部请求、断网重跑） | T012 §6.5：源码 grep 无 localStorage / sessionStorage / fetch / XMLHttpRequest / sendBeacon / WebSocket / 外部 URL；`index.html` 无外部资源 ✅ | ✅ 通过 |
| FR12 | 清空与取消：取消后迟到结果不更新 UI；清空后不再引用旧输入 | `src/ui/clearTrial.ts`、`src/worker/worker-client.ts`、`src/ui/App.tsx` | `tests/unit/clear-trial.test.ts`、`tests/unit/worker.test.ts`、`tests/e2e/worker.spec.ts`（2 条） | T012 §6.5 ✅；P1-1 修复后“改输入旧报告失效”经复审证实（见 §4） | ✅ 通过 |
| FR13 | 中文可访问界面：键盘操作、明确文本状态、不仅靠颜色传达结果 | `src/ui/statusTexts.ts` 等全部 UI | `tests/e2e/ui.spec.ts`（6 条） | T012 §6.3：8 条状态文案与项目书 §6.2 原文一字不改，逐条比对通过；§6.5：原生控件、role 文本、不只靠颜色 ✅（屏幕阅读器未实测，见 §7） | ✅ 通过 |

### 3.2 §8.2 机器验收门槛（项目书 §8.2）

| 指标 | 门槛 | 审计者实测 / 复核结果 | 结论 |
|---|---|---|---|
| Golden cases | 48/48 | 审计者自跑 `npm run test:golden` **49/49**（48 逐例 + 1 结构检查）；`tests/golden/GOLDEN_FORMULAS.json` 经审计者清点 **48 例**（FW-A…FW-F 各 8 例） | ✅ 通过 |
| 变异算子 | M01–M07 每类至少 3 个可用 fixture | 审计者清点 `tests/unit/mutators.test.ts`：12 个 describe 块，54 次 `generateMutants(` 调用，M01–M07 均有独立 describe 块与多公式覆盖；T012 审查确认各算子均满足 ≥3 fixture（T012 §6.4） | ✅ 通过 |
| 基线门禁 | 100% | T012 §6.4 ✅；审计者自跑全部测试 432/432 含基线门禁断言 | ✅ 通过 |
| 变异分类 | 100% | T012 §6.4 ✅（每个生成变异体均落入五类之一） | ✅ 通过 |
| 见证可追溯 | 100% KILLED | T012 §6.4 ✅（每个 KILLED 都有 caseId 和 actual/expected） | ✅ 通过 |
| mutation score 计算 | 100% | T012 §6.4 ✅（三组手工 oracle 与手算一致；`report.ts` 不舍入、分母为 0 返回 null、基线未通过时 score 强制 null） | ✅ 通过 |
| 性能目标 | 64 mutants × 12 cases P95 ≤ 1.5s | 审计者自跑两次：**P95 353.3ms / 391.9ms，pass=true**（`evidence/test-logs/p95-T014-audit.json`）；与复审 400.2ms、T012 审查 397.3ms 同量级 | ✅ 通过 |
| 离线 | 0 外部请求 | T012 §6.4 ✅（源码 grep + E2E 网络拦截与断网测试）；审计者自跑 E2E 15/15 含 offline.spec.ts 2 条 | ✅ 通过 |
| UI E2E | ≥12 条 | 审计者自跑 **15/15**（`tests/e2e/` 4 个 spec：export 5、offline 2、ui 6、worker 2） | ✅ 通过 |

### 3.3 §7.2 关键不变量（实施计划 §7.2）

| 不变量 | 状态 | 证据 |
|---|---|---|
| 1. baseline 不通过 → `mutationScore === null` | ✅ 满足 | T012 §4（mutation-runner 通过）；审计者全量测试通过 |
| 2. `KILLED` 必须至少有一个 caseId，且 actual != expected | ✅ 满足 | T012 §4；runner 测试 |
| 3. `SURVIVED` 不得描述成“公式正确” | ✅ 满足 | T012 §4；状态文案逐条比对 |
| 4. `INVALID/TIMEOUT/EQUIVALENT_SUSPECTED` 不进入 score 分母 | ✅ 满足 | T012 §4；score oracle |
| 5. 同一输入必须确定性输出 | ✅ 满足 | T012 §4（两次运行 JSON 逐字节相同，有测试钉死） |
| 6. 用户改公式/样本/Expected 后，旧报告失效 | ✅ 满足（P1-1 修复后） | 见 §4：复审证实 |
| 7. 取消旧 job 后，迟到结果不得覆盖新 job | ✅ 满足 | T012 §4（worker-client 通过）；E2E worker.spec.ts |
| 8. 不支持语法拒绝执行，不得将其显示为 PASS | ✅ 满足 | T012 §4（formula-policy 通过） |

### 3.4 支持范围与算法（项目书 §5.1 / §5.3 / §5.4）

| 检查项 | 结论 | 证据 |
|---|---|---|
| 13 个函数（SUM、AVERAGE、COUNT、COUNTA、IF、AND、OR、SUMIF、COUNTIF、ROUND、MIN、MAX、ABS） | ✅ 全部真实求值通过 | T012 §6.1 |
| 运算符 + - * / ^；比较 = <> > >= < <= | ✅ | T012 §6.1 |
| A1 引用、矩形范围、相对/绝对引用 | ✅ | T012 §6.1 |
| 易变函数、跨表/外部/结构化引用、动态数组、宏全部拒绝（码与 span 均有测试断言） | ✅ | T012 §6.1 |
| M01–M07 定义逐算子对照实现与 fixture | ✅ | T012 §6.2 |
| M06 仅 ≥2 个不同 formulaCell 时启用，否则 INVALID | ✅ | T012 §6.2（生成器 + runner 两层实现） |
| 评分公式 K/(K+S)×100%、INVALID/TIMEOUT/EQUIVALENT_SUSPECTED 不进分母、只展示计数不只展示百分比 | ✅ | T012 §6.2（三组手工 oracle 与手算一致） |
| 表格 ≤200×20、案例 1–30、变异体 ≤64、容差 1e-9、默认 formulaCell C2 | ✅ 常量冻结 + 校验测试覆盖 | T012 §6.2 |
| Worker 协议 revision/jobId、迟到丢弃、取消终止重建 | ✅ | T012 §6.2 |
| `exportReport(report, format): Blob`（JSON/Markdown、schemaVersion、隐私提醒） | ✅ | T012 §6.2 |

---

## 4. T012 审查与复审的审计确认

### 4.1 T012 审查（`docs/reviews/INDEPENDENT_REVIEW.md`，2026-11-06 18:42–19:00 UTC）

- 结论：**不通过（有条件）**，0 P0 / **2 P1** / 11 P2。审查者亲自重跑全量命令（429/429、golden 49/49、E2E 14/14、build exit 0、P95 自跑 397.3ms），逐文件读完源码 5,801 行，许可证无冲突。
- P1-1：改公式/样本/期望后旧报告继续显示为当前结果，违反实施计划 §7.2 不变量 6。
- P1-2：`HyperFormulaEngine` 同一实例多次求值读到旧公式残留（审查者探针复现：`=$C$2 @D2` → 103，全新实例对照 → null）。

### 4.2 两处 P1 修复与复审（`docs/reviews/INDEPENDENT_REVIEW_REREVIEW.md`，2026-11-06 19:00–19:10 UTC）

- 结论：**通过。2 条 P1 均已修复并经独立复核证实；未发现新的 P0/P1。可进入 T013。**
- P1-1 修复（`handoffs/P014-T012-FIX-P1-1.md`）：`App.tsx` 新增 `invalidateReport()`，三处编辑回调改走带失效的 handler，新增 E2E 1 条；复审者单跑新增 E2E **1/1 通过**，代码复核确认运行中编辑器禁用、不会误触失效。
- P1-2 修复（`handoffs/P014-T012-FIX-P1-2.md`）：选三选一中的 (a)，`evaluate()` 求值前恢复上一个公式格；新增 3 个对照测试；T003 交接 §9 指引已修正；复审者自写探针 3 个场景全部通过（原复现 → null；恢复为原始值 → 30；6 步往返逐项对照 6/6）。
- 复审者亲自重跑全量命令：typecheck exit 0；432/432；golden 49/49；E2E 15/15；build exit 0；P95 自跑 400.2ms；冻结规格 5/5 OK。
- **审计者确认：** 本审计自跑的全量命令结果（432/432、49/49、15/15、build exit 0、P95 353.3/391.9ms）与复审者结果一致；两处修复的回归测试均在 432/432 与 15/15 内通过；冻结规格 5/5 OK。无未解决 P0/P1。

### 4.3 P2 状态（T012 的 11 条，复审沿用）

| P2 | 内容 | 状态 |
|---|---|---|
| P2-1 | `validateFormula` 平行 union，与计划 §2.3 字面签名不一致 | **接受为有记录的偏离**，已登记 `docs/DECISIONS.md` D-001 |
| P2-2 | 引擎 SPILL / LIC 无冻结码，按 `#ERROR!` 计 | **接受**，已登记 D-002 |
| P2-3 | `#NULL!` 与 `""` 引擎语义差异未向用户披露 | **接受为已知限制，已披露**：T013 在 `standardLimitations()` 补第 4 条文案，已登记 D-003；审计者核对文案已落位（§2.5） |
| P2-4 | 无进行中任务时 Worker 报错留死 Worker | 已知项，不修复，登记 D-006 |
| P2-5 | M06 合成 INVALID 去重按公式而非 id | 已知项，不修复，登记 D-006 |
| P2-6 | CaseEditor 同 id 的 React key 冲突 | 已知项，不修复，登记 D-006 |
| P2-7 | `parseCellValue` 把 0x/0b 文本解析为数字 | 已知项，不修复，登记 D-006 |
| P2-8 | E2E 取消测试依赖重负载时间窗口 | 已知项，不修复，登记 D-006 |
| P2-9 | 版本号与布局文面漂移 | **已处理**：版本号改为 1.0.0、布局勘误登记 D-004 |
| P2-10 | §7.1“40 个 mutation fixtures”口径未完全达成 | 观察项，不阻塞：§8.2 硬门槛每类 ≥3 已满足；登记 D-006 |
| P2-11 | GridEditor TSV 文本框在单元格编辑后不同步 | 已知项，不修复，登记 D-006 |

D-005 另登记 T012 对 T003–T008 全部 14 项遗留决策的裁决（全部接受），供终审核对。

---

## 5. 审计发现

### OBS-T014-01（P2 观察项，不阻塞）：`release/SHA256SUMS.txt` 的条目用裸文件名，混列两个目录的文件

- **事实：** `SHA256SUMS.txt` 的 9 个条目均用裸文件名（无目录前缀），其中 4 个文件在 `release/`（RELEASE_METADATA.json、SOURCE_MANIFEST.csv、dist.zip、source.zip），5 个文件在 `evidence/`（REVIEW_INDEX.md、REVIEW_PACK_01–04.md）。从单一目录执行 `sha256sum -c SHA256SUMS.txt` 无法一次全部通过（审计者复现：从 `release/` 执行时 5 条 REVIEW 文件报 `No such file or directory`；从工作树根执行时 9 条全部报无法读取）。
- **内容核对：** 审计者按正确目录逐项核对，**9/9 哈希全部与文件一致**（§2.3）。内容无误，只是清单路径写法不便一键核对。
- **影响：** GPT 终审或复核者若直接 `sha256sum -c` 会看到失败行，可能误判为哈希不符；须按目录分两次核对，或在提交说明中写明核对方法（`docs/HANDOFF.md` §3 已写明）。
- **处置：** 不阻塞终审；不由 T014 修复（修改清单文件会改变快照 A 的 `RELEASE_METADATA.json` 哈希链——`SHA256SUMS.txt` 本身被 `RELEASE_METADATA.json` 的生成流程引用，且清单文件不在 source.zip 内，改动须由主控另行决定是否重发快照）。记为 P2 观察项，供终审知悉。

---

## 6. 终审提交清单与未完成事项

### 6.1 提交给 GPT 终审的文件（详见 `docs/HANDOFF.md`）

快照 A 文件（`release/` + `evidence/`）与 T014 产出的三份文件（`docs/MUSE_AUDIT.md`、`docs/HANDOFF.md`、`handoffs/P014-T014.md`）一并提交；其中后三份不在 source.zip 内。

### 6.2 未完成事项（T014 之后由主控执行，不属于本审计的阻塞项）

1. **Drive 归档与回读记录（待主控执行）：** 按工厂规则，先归档到 Drive（`agent project auto/P014-formulawitness/`），再发起 GPT 终审；归档后须做 Drive 回读验证（下载回文件并比对 SHA-256），回读记录由主控补记。本审计未执行 Drive 操作——T014 的验收项“Drive 回读记录”因此标记为**待主控补记**，不是本审计的遗漏。
2. **GitHub 上传：** 须 Sam 批准后才可上传；等待批准期间不停止其他工作（工厂规则）。本次审计不涉及 GitHub。
3. **OBS-T014-01 的后续处置：** 由主控决定是否在终审前重发清单或仅作说明（见 §5）。

---

## 7. 诚实限制（终审须保留，不得淡化）

1. **Windows NOT_TESTED。** 全部测试与计时均在 Linux VM（Node v24.22.1）上运行；Windows 平台未测试（与 T001–T011 一致）。
2. **USER_VALUE_NOT_MEASURED。** 0 名真人参与者；用户价值、录入时间、可用性均未测量（立项诚实限制；频率/强度假设每周 2–4 次、强度 4/5 未经访谈验证，不得当作市场事实）。
3. **51 个未安装可选平台包的许可取自锁文件元数据。** T012 许可证审计只核对了锁文件与已安装包的 license 字段；51 个未安装的可选平台包（esbuild/rollup 的非 linux-x64 变体）以锁文件元数据为准；若后续在其他平台安装或升级依赖，须重新审计。
4. **Golden 期望值未由 T012 全面独立重推导。** T012 只抽查了 FW-D05 与 P95 场景基准值 118；48 例的逐项重推导是 T004 独立会话的工作，本审计不重复声称。
5. **屏幕阅读器未实测。** FR13 的键盘/文本/颜色结论来自代码与 E2E 检查，未做屏幕阅读器实测（T012 §6.5 已注明）。
6. **P95 计时只适用于冻结小规模样例与普通 CPU。** 不承诺大型工作簿或生产级 Excel 性能（项目书 §8.2 已注明）。
7. **许可证条件：** 分发时须遵守 GPL-3.0 义务（提供源码、保留许可声明与第三方声明）；发布包已含 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与完整源码及锁文件（T012 §5、复审 §6 要求）。

---

## 8. 审计记录

- **审计者未改动任何源代码、测试、配置与冻结规格文件。** 本次任务的新增文件只有三份：`docs/MUSE_AUDIT.md`（本文件）、`docs/HANDOFF.md`、`handoffs/P014-T014.md`，以及审计证据 `evidence/test-logs/p95-T014-audit.json`（P95 第二次自跑的 JSON 输出）。P95 计时的 esbuild 产物写在 `/tmp`（`/tmp/p014-t014-p95.mjs`、`/tmp/p014-t014-p95-full.txt`），未写入项目树。
- **复跑命令与结果：** 见 §1.2（typecheck exit 0；测试 432/432；golden 49/49；E2E 15/15；build exit 0；P95 自跑 353.3ms / 391.9ms）。
- **5 个冻结规格文件：** 审计期间未改动（`SPEC_MANIFEST.json` 校验 5/5 OK）。
- **审计结论：** 无阻塞项，可提交 GPT 终审。终审仍是唯一终止门禁；本审计不代替 GPT 终审，GPT 须以 `FINAL_VERDICT: PASS` 为准。
