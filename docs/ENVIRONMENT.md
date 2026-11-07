# P014 公式试车台 — 环境记录（T001）

**探测时间：** 2026-11-06T16:26:47Z（原始日志见 `evidence/env-probe-2026-11-06.log`）
**工作目录：** `/home/hatch/workspace/p014-formulawitness`
**探测方式：** 本地实测命令输出，未实测的平台一律写 NOT_TESTED。

## 1. 实测环境

| 项目 | 实测值 |
|---|---|
| Node.js | v24.22.1（项目书要求 24.x，符合） |
| npm | 10.9.4 |
| npm registry | https://registry.npmjs.org/（实测可达） |
| 平台 | linux x64 |
| CPU | AMD EPYC 9D25 126-Core，4 核可用（`nproc`） |
| 内存 | 7.7 GiB 总量，探测时仅 166 MiB 空闲（VM 内存长期接近满载，见备注） |
| 磁盘 | /home/hatch 150G，144G 可用（4% 已用） |
| git | 2.43.0 |
| 系统浏览器 | 无（`which chromium/chrome/firefox` 均无结果） |
| Playwright 浏览器缓存 | chromium-1248、chromium-1254、chromium_headless_shell-1248、chromium_headless_shell-1254、ffmpeg-1013（@playwright/test 1.65.0 对应 chromium-1254，T011 实测时以 `npx playwright install` 结果为准） |
| Python（仅供 TestSheet 对照参考） | Python 3.12.3，pip 24.0 |

## 2. 未实测平台

- **Windows：NOT_TESTED。** 本 VM 为 Linux，无法推断 Windows 行为；项目书首要用户在 Windows 笔记本上使用，Windows 实测留待 T011 E2E 阶段登记，不得声称双平台通过。
- macOS：NOT_TESTED（不在目标范围内）。

## 3. 内存备注

探测时可用内存仅 166 MiB（总量 7.7 GiB，已用 7.4 GiB），与本 VM 长期观测一致（多次重启的疑似诱因之一，未证实）。本次 `npm install`、`npm test`、`npm run build` 均一次通过，未出现内存相关失败；后续任务若遇 EPERM/构建失败，应先检查内存与重启记录，不得误判为产品缺陷。

## 4. 冻结技术栈核查（全部实测可安装）

| 依赖 | 项目书要求 | 锁定版本 | 核查结果 |
|---|---|---|---|
| Node.js | 24.x | v24.22.1 | 实测 `node -v` |
| React | 19.x | 19.3.1 | `npm install` 成功，锁文件确认 |
| react-dom | 19.x | 19.3.1 | 同上 |
| TypeScript | 5.x | 5.9.3 | 同上（注意：npm 最新版已是 7.0.2，本项目按规格锁定 5.x） |
| Vite | 7.x | 7.3.7 | 同上（注意：npm 最新版已是 8.3.6，本项目按规格锁定 7.x） |
| @vitejs/plugin-react | 与 Vite 7 兼容 | 5.1.0 | 见下文冲突记录 |
| Vitest | — | 5.1.0 | 同上 |
| @playwright/test | — | 1.65.0 | 同上；浏览器缓存已有 chromium-1254 |
| HyperFormula | 首选引擎 | 3.5.0 | 实测可导入并求值（见 §5） |

### 4.1 依赖冲突记录（已解决，无规格变更）

首次 `npm install` 失败：`@vitejs/plugin-react@6.2.1` 的 peer 依赖要求 `vite ^8.0.0`，与冻结的 Vite 7.x 冲突（完整错误见 `~/.npm/_logs/2026-11-06T16_27_21_995Z-eresolve-report.txt`）。

处理：改用 `@vitejs/plugin-react@5.1.0`，其实测 peer 范围为 `vite ^4.2.0 || ^5.0.0 || ^6.0.0 || ^7.0.0`，与 Vite 7.3.7 兼容；随后 `npm install` 一次成功（added 91 packages，16s）。**未改动冻结规格**（Vite 仍为 7.x，React 仍为 19.x）；未使用 `--force` / `--legacy-peer-deps`。

## 5. HyperFormula 引擎可用性实测

