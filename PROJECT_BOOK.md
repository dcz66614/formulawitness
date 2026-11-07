# P014 公式试车台 FormulaWitness｜项目书

**PROJECT_ID:** P014  
**中文名:** 公式试车台  
**英文名:** FormulaWitness  
**SLUG:** `formulawitness`  
**SPEC_VERSION:** 1.0.0  
**立项日期:** 2026-11-06  
**状态:** SPEC_FROZEN / NOT_IMPLEMENTED  
**归档建议:** `agent project auto/P014-formulawitness/`  
**Owner 代理:** Muse（调度、门禁、取证、归档；不编写业务代码或测试）

> **一句话价值：** 把 AI 给出的表格公式先放进一个可复现的小型试车场，用用户声明的期望结果检查原公式，再用可解释的常见错误变异体检查测试样例够不够敏感。它不判断用户业务规则是否正确，不证明公式在所有数据上正确，也不替代 Excel/Sheets。

## 1. 产品定位与用户价值

### 1.1 首要用户与真实时刻

首要用户是每周至少一次使用聊天式 AI 生成 Excel / Google Sheets 公式的中文运营助理、课程助教或小团队分析人员。典型时刻是工作日下午，用户在 Windows 笔记本上同时打开聊天窗口和工作簿：AI 给出一个 `IF`、`SUMIF`、`COUNTIF` 或范围汇总公式，用户想把它贴进正式表格，却无法凭外观判断阈值、空白、重复键或引用范围是否处理正确。

当前办法通常是追问 AI 再检查、随机挑两行试算、复制到正式工作表后观察结果。它们的问题是：期望结果没有被独立冻结；随机样例可能没有触及边界；公式在当前几行“看起来合理”并不能说明测试集能发现常见错误。

频率假设每周 2–4 次，强度 4/5，每次 8–15 分钟。该数值尚未通过访谈验证，不得当作市场事实。首要价值是让用户在复制前获得一组可检查的失败见证，而不是承诺“AI 公式可信”。

### 1.2 产品切口

FormulaWitness 只处理**单个 AI 提供的公式**。用户粘贴公式、输入一张小表格、建立若干测试场景并为每个场景填写期望结果。应用执行原公式；若所有原始测试均通过，再生成受限的公式变异体并重新运行同一组测试。若变异体与期望结果不符，标记为“被测试杀死”；若变异体仍通过，显示“存活”并提示增加能区分该错误的测试案例。

产品把两个结论分开显示：

1. **原公式与用户样例一致性：** 所有已填写样例是否通过。
2. **测试集敏感度：** 测试集能否识别所生成的、非等价且有效的变异体。

第二项不是第一项的替代品。一个测试集即使杀死率 100%，也可能因为用户期望值错了而无法证明业务正确。界面必须持续显示“期望值由你提供；工具不验证业务规则”。

## 2. 目标与非目标

### 2.1 MVP 目标

- 用户能输入单个公式、有限表格数据与 1–30 个测试场景。
- 每个测试场景必须由用户填写预期结果；不自动猜测业务期望。
- 对支持范围内的公式执行确定性计算；不支持的函数、语法、外部引用或易变函数明确拒绝。
- 对公式生成固定类别的变异体，并对每个变异体保留变异原因、源公式片段、变更公式与结果差异。
- 将变异体分类为 `KILLED`、`SURVIVED`、`INVALID`、`TIMEOUT`、`EQUIVALENT_SUSPECTED`。
- 只有原公式通过全部用户样例时才显示变异杀死率；否则显示 `BASELINE_FAILED`，禁止以 mutation score 掩盖原公式失败。
- 完全离线运行，不调用 LLM/API，不上传用户公式或表格。

### 2.2 明确非目标

- 不做完整 Excel / Google Sheets 克隆，不做工作簿编辑、公式自动修复或自动回写。
- 不支持宏、VBA、Apps Script、外部工作簿、外部数据连接、易变函数（NOW、TODAY、RAND 等）、动态数组、数据透视表、Power Query。
- 不支持完整函数库；不承诺 Excel 与 Sheets 所有细节兼容。
- 不从自然语言自动理解业务规则，不生成权威期望结果。
- 不把变异杀死率、测试覆盖率或公式可运行性包装成业务正确率。
- 不连接用户云盘、邮件、日历或真实工作簿账户。

