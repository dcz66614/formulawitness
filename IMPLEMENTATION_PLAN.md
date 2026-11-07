# P014 公式试车台 FormulaWitness｜实施计划书

**PROJECT_ID:** P014  
**SLUG:** `formulawitness`  
**SPEC_VERSION:** 1.0.0  
**状态:** READY_FOR_DISPATCH / NO_CODE_BUILT  
**唯一产品契约:** `PROJECT_BOOK.md` 1.0.0  
**Owner 代理:** Muse（调度、门禁、取证、归档；不写业务代码或测试）

> 本计划中的测试数量、性能阈值和 PASS 均为预设门槛，不是已运行成绩。四份正式规格实体齐备并归档后才能开始 T001。所有编码、修复、独立评审、集成任务均使用全新独立会话；Muse 不直接写业务代码或测试。

## 1. 冻结决策与开工门槛

1. 只做单公式试车：最多 200×20 表格、1–30 测试案例、最多 64 变异体。
2. 函数/运算/引用范围以 `PROJECT_BOOK.md §5.1` 为唯一权威；不支持的语法拒绝，不静默降级。
3. 先验证原式基线；任何 Expected 不匹配均停止变异评分，状态 `BASELINE_FAILED`。
4. 变异算子仅 M01–M07；不得新增函数支持或自动修复公式来“提高通过率”。
5. Mutation Score 只衡量测试案例对当前变异体的敏感度，不代表业务正确率；UI 必须同时展示有效、无效、等价疑似、超时与存活计数。
6. HyperFormula 首选；GPLv3 全项目许可。T001 核查版本、依赖许可和浏览器运行；如需替换引擎走 ADR，不购买商业许可。
7. 纯静态离线应用、一个 Dedicated Web Worker；无 API、LLM、GPU、账号、数据库、遥测或外部字体。
8. T001 重新探测真实 VM；未实测平台写 `NOT_TESTED`，不得推断 Windows/Linux 双平台通过。
9. 不同会话不得同时编辑同一文件；使用 Git worktree 或明确文件所有权，先审查再合并。
10. P0004/P0005 当前索引状态未知。Muse 开工前检查工厂根目录是否存在未登记资料；若发现同题或近题，暂停并回报差异，不擅自继续。

## 2. 工作区布局与接口冻结

```text
projects/P014-formulawitness/
  package.json package-lock.json tsconfig.json vite.config.ts
  README.md LICENSE THIRD_PARTY_NOTICES.md
  src/
    core/types.ts validate.ts formula-policy.ts mutators.ts
    core/mutation-runner.ts compare.ts report.ts
    engine/hyperformula.ts
    worker/protocol.ts formula.worker.ts
    data/presets.ts
    ui/App.tsx FormulaEditor.tsx GridEditor.tsx CaseEditor.tsx
    ui/WitnessPanel.tsx StatusBanner.tsx styles.css
  tests/unit/ tests/golden/ tests/e2e/
  docs/ ADR/ evidence/
  dist/ release/
```

### 2.1 环境发现

T001 实测并归档：

```sh
node -v
npm -v
node -p "process.platform + ' ' + process.arch"
git --version
```

另记录 CPU、RAM、浏览器版本、磁盘空间、工作目录绝对路径、Playwright 浏览器是否已安装、离线构建条件。Node 版本以实际可用兼容组合锁定；所有依赖精确版本写入 `package-lock.json`。

### 2.2 固定脚本

```json
{
  "scripts": {
    "dev": "vite",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:golden": "vitest run tests/golden",
    "build": "tsc --noEmit && vite build",
    "test:e2e": "playwright test",
    "preview": "vite preview"
  }
}
```

### 2.3 核心接口

```typescript
validateFormula(formula, policy): ValidationResult
validateGrid(grid): ValidationIssue[]
runBaseline(formula, grid, cases): Promise<BaselineResult>
generateMutants(formula, gridBounds): Mutant[]
runMutationSuite(formula, grid, cases, mutants): Promise<RunReport>
exportReport(report, format): Blob
```

测试案例契约：

```typescript
interface TestCase {
  id: string;
  inputPatch: Record<string, Value>;
  formulaCell: string; // 默认 C2；可设置 C3 等填充位置
  expected: Value;
  tags: string[];
}
```

`formulaCell` 是公式实际放置位置；每个 case 将原公式按该位置平移后再求值。若没有至少两个不同的 `formulaCell`，M06 引用锁定变异标记 `INVALID`，不进入 mutation score 分母。

