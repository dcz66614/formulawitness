# P014-DEFECT-001 修复交接：复用引擎实例，会话隔离

- 任务：P014-DEFECT-001 修复（64 mutants × 12 cases P95 超标）
- 执行时间：2026-11-06 ~18:29–18:40 UTC
- 工作目录：`~/workspace/p014-formulawitness/`
- 状态：**完成，待主控亲自重跑验收命令确认**（按任务要求，本交接不自行标记完成）

## 1. 缺陷回顾

项目书 §8.2 性能门槛：64 mutants × 12 cases P95 ≤ 1.5s。T011 三次运行 P95 分别为 8047.4 / 7751.2 / 7679.3 ms（均值约 7.5s，780 次求值，约 9.6ms/次）；主控自跑一次 P95 8862.5ms。功能正确，小规模使用流畅（预置示例约 0.25s），只在满载场景超标。

## 2. Profiling 结果（实测，非推断）

探针 `tests/perf/probe-defect001.ts`（200 次/项，P95 场景表格与公式；已删除，数据如下）：

| 测量项 | 均值 | P95 |
|---|---:|---:|
| `buildFromArray` + destroy（仅实例创建） | 12.496ms | 23.168ms |
| `evaluateFormula` 全流程（现状） | 11.234ms | 16.758ms |
| 复用实例：写公式 + 读值 | 0.443ms | 0.449ms |
| 复用实例：清理旧公式格 + 写公式 + 读值 | 0.213ms | 0.305ms |
| 复用实例：`setSheetContent` 整表重置 + 求值 | 0.655ms | 0.966ms |
| `validateFormula` + `relocateFormula`（不进引擎） | 0.040ms | 0.029ms |

结论：**实例创建占每次求值成本的几乎全部**（12.5ms vs 求值本身约 0.2–0.45ms）；策略校验可忽略。残留检查通过：复用 + 清理旧公式格后，`=$C$2+1` 在 D2 得 1（与新实例一致，不是 61）。

## 3. 修复设计：`EvaluationSession`（`src/engine/hyperformula.ts` 新增）

同一实例跨多次求值复用；每次求值只把与上次不同的格子写回引擎，并保证每次求值前把上一个公式格恢复为当前表格在该位置的原始值：

- 会话记住当前表内各格原始值（`loadedRaw`）。每次求值：① 若上一个公式格与新公式格不同，先把它恢复为当前表格在该位置的原始值（超出表格范围则恢复为空白）；② 差分写回变化的数据格；③ 写新公式、读值、按原有 `mapEngineValue` 映射。
- 表格尺寸变化时用 `setSheetContent` 整表重置（实测约 0.66ms/次，仍远快于新建实例），再继续差分复用。
- 策略校验、引用平移、错误映射与 `HyperFormulaEngine.evaluate` 完全相同；销毁语义相同（`destroyed` 标志、重复销毁无副作用、销毁后求值抛错）。
- 会话不是线程安全的：同一时刻只供一次 `runBaseline` / `runMutationSuite` 顺序使用；调用方用完须调 `destroy()`（均已在 `finally` 中处理）。

**未改动 `evaluateFormula` 与 `HyperFormulaEngine`**：`evaluateFormula` 仍每次新建实例，T003 钉死的“每次新建实例：无跨调用残留”测试原样通过；`HyperFormulaEngine.evaluate` 的多次求值语义不变（文件头注释已更新，说明批量路径改用会话）。

接线（只改必要的生产代码）：
- `src/core/compare.ts`：`runBaseline` 全部案例共用一个会话；会话创建失败 → INCOMPLETE（与原有“求值中途抛错 → INCOMPLETE”哲学一致）；逐例求值抛错仍返回已完成的案例 + INCOMPLETE。
- `src/core/mutation-runner.ts`：`runMutationSuite` 基线通过后，全部变异体 × 案例共用一个会话；会话创建失败（防御分支，正常路径不可达）→ 全部变异体记 INVALID 并返回报告；逐例求值抛错仍记该变异体 INVALID。
- `tests/perf/p95-timing.ts`：仅 `engine` 标注字符串改为 shared EvaluationSession（计时逻辑未动）。

## 4. 验收实际运行结果

完整日志：`evidence/test-logs/DEFECT-001-acceptance-2026-11-06.log`；P95 两次运行的 JSON：`evidence/test-logs/p95-fix-run1.json` / `p95-fix-run2.json`。

| 验收项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | **exit 0** |
| 全部测试 | `npm test` | **429/429 通过，15 个测试文件全过**（新增 evaluation-session 8 个；其余 421 个无回归） |
| Golden | `npm run test:golden` | **49/49 通过**（48 逐例 + 1 结构检查；T004 手工期望值未动） |
| E2E（全部） | `npm run test:e2e` | **14/14 通过**（含重写的取消测试，17.0s；见 §5） |
| 构建 | `npm run build` | **exit 0**（45 modules；Worker chunk 819.31 kB、主 JS 271.06 kB、CSS 2.58 kB） |
| P95（第 1 次） | 计时脚本 | **306.7ms**（mean 226.3ms，median 186.4ms，min 168.6ms，max 344.9ms；pass=true） |
| P95（第 2 次） | 计时脚本 | **395.0ms**（mean 242.3ms，median 190.0ms，min 160.9ms，max 430.8ms；pass=true） |