## 3. 用户流程

1. **新建试车：** 选择 Excel 风格或 Google Sheets 风格语法配置（MVP 默认 Excel 风格逗号分隔）；显示支持范围。
2. **粘贴公式：** 例如 `=IF(B2>=60,"通过","补考")`。公式解析失败或包含不支持功能时，显示精确位置与拒绝原因。
3. **输入样本表：** 手工粘贴 TSV 或录入最多 200 行、20 列的合成/脱敏数据。MVP 不读取 XLSX。
4. **建立测试案例：** 选定输入行/单元格场景，填写期望结果；支持空白、0、负数、重复值、阈值相等与范围末行等标签。
5. **运行原式：** 展示每个案例的实际结果、期望结果和 PASS/FAIL。只要有一例 FAIL，停止变异评分，转入“先修正期望或公式”的状态。
6. **运行变异测试：** 生成最多 64 个合法变异体，逐一执行所有测试案例。
7. **查看见证：** 每个被杀死变异体显示最小触发案例、原式结果与变异式结果；存活变异体提示测试集缺少的区分情境。
8. **导出报告：** 用户明确点击导出 JSON/Markdown 报告；默认不持久化正文。报告包含公式、样例和结果，导出前提示可能包含业务数据。
9. **清空试车：** 清空内存状态；不声称删除系统剪贴板或用户自行导出的文件。

## 4. 功能需求

| ID | 需求 | 优先级 | 可观察完成条件 |
|---|---|---|---|
| FR01 | 公式输入与语法校验 | P0 | 支持公式可解析；不支持语法明确拒绝 |
| FR02 | 小型表格输入 | P0 | TSV 粘贴/手工录入，最多 200×20 |
| FR03 | 用户期望结果输入 | P0 | 每个测试案例必须有期望值；空缺不得执行评分 |
| FR04 | 原公式执行 | P0 | 每例显示 actual/expected/状态 |
| FR05 | 原公式基线门禁 | P0 | 任一案例失败即 `BASELINE_FAILED`，不显示 mutation score |
| FR06 | 变异体生成 | P0 | 生成受限算子变异体，含稳定 ID 与解释 |
| FR07 | 变异体执行 | P0 | 对每个变异体运行相同测试集合并分类结果 |
| FR08 | 杀死见证 | P0 | 对 KILLED 显示触发样例与结果差异 |
| FR09 | 存活变异提示 | P1 | 指出测试集中尚未区分的变异类别，不自动编造期望值 |
| FR10 | JSON/Markdown 导出 | P1 | 显式导出、版本化 schema、隐私提醒 |
| FR11 | 离线与隐私 | P0 | 无外部网络请求；无遥测；不写 localStorage |
| FR12 | 清空与取消 | P0 | 取消后迟到结果不更新 UI；清空后不再引用旧输入 |
| FR13 | 中文可访问界面 | P0 | 键盘操作、明确文本状态、不仅靠颜色传达结果 |

## 5. 算法与数据假设

### 5.1 支持范围冻结

首版只接受单公式、单工作表、有限引用与以下函数/运算：

- 函数：`SUM`、`AVERAGE`、`COUNT`、`COUNTA`、`IF`、`AND`、`OR`、`SUMIF`、`COUNTIF`、`ROUND`、`MIN`、`MAX`、`ABS`。
- 运算：`+`、`-`、`*`、`/`、`^`；比较 `=`、`<>`、`>`、`>=`、`<`、`<=`。
- 引用：A1 风格单元格、矩形范围、相对/绝对引用；MVP 不支持跨表和外部工作簿。
- 易变函数、宏、自定义函数、外部引用、结构化表引用、动态数组、正则或用户定义脚本全部拒绝。

最终执行引擎以 T001 锁定版本的 HyperFormula 为首选。HyperFormula 提供 TypeScript/JavaScript headless parser/evaluator 和 400+ 函数，但其仓库明确标注 GPLv3 或商业许可。本项目采用 GPL-3.0 发布，不购买商业许可；Muse 必须在 T001 检查许可证与依赖传递关系。若产品发布方式不接受 GPL-3.0，必须提交 ADR 并选择可兼容 MIT/Apache 引擎，不得静默换依赖。

### 5.2 测试数据模型