`RunReport` 至少包含 schemaVersion、engineVersion、originalFormula、baseline、cases、mutants、mutationScore、counts、limitations。Worker 消息必须携带 `revision` 与 `jobId`。迟到结果丢弃；取消任务必须终止 Worker。

## 3. 阶段门槛与依赖图

```mermaid
flowchart TD
  T001[环境/许可/骨架] --> T002[类型与输入契约]
  T002 --> T003[公式策略与引擎适配]
  T002 --> T004[独立 Golden Oracle]
  T003 --> T005[变异算子 M01-M07]
  T004 --> T006[基线执行与类型比较]
  T005 --> T007[Mutation Runner 与评分]
  T006 --> T007
  T007 --> T008[Worker 协议与取消]
  T008 --> T009[UI 工作流]
  T009 --> T010[导出/隐私/离线]
  T010 --> T011[集成与 E2E]
  T011 --> T012[独立代码审查]
  T012 --> T013[发布包/审查包/哈希]
  T013 --> T014[Muse 证据审计与 GPT 终审交接]
```

| 阶段 | 任务 | 退出门槛 |
|---|---|---|
| S0 契约与环境 | T001–T002 | 环境与许可证证据；类型/输入 schema 冻结；基础 typecheck/test/build 通过 |
| S1 公式执行与 oracle | T003–T006 | 受限公式策略生效；48/48 golden cases 与独立 expected 一致；不支持语法拒绝 |
| S2 变异内核 | T007 | M01–M07 全覆盖；变异分类与手工 oracle 一致；基线失败不产出 score |
| S3 Worker 与 UI | T008–T010 | 单 Worker、取消无迟到污染；完整四阶段 UI；报告导出与离线网络门禁通过 |
| S4 集成与发布 | T011–T014 | 单元/Golden/E2E 全通过；源码审查 PASS；source ZIP/SHA/审查包可核对；等待 ChatGPT 终审 |

## 4. 原子任务卡

每张任务卡都必须由 Muse 在全新模型会话中派发，且包含：TASK_ID、目标、输入、输出路径、禁止修改文件、验收命令、预期证据、完成定义、失败回退。下表是任务切片总表；Muse 可将每一行扩写成独立 TASK-xxx.md，但不得改变文件所有权。

| TASK_ID | 目标与输入 | 输出文件/所有权 | 禁止修改 | 验收命令与预期证据 | 估时 |
|---|---|---|---|---|---:|
| P014-T001 | 探测 VM、依赖可用性、HyperFormula 许可，并对照 TestSheet 是否已满足目标用户；输入本计划与 Muse 实测环境 | `docs/ENVIRONMENT.md`, `docs/DEPENDENCY_AUDIT.md`, package skeleton | 不写业务算法/UI | `node -v; npm -v; npm run build`；原始环境日志、许可清单、锁文件 | 4h |
| P014-T002 | 冻结 `Value/Grid/TestCase/Mutant/RunReport` 类型和验证规则；`TestCase.formulaCell` 支持公式放置/填充位置测试 | `src/core/types.ts`, `src/core/validate.ts` | 不改 package/引擎/UI | `npm run typecheck && npm test`；类型测试、边界尺寸测试 | 4h |
| P014-T003 | 公式 allowlist 与 HyperFormula adapter | `src/core/formula-policy.ts`, `src/engine/hyperformula.ts` | 不改 types、mutators | 支持函数可执行；未知函数/外链/易变函数拒绝；测试日志 | 6h |
| P014-T004 | 独立制作 48 个 golden cases 与手工期望值 | `tests/golden/GOLDEN_FORMULAS.json`, `docs/GOLDEN_ORACLE.md` | 不调用生产 evaluator 生成 expected | `npm run test:golden`；48/48 对照表；独立作者会话记录 | 6h |
| P014-T005 | 实现 M01–M07 变异体生成与去重 | `src/core/mutators.ts`, `tests/unit/mutators.test.ts` | 不改 engine adapter / UI | 每类≥3 fixture；变异解释、无效/等价疑似标注；测试日志 | 8h |
| P014-T006 | 原公式 baseline 执行与类型/容差比较 | `src/core/compare.ts`, `tests/unit/baseline.test.ts` | 不改 mutators/UI | 所有 golden；任一失败状态 `BASELINE_FAILED`；日志 | 6h |
| P014-T007 | 批量 mutant runner、分类、Mutation Score 与 witness | `src/core/mutation-runner.ts`, `src/core/report.ts` | 不改 UI/Worker 协议 | 手工 score oracle；分类完备；每个 KILLED 有 caseId；测试日志 | 8h |
| P014-T008 | Worker 协议、jobId/revision、取消与超时 | `src/worker/*` | 不改 core 算法 | 取消后旧 job 无 UI 更新；Worker 数量始终 1；Playwright/单测 | 4h |
| P014-T009 | 四阶段主 UI：公式/样本/期望/见证 | `src/ui/*` | 不改 core/engine/worker | 键盘流程、baseline fail、mutant detail 截图；组件测试 | 8h |
| P014-T010 | JSON/Markdown 导出、清空、离线资源检查 | `src/core/report.ts`（仅导出部分）与 `src/ui/*` 指定组件 | 不改 mutation runner | 导出 schema test；网络拦截 0 请求；清空状态测试 | 4h |
| P014-T011 | 集成回归、E2E、性能计时 | `tests/e2e/*`, `evidence/test-logs/*` | 不擅自改 core；缺陷另开修复任务 | `npm run typecheck && npm test && npm run test:e2e && npm run build`；≥12 E2E；P95 日志 | 4h |
| P014-T012 | 独立代码/安全/许可证审查 | `docs/reviews/INDEPENDENT_REVIEW.md` | 审查者不直接改代码 | 覆盖核心模块；0 未解决 P0/P1；许可证意见；审查记录 | 4h |
| P014-T013 | 打包、manifest、SHA、源码审查包 | `release/source.zip`, `release/SHA256SUMS.txt`, `evidence/REVIEW_INDEX.md`, `evidence/REVIEW_PACK_*.md` | 不改业务源码 | 从干净目录重建；SHA 对照；文件覆盖率；清单 | 4h |
| P014-T014 | Muse 最终证据审计与终审交接 | `docs/MUSE_AUDIT.md`, `docs/HANDOFF.md` | 不写代码，不代替 GPT 终审 | 需求-测试-证据矩阵、commit/hash、Drive 回读记录 | 4h |