P95 修复前后对比：7679.3ms（T011）/ 8862.5ms（主控自跑）→ **306.7ms / 395.0ms**，约 20–25 倍提升，稳定低于 1500ms 门槛（余量约 3.8–4.9 倍）。

## 5. 附带修复：E2E 取消测试（T009 已预言的失效）

修复后首次全量 E2E 为 13/14：取消测试失败——“任务已取消，未更新结果。”10 秒内未出现。原因正是提速本身：小表上每次求值约 0.3ms，30 变异体 × 30 案例的运行窗口不足 1 秒，取消点击落下时运行已结束。这是 T009 交接 §7 预言过的情况（“取消 E2E 依赖重负载窗口，若未来引擎提速需改为注入可控慢速 Worker”）。

处理：**未改生产代码**，只改测试场景——改用 200×20 大表 + 全范围 SUM 公式（补充探针实测：单次求值约 7.6ms/次）：
- TSV 粘贴 200 行 × 20 列全 1；公式 `=SUM(A3:T200)+1+2+3+4+5+6+7+8+9+10`（A3:T200 为 198×20=3960 个 1，常量 1..10 之和 55，期望值 4015；公式放 C2，引用范围从第 3 行起，不含自身，无自引用）。
- 31 变异体（M03 10 + M07 20 + M04 1）× 30 案例 ≈ 930 次求值，窗口约 7 秒；先跑一次拿报告（score 100），再运行 + 取消并发，断言取消提示与报告保留，重建后重跑成功。
- 取消测试单独重跑通过（19.0s）；全量 E2E 重跑 14/14 通过（37.4s）。该测试依赖大表求值成本，若未来引擎再次大幅提速，窗口会再度缩小，届时按 T009 的建议改为注入可控慢速 Worker（需改生产代码，另开任务）。

## 6. 新增测试：`tests/unit/evaluation-session.test.ts`（8 个）

| 测试 | 覆盖 |
|---|---|
| 13 个支持函数 + 错误码 | 单会话连续求值与 `evaluateFormula` 逐项一致（value、relocatedFormula、rawError、unmappedError） |
| T003 钉死的残留场景 | 会话内 `=$C$2+1` 在 D2 得 1，不是 61 |
| 交替 formulaCell 与 inputPatch | 7 步序列逐项与新实例一致 |
| patch 覆盖上一个公式格 | 恢复值与新实例一致；回无 patch 表后 C2 恢复为空白 |
| 错误值往返 | #DIV/0!、#N/A 与 #NULL! 退化均与新实例一致 |
| 表格尺寸变化 | 整表重置分支与新实例一致；再回小表仍一致 |
| 同一序列跑两次 | 结果确定一致 |
| 非法输入与销毁语义 | 空表抛错；策略未通过抛错；非法地址 RangeError；销毁后抛错；重复销毁无副作用 |

另有一处测试本身写错已修正（实现未改）：尺寸变化测试初稿把公式放到 C1——按基位 C2 书写时引用上移一行，`A1` 变成无效的 `A0`，新实例同样得 `#REF!`；改为 C2 做对照比较。

## 7. 改动清单

| 文件 | 变化 | SHA-256 |
|---|---|---|
| `src/engine/hyperformula.ts`（416 行） | 新增 `EvaluationSession` 类 + 文件头注释更新；`evaluateFormula` / `HyperFormulaEngine` 未动 | `1e30f205…` |
| `src/core/compare.ts`（276 行） | `runBaseline` 改用会话；注释更新 | `2a2260dd…` |
| `src/core/mutation-runner.ts`（416 行） | `runMutationSuite` 变异循环改用会话；循环缩进对齐；注释更新 | `3f0aa837…` |
| `tests/unit/evaluation-session.test.ts`（新增） | 8 个对照测试 | `8b944471…` |
| `tests/e2e/ui.spec.ts` | 取消测试改大表场景（注释说明原因） | `dc21e6cf…` |
| `tests/perf/p95-timing.ts` | 仅 `engine` 标注字符串 | `2be74a7a…` |

## 8. 未改动项确认

- 5 个冻结规格文件 SHA-256 校验全 OK；冻结的类型与错误码未动。
- `src/core/types.ts`（`dc48252d…`）、`validate.ts`（`d957c033…`）、`formula-policy.ts`（`a640a4af…`）、`mutators.ts`（`600371c7…`）、`report.ts`（`a64ff852…`，与 T010 一致）、worker 3 个文件（`466434b6…` / `f971bfe4…` / `ef6d9a04…`，与 T008 一致）均未改动。
- 未改 package/lock、tsconfig、vite.config、main.tsx、index.html、UI 代码。
- 规格未发现错误，无需修订记录。
- 两支 profiling 探针（`tests/perf/probe-defect001.ts`、`tests/perf/probe-cancel-window.ts`）已删除；数据见本交接 §2 与 §5。

## 9. 待核查项

- T012 独立审查仍待做（本修复改动了 core/engine，审查范围应含 `EvaluationSession` 的隔离保证与本交接 §6 的对照测试）。
- T003 §8 的三项待决策（公式问题码平行 union、SPILL/LIC 无冻结码、#NULL! 输入退化）与本任务无关：会话复用同一套错误映射，错误值对照测试已覆盖。
- Windows NOT_TESTED（本机为 Linux）。
- 取消 E2E 测试依赖大表求值成本（见 §5 末尾）；P95 余量约 3.8–4.9 倍，若未来在更慢的机器上计时，需重测。