用户输入表 `Grid` 是二维单元格数组。每个测试案例包含 `caseId`、输入覆盖/行选择、`formulaCell`（公式放置单元格）、`expected`、标签和备注。`formulaCell` 允许把同一公式放在不同目标行/列执行，从而验证相对与绝对引用在填充位置变化时的行为；默认位置为 `C2`。期望值类型限定为 number/string/boolean/blank/error-code；数字按 IEEE-754 双精度计算并使用明确容差（绝对误差 `1e-9`，字符串与布尔严格比较）。日期序列、货币精度、时区和自定义格式不纳入 MVP。

### 5.3 变异算子

每个变异体由一个单点语法变更产生，最多 64 个。变异算子冻结如下：

| 算子 | 变更 | 示例 | 目的 |
|---|---|---|---|
| M01 比较边界 | `>` ↔ `>=`，`<` ↔ `<=` | `B2>60` → `B2>=60` | 捕捉阈值边界错误 |
| M02 比较方向 | `>` ↔ `<`，`>=` ↔ `<=` | `B2>=60` → `B2<=60` | 捕捉方向错误 |
| M03 算术替换 | `+` ↔ `-`，`*` ↔ `/`（仅合法语法） | `A2+B2` → `A2-B2` | 捕捉运算符误用 |
| M04 范围缩短 | 将连续范围末端缩短一行 | `A2:A10` → `A2:A9` | 捕捉漏掉末行 |
| M05 范围扩展 | 将连续范围末端扩展一行（仅表格边界内） | `A2:A9` → `A2:A10` | 捕捉意外纳入额外行 |
| M06 引用锁定切换 | 在单个引用上切换相对/绝对锁定 | `A2` → `$A$2` | 仅当测试案例覆盖至少两个不同 `formulaCell` 位置时启用；否则记为 `INVALID`，捕捉填充时引用漂移 |
| M07 常量邻近替换 | 数值常量 ±1（仅整数常量且语法安全） | `60` → `61` | 捕捉阈值录入偏差 |

变异体不保证都代表真实缺陷。无效语法记 `INVALID`；相同规范化公式去重；在所有测试输入上与原式结果相同的变异体记 `EQUIVALENT_SUSPECTED`，不计入分母。MVP 不做一般等价性证明。

### 5.4 评分公式

仅当原公式对全部用户案例通过时计算：

\[
MutationScore = \frac{K}{K+S}\times 100\%
\]

其中 `K` 为被至少一个测试案例杀死的有效变异体数，`S` 为存活的有效变异体数。`INVALID`、`TIMEOUT`、`EQUIVALENT_SUSPECTED` 不进入分母；报告必须显示各类计数，不能只展示百分比。杀死判定是变异结果与用户期望值不一致，不是变异结果与原式不一致。原式基线失败时不计算此分数。

### 5.5 样例

公式：`=IF(B2>=60,"通过","补考")`

| B2 | 用户期望 | 原式实际 | 结果 |
|---:|---|---|---|
| 60 | 通过 | 通过 | PASS |
| 59 | 补考 | 补考 | PASS |
| 0 | 补考 | 补考 | PASS |
| 空白 | 用户需明确填写 | 不预设 | 未完成测试 |

M01 变异体 `=IF(B2>60,"通过","补考")` 在 B2=60 时输出“补考”，因此被该边界案例杀死。若用户只测试 70 和 50，变异体可能存活，工具会提示缺少阈值相等的区分样例。此例仅展示机制，不是产品已运行结果。

## 6. UI / 交互设计

### 6.1 页面布局

桌面主界面采用四栏阶段导航：**公式 → 样本 → 期望 → 见证**。页面顶部始终显示醒目但中性的边界文案：“本工具只验证你填写的样例；不判断业务规则是否正确”。

- 公式区：大输入框、语法状态、函数支持范围、解析错误位置。
- 样本区：轻量网格、TSV 粘贴、空白/重复/边界标签。
- 期望区：案例列表，Expected 必填，类型可选；不提供自动“AI 期望值”。
- 见证区：原式基线卡、变异体分类条、可展开的 mutant 详情、触发案例表格。

配色以中性灰为主；红色只表示原式 FAIL 或高风险，绿色只表示某个具体测试案例 PASS，不在页面顶部展示“公式正确”或总置信度徽章。桌面 1280×800 为演示目标；小于 768px 时转为单列，保持输入和结果可用。

### 6.2 状态文案