**估计：64 Agent 小时 + 16 小时缓冲。** 不承诺日历天数；模型排队、工具可用性与用户研究招募不计入编码工时。

## 5. 模型工种分配建议

Muse 只从自己已实测可用的免费模型平台中分配，不在本计划臆造模型名、额度或账号：

- 规格/类型实现：具备实际工作区写入与终端能力的 Coding Agent。
- 公式引擎适配：独立工程会话，严格按公式 allowlist。
- Golden Oracle：不同模型/独立会话，手工推导 expected，不得读取生产 evaluator 结果作为答案。
- 变异算子：另一独立会话实现 M01–M07。
- 独立审查：尽量与构建者不同模型/会话，只提交问题与证据，不直接修复。
- 集成发布：独立会话合并已验收任务、跑命令、打包与导出。

## 6. 任务交接格式与 Git 规则

每张任务卡开头记录：

```text
TASK_ID: P014-T0XX
BASE_COMMIT: <exact commit>
GOAL: <one measurable goal>
INPUTS: <exact paths + hashes>
OUTPUTS: <owned paths>
DO_NOT_TOUCH: <protected paths>
ACCEPTANCE: <exact commands>
EXPECTED_EVIDENCE: <logs/screenshots/report>
DONE_WHEN: <observable conditions>
FAILURE_FALLBACK: <revert or split task>
```

- 每个任务使用新会话；修复也使用新会话。
- 同一文件只能有一个任务所有者；并行任务必须分开 worktree。
- 任务先验收再合并；合并由施工/集成 Agent 执行，Muse 仅协调、运行门禁、核验和归档。
- 每次合并记录 base commit、new commit、变更文件、测试日志与 SHA。
- 不允许以模型口头“完成”代替文件与日志。

## 7. 测试与审查策略

### 7.1 独立 oracle

- 48 个 golden cases 至少 6 组，每组≥8例。
- Expected 手工推导并由独立会话复核；不得用生产引擎计算结果反向生成 expected。测试集至少包含两个不同 `formulaCell` 位置，使 M06 引用锁定变异有实际可观察差异。
- 对数字使用固定容差 `1e-9`；字符串/布尔/错误类型严格比较。
- 另准备 40 个 mutation fixtures，覆盖 M01–M07；无效、等价疑似和超时也要有用例。

### 7.2 关键不变量

1. baseline 不通过 → `mutationScore === null`。
2. `KILLED` 必须至少有一个 caseId，且 actual != expected。
3. `SURVIVED` 表示所有当前测试均符合用户期望；不得描述成“公式正确”。
4. `INVALID/TIMEOUT/EQUIVALENT_SUSPECTED` 不进入 mutation score 分母。
5. 同一 formula/grid/cases/mutant set 输入必须确定性输出。
6. 用户改公式/样本/Expected 后，旧报告失效。
7. 取消旧 job 后，迟到结果不得覆盖新 job。
8. 不支持语法拒绝执行，不得将其显示为 PASS。