- 注册表信息：`hyperformula@3.5.0`，license 字段 `GPL-3.0-only`，运行时依赖仅 `chevrotain ^6.5.0` 与 `tiny-emitter ^2.1.0`。
- 实测（`evidence/engine-smoke-2026-11-06.log`）：Node ESM 导入成功；`HyperFormula.buildFromArray([[1,2],[3,4]], { licenseKey: 'gpl-v3' })` 后 `=SUM(A1:B2)` 返回 `10`。
- GPL 许可键路径已验证：使用 `licenseKey: 'gpl-v3'` 可正常求值，无需购买商业许可。
- 注意：HyperFormula 不导出版本符号（`getVersion` 不存在，`package.json` 未列入 exports 映射），版本以 `package-lock.json` 的 3.5.0 为准。

## 6. 骨架验收（空骨架阶段）

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | exit 0（原始日志 `evidence/acceptance-2026-11-06.log`） |
| `npm test` | 2/2 通过（仅骨架冒烟测试，见 §7） |
| `npm run build` | exit 0；27 个模块，dist/index.html 0.36 kB，dist/assets/index-*.js 222.66 kB（gzip 69.48 kB），1.61s |
| dist 静态服务冒烟 | `python3 -m http.server` 服务 dist，`/` 与 JS 资源均 HTTP 200 |
| `npm run test:golden` | **NOT_RUN**：tests/golden 尚无测试文件，vitest 报 `No tests found`（exit 1），属预期空骨架状态，T004 负责 |
| `npm run test:e2e` | **NOT_RUN**：尚无 E2E 用例，Playwright 报 `No tests found`（exit 1），属预期空骨架状态，T011 负责 |

### 6.1 验收过程中的一次修复（已解决）

首版骨架冒烟测试用 `import hfPackage from "hyperformula/package.json"` 读版本号，typecheck 与 vitest 均失败：HyperFormula 的 exports 映射未导出 `./package.json`（`Missing "./package.json" specifier`，TS2307）。修复：改为行为验证——导入 `HyperFormula` 后实际建表求值并断言 `SUM(A1:B2) = 10`；版本改由 `package-lock.json` 证明。修复后三项验收全部通过。无业务代码因此产生。

## 7. 骨架范围说明

骨架只含：`package.json` / `package-lock.json`、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`index.html`、`src/main.tsx`（占位文件，明确标注、T009 替换）、`src/vite-env.d.ts`、`tests/unit/skeleton.test.ts`（仅 2 个冒烟断言：工具链可跑、引擎可导入求值）、`README.md`、`.gitignore`、`LICENSE`、`THIRD_PARTY_NOTICES.md`。

**不含**任何业务算法、公式策略、变异算子、Worker、UI 组件。`src/main.tsx` 渲染的仅是一行“骨架占位”静态文字。

## 8. TestSheet 对照结论（停止条件核查）

**对照对象：** TestSheet（https://github.com/jwfurnish2-dev/testsheet），MIT 许可；另读其仓库内 `TestSheet-MVP-Spec.md`（SaaS 版 MVP 规格）。
**对照时间：** 2026-11-06（仓库当前 commit b67c4cb5cd908b637d630b6b5097402dbe172fcf；4 个提交，0 star，0 fork，创建于 2026-07-01；PyPI `testsheet` 0.3.0，MIT，requires_python >=3.7，实测 PyPI 元数据可读）。

### 8.1 TestSheet 是什么（以其 README 原文为准）

- Python 命令行工具，“pytest for Excel”：对已有的 `.xlsx` 工作簿做整工作簿 golden-master 回归——`testsheet baseline` 快照全部单元格的值与公式，`testsheet run` 对比当前工作簿，6 种漂移类型（value_only / formula_only / both / new / deleted / error_introduced）；6 类不变规则（range_bound、no_error、totals_tie、monotonic、no_hardcode_in_range、relationship）；报告器（console / JSON / JUnit XML / HTML）；GitHub Actions 集成；评估器为纯 Python `formulas` 库（或 LibreOffice headless）。
- SaaS 版 MVP 规格（仓库内文档，未见已上线证据）：面向 FP&A 团队，上传两个版本的工作簿做单元格漂移对比、分享报告链接、Stripe 收费（Pro $29/座位/月，Team $79/月）；v1 **明确砍掉**不变规则、公式级 diff（“MVP shows value drift; formula diff is a power-user feature”）、CI/CD webhook。

### 8.2 与 P014 目标用户的对照（逐项）