| 状态 | 用户可见文案 |
|---|---|
| 公式不支持 | “此公式超出首版支持范围；未执行、未判断。” |
| 期望值未填写 | “先填写期望结果；工具不会替你猜业务答案。” |
| 原式失败 | “原公式与至少一个期望样例不一致；尚未计算测试集强度。” |
| 基线通过 | “原式通过当前样例；这不代表其他数据也正确。” |
| 变异存活 | “这类常见错误尚未被当前样例区分；考虑增加边界案例。” |
| 变异被杀死 | “此样例区分了原式与该变异体。” |
| 变异无效 | “该变异不适用于当前公式；不计入评分。” |
| 清空完成 | “本次试车输入已从应用状态清空；已导出的文件不受影响。” |

## 7. 架构、模块与接口

### 7.1 技术栈

- Node.js 24.x（T001 实测后锁定）、React 19.x、TypeScript 5.x、Vite 7.x。
- Vitest 单元测试，Playwright 端到端测试。
- HyperFormula（首选计算引擎；GPL-3.0 项目许可策略）；版本以 T001 实测并写入 lockfile。
- 单个 Dedicated Web Worker 负责批量变异执行；UI 主线程只管理状态与呈现。
- 静态本地站点；无服务端、账号、数据库、云端 API、LLM、GPU。

### 7.2 模块划分

```text
src/
  core/types.ts              数据契约
  core/validate.ts           输入/尺寸/类型校验
  core/formula-policy.ts     函数与语法 allowlist
  core/mutators.ts           M01-M07 变异生成
  core/mutation-runner.ts    mutant 执行、分类、评分
  core/compare.ts            数值容差与类型比较
  core/report.ts             JSON/Markdown 报告
  engine/hyperformula.ts     引擎适配层
  worker/protocol.ts         Worker 消息契约
  worker/formula.worker.ts   批量执行与取消
  data/presets.ts            合成公式与测试样例
  ui/App.tsx                 主状态机
  ui/FormulaEditor.tsx       公式输入
  ui/GridEditor.tsx          样本表格
  ui/CaseEditor.tsx          Expected 编辑
  ui/WitnessPanel.tsx        变异见证
  ui/styles.css              样式与响应式
```

### 7.3 核心类型

```typescript
type Value = number | string | boolean | null | { error: string };
type MutantStatus = "KILLED" | "SURVIVED" | "INVALID" | "TIMEOUT" | "EQUIVALENT_SUSPECTED";
interface TestCase {
  id: string;
  inputPatch: Record<string, Value>;
  formulaCell: string; // e.g. C2, C3; formula is relocated before evaluation
  expected: Value;
  tags: string[];
  note: string;
}
interface Mutant {
  id: string;
  operator: "M01" | "M02" | "M03" | "M04" | "M05" | "M06" | "M07";
  formula: string;
  changedSpan: [number, number];
  explanation: string;
}
interface MutantResult {
  mutantId: string;
  status: MutantStatus;
  killedByCaseId: string | null;
  actual: Value | null;
  expected: Value | null;
  reason: string;
}
interface RunReport {
  schemaVersion: "formulawitness.report/1";
  engineVersion: string;
  originalFormula: string;
  baseline: "PASS" | "FAIL" | "INCOMPLETE";
  cases: Array<{caseId: string; actual: Value; expected: Value; pass: boolean}>;
  mutants: MutantResult[];
  mutationScore: number | null;
  counts: Record<MutantStatus, number>;
  limitations: string[];
}
```

### 7.4 API 契约

```typescript
validateFormula(formula: string, policy: FormulaPolicy): ValidationResult
validateGrid(grid: Grid): ValidationIssue[]
runBaseline(formula: string, grid: Grid, cases: TestCase[]): Promise<BaselineResult>
generateMutants(formula: string, gridBounds: GridBounds): Mutant[]
runMutationSuite(formula: string, grid: Grid, cases: TestCase[], mutants: Mutant[]): Promise<RunReport>
exportReport(report: RunReport, format: "json" | "markdown"): Blob
```

`runMutationSuite` 必须在 `baseline === PASS` 时才进入变异执行；M06 仅在至少两个不同 `formulaCell` 位置存在时生成，否则分类为 `INVALID`；请求/响应带 `revision` 与 `jobId`，迟到结果丢弃。取消时终止当前 Worker 并创建新 Worker；禁止旧任务覆盖新结果。