### 7.3 验收命令

```sh
npm run typecheck
npm test
npm run test:golden
npm run test:e2e
npm run build
```

门槛：48/48 golden；M01–M07 每类至少 3 fixture；≥12 E2E；64 mutants × 12 cases P95 ≤1.5s（目标，必须真实计时）；离线外部请求 0；构建与测试退出码 0。若实际性能未达标，先剖析最主要路径，禁止通过减少变异体数量/样例数暗中改变门槛。

## 8. 风险分级与处置

| 风险 | 等级 | 处置 |
|---|---|---|
| 用户未提供正确 Expected | P0 产品边界 | 强制 Expected；提示工具不验证业务规则；无 Expected 不执行 |
| 变异分数被误读为正确率 | P0 信任风险 | baseline 门禁、显式计数、每页限制文案、E2E 检查 |
| Excel/Sheets 语义差异 | P1 | 明示引擎/版本；限制函数；对未支持语法拒绝 |
| HyperFormula GPLv3 许可不适合预期分发 | P1 | 全项目 GPL-3.0；如需替换走 ADR，不购买商业许可 |
| 变异体等价或无效 | P1 | 分类与去重；等价疑似不计分母；不做一般等价性证明 |
| 与 TestSheet 的产品差异不足 | P0 立项风险 | T001/T011 用相同任务做直接对照；若其整工作簿工作流已满足目标用户且单公式入口无增量，停止独立开发 |
| 输入敏感业务数据 | P1 | 本地内存、无遥测、导出提醒、演示只用合成数据 |
| 低频用户不愿多录 Expected | P1 产品价值 | 真人配对实验计入录入时间；未通过继续线则停止扩展 |
| 微小视觉差异/罕见函数边界 | P2 | 登记，不扩展为无止境防御工程 |

## 9. 发布结构与清单

```text
P014-formulawitness/
  00_control/ PROJECT_STATE.json TASKBOARD.csv DECISIONS.md HANDOFF.md
  01_project_book/ PROJECT_BOOK.md PROJECT_BOOK.docx
  02_implementation_plan/ IMPLEMENTATION_PLAN.md IMPLEMENTATION_PLAN.docx
  03_tasks/ TASK-001.md ... TASK-014.md HANDOFFS/
  04_source/ source/ source-release.zip SHA256SUMS.txt SOURCE_MANIFEST.csv
  05_tests/ TEST_PLAN.md test-results/ benchmark/
  06_reviews/ INDEPENDENT_REVIEW.md REVIEW_COVERAGE.csv MUSE_AUDIT.md
  07_evidence/ screenshots/ demo/ runtime_logs/ REVIEW_PACKS/REVIEW_INDEX.md
  08_release/ README.md RELEASE_NOTES.md USER_GUIDE.md HOW_TO_REPRODUCE.md
  09_references/ SOURCES.md LICENSES.md
  00_spec_bundle/ IDEATION_REPORT.md SPEC_MANIFEST.json P014_SPEC_BUNDLE.zip
```

发布前必须包含：源代码、依赖锁、许可证与第三方声明、运行指南、测试日志（命令/时间/OS/版本/退出码）、E2E 截图、性能记录、源码清单、commit、逐文件 SHA-256、REVIEW_INDEX 和分批 REVIEW_PACK。任何未执行的测试标 `NOT_RUN`，不得填 PASS。

## 10. Muse 交接与终审门禁

Muse 必须将四份规格文件及项目文件夹链接加入 ChatGPT「量产项目」来源（权限/界面支持时）；来源关联不是自动全文同步。终审时需提供 REVIEW_INDEX、源码包对应 SHA、关键源文件文本、依赖/许可证、真实测试日志和 UI 演示证据。仅看见文件名/链接必须标记“仅见元数据”，实际读到文本才标“已读取”。

最终 GPT 终审仍是唯一终止门禁；规格完成不等于软件完成。未提供完整施工证据时不得请求 PASS。

## 11. 任务失败回退

- 环境或许可失败：停止 T002 以后工作，提交环境日志与替代引擎 ADR。
- golden expected 与引擎结果冲突：暂停变异内核，独立核实 Excel/Sheets 语义与约定；不改 expected 迎合实现。
- 任一 mutant 错误分类：保留失败 fixture，回退到最近 PASS commit，开新的修复会话。
- E2E/离线失败：不得发布；只派发最小修复任务，不扩大产品范围。
- 发现历史项目同题：停止开工，提交去重对照，等产品决策；不能用改名继续施工。