| P014 目标用户需求 | TestSheet 能否满足 | 说明 |
|---|---|---|
| 使用时刻：聊天窗口里拿到**单个 AI 公式**，粘贴进正式表**之前**检查 | **否** | TestSheet 要求已存在 `.xlsx` 工作簿（且是两个版本）；P014 的时刻发生在工作簿存在之前，只有一个公式字符串 |
| 用户自己填写期望结果，检查原公式是否与期望一致（验收语义） | **否** | TestSheet 的 golden master 记录的是“当前是什么”（回归语义），没有“用户声明期望值”的概念；无法表达“这个公式在 B2=60 时应输出‘通过’” |
| 变异测试：生成 M01–M07 常见错误变异体，检查测试集能否杀死它们，给出 mutation score 与见证 | **否** | TestSheet 全仓库无变异测试；其 MVP 规格亦未列入 |
| 引用填充漂移（M06）：同一公式放在不同 formulaCell 位置时相对/绝对引用行为 | **否** | 无此概念 |
| 中文、浏览器内、零安装、离线、免账号 | **否** | CLI 需 Python 3.10+、pip 安装、命令行操作、.xlsx 文件；SaaS 版需注册账号、上传工作簿上云、付费订阅 |
| 整工作簿回归（已有模型的版本漂移） | **是（部分重叠）** | 这是 TestSheet 的核心能力，P014 不做；两者在此互补而非替代 |

### 8.3 结论：继续独立开发

**对照结论：继续（CONTINUE）。不触发停止条件。**

停止条件原文（实施计划 §8）： “若其整工作簿工作流已满足目标用户且单公式入口无增量，停止独立开发”。对照结果是：

1. **整工作簿工作流不满足目标用户**——目标用户的使用时刻在工作簿存在之前，且为非技术中文用户；TestSheet 的 CLI 工作流（Python、pip、命令行、.xlsx、YAML 规则）与 SaaS 工作流（注册、上传上云、$29–79/月订阅）都不匹配该时刻与该用户。
2. **单公式入口是真实增量**——用户声明期望值、原式基线门禁、M01–M07 变异测试与杀死见证、formulaCell 填充测试，四项均为 P014 独有，TestSheet 均无。
3. **重叠部分已诚实登记**——golden-master 思想、漂移分类、不变规则、JUnit/JSON/HTML 报告、CI 集成是 TestSheet 已验证的做法；P014 的 48 个 golden cases 与报告导出设计可借鉴其思路，但不构成“已能满足”。

同时登记的风险：TestSheet 是 4 个提交、0 star 的小型个人项目，其 SaaS 版仅见规格文档、未见上线证据；若其未来补齐单公式入口，T011 的对照复核应重新评估。本结论仅针对 2026-11-06 实测的当前状态。

## 9. P0004/P0005 去重核查

实施计划 §1.10 要求开工前检查工厂根目录是否存在未登记资料。核查：`FACTORY_INDEX.md` 第 108 行已登记——“P0004–P0005 状态未确认：当前索引与 Drive 检索均未找到独立项目原件（Drive 根目录自 P0003 直接跳到 P0006，无 P0004/P0005 文件夹；Muse 2026-11-06 复核确认）；不能把没有检索到原件当作不存在的证明”。本地 `~/workspace/` 亦无 P0004/P0005 目录。P014 题材（公式试车台）与已登记的 P0001–P0003、P0006–P013 均无同题或近题。**无暂停事由，继续施工；** P0004/P0005 的不确定性如实保留，不作“不存在”的断言。

## 10. 规格文件完整性

开工前核对 `SPEC_MANIFEST.json` 所列 5 个文件哈希，全部一致（PROJECT_BOOK.md 77c2238a…、PROJECT_BOOK.docx 92c583df…、IMPLEMENTATION_PLAN.md 8b5d55e7…、IMPLEMENTATION_PLAN.docx 602a1993…、IDEATION_REPORT.md 202708d6…）。**规格文件未作任何修改。**

## 11. 待核查项（留给后续任务）

- Windows 实测（T011 E2E 阶段）。
- Playwright 浏览器 `npx playwright install` 的实际安装结果（T011；缓存中已有 chromium-1254，预期可用，未在本任务安装验证）。
- `npm run test:golden` 与 `npm run test:e2e` 在 T004/T011 落测试文件后转为实测。
- TestSheet 对照复核（T011，按计划 §8 用相同任务做直接对照）。