## 8. 可复现样本与验证指标

### 8.1 固定样本

- `FW-A` 阈值分类：`IF(B2>=60,...)`，包含 59/60/61。
- `FW-B` 空值：`IF(A2="",...)`，包含空白、0、空字符串。
- `FW-C` 汇总范围：`SUM(B2:B5)`，包含末行新增/空白。
- `FW-D` 条件统计：`COUNTIF(A2:A8,"完成")`，包含重复值与不同文本。
- `FW-E` 条件求和：`SUMIF(A2:A8,"A",B2:B8)`，包含负数与边界行。
- `FW-F` 绝对/相对引用：填充公式的多行样例。

所有样本数据为合成数据；每个 Expected 由独立手工推导表给出，不从运行引擎自动生成。每组至少 8 个测试案例；总计至少 48 个冻结 golden cases。独立 oracle 与生产实现必须来自不同会话/不同模型工种。

### 8.2 机器验收门槛（待运行）

| 指标 | 门槛 | 证明方式 |
|---|---:|---|
| Golden cases | 48/48 | 独立期望值与执行结果一致 |
| 变异算子 | M01–M07 | 每类至少 3 个可用 fixture |
| 基线门禁 | 100% | 原式任一案例失败即不计算 score |
| 变异分类 | 100% | 每个生成变异体均落入五类之一 |
| 见证可追溯 | 100% KILLED | 每个 KILLED 都有 caseId 和 actual/expected |
| mutation score 计算 | 100% | 手工 oracle 对固定 mutant set 复核 |
| 性能目标 | 64 mutants × 12 cases P95 ≤ 1.5s | Muse VM 真实计时；非验收前成绩 |
| 离线 | 0 外部请求 | Playwright 网络拦截与本地断网测试 |
| UI E2E | ≥12 条 | 公式输入、样本、期望、baseline fail、mutant witness、取消、清空、导出 |

性能目标只适用于冻结小规模样例与普通 CPU；不承诺大型工作簿或生产级 Excel 性能。

## 9. 隐私、许可证与风险

- 所有输入只在浏览器内存中处理；禁止遥测、远程字体、外部 CDN、云端日志、自动上传、localStorage。
- 用户输入可能含客户/员工数据；界面提示使用合成或脱敏数据。导出报告可能包含公式与样例，必须显式操作。
- 应用清空不等于系统剪贴板、下载文件或外部 AI 聊天记录已删除。
- HyperFormula 为 GPLv3 或商业许可；本项目采用 GPL-3.0 全项目许可。若许可策略变更，提交 ADR 并重新审查依赖；不使用商业许可。
- 主要风险：用户不愿填写 Expected；变异算子不等于真实缺陷全集；引擎与 Excel/Sheets 存在语义差异；用户误读 mutation score 为正确率。通过必填 Expected、限制支持范围、清晰文案和对照实验降低风险。

## 10. 最终交付物

- `PROJECT_BOOK.md` / `.docx`
- `IMPLEMENTATION_PLAN.md` / `.docx`
- `IDEATION_REPORT.md`
- `SPEC_MANIFEST.json`
- `P014_SPEC_BUNDLE.zip`
- 施工后另行交付完整源码、source ZIP、依赖锁、运行说明、测试日志、UI 截图、源码审查包与 SHA-256 清单；当前立项不代表代码已完成。

## 11. 参考资料

1. HyperFormula GitHub: https://github.com/handsontable/hyperformula
2. Formula.js: https://github.com/formulajs/formulajs
3. Abraham & Erwig, “Mutation Operators for Spreadsheets,” IEEE TSE 2009: https://doi.org/10.1109/TSE.2009.7
4. “Avoiding, finding and fixing spreadsheet errors – A survey of automated approaches,” JSS 2014: https://doi.org/10.1016/j.jss.2014.03.058
5. Microsoft, Detect formula errors in Excel: https://support.microsoft.com/en-us/excel/detect-formula-errors-in-excel
6. TestSheet (MIT), whole-workbook golden-master regression and invariant testing: https://github.com/jwfurnish2-dev/testsheet
7. NASA SWE Handbook, Software Test Plan / Mutation Testing: https://swehb.nasa.gov/spaces/SWEHBVD/pages/140640607/STP%2B-%2BSoftware+Test+Plan
