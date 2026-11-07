# P014 公式试车台 FormulaWitness — GPT 终审交接

- **项目：** P014 公式试车台 FormulaWitness（SPEC_VERSION 1.0.0）
- **交接方：** Muse（T014 最终证据审计）
- **交接时间：** 2026-11-06 19:20 UTC
- **审计结论：** 无阻塞项，可提交 GPT 终审（详见 `docs/MUSE_AUDIT.md`）
- **终审门禁：** 仅 GPT 的明确 `FINAL_VERDICT: PASS` 为通过；本交接不代替终审

## 1. 提交材料清单（终审时提供的文件）

### 1.1 快照 A（T013 打包，已冻结）

| 文件 | 说明 | SHA-256 |
|---|---|---|
| `release/source.zip` | 完整源码包：85 个文件，532,763 字节 | `1e4b349a61e4388066cb1a9216b5bee36a94249a43fc5bc09ab556d14f1b8189` |
| `release/dist.zip` | 干净目录重建的构建产物：4 个文件，269,821 字节 | `263746cbfef5e8be187c893870baf8372d602a2b35f4bb0b8e58a3ead6a7fb8e` |
| `release/SOURCE_MANIFEST.csv` | 85 个文件的逐文件 SHA-256 清单 | `bcfd86155eaf9340cecfc86d88b5e9c61dfe9e4181249d063bc833ae7a228260` |
| `release/SHA256SUMS.txt` | 9 个条目的 SHA 清单（见 §3 的核对方法） | —（清单文件本身，见注） |
| `release/RELEASE_METADATA.json` | 快照元数据：整树指纹、环境、干净重建记录 | `48cb67be4c49dbd9f39912617ee146f8f9c0b6aa274cd195138e21011f7c2d6e` |
| `evidence/REVIEW_INDEX.md` | 审查包索引：4 批、85 个文件、1,049,034 字节 | `a8523ea0b524920febe99907ab8f9ec9d0971fa20332449c055f44f011e42bd5` |
| `evidence/REVIEW_PACK_01.md` | 审查包第 1 批（25 个文件全文） | `1ee502b43ac986e3d495cd41a6d3b7778633fbab32d63726874ea3ad84980eee` |
| `evidence/REVIEW_PACK_02.md` | 审查包第 2 批（25 个文件全文） | `fb984b3462bbf1e501081f94892f7b5644b9b8d8c345287c4964afef6b045ce2` |
| `evidence/REVIEW_PACK_03.md` | 审查包第 3 批（25 个文件全文） | `ab38ddd7cdec9067243ba223bd55aef6d8d6965798d9c03e6963b5aa70c01e6a` |
| `evidence/REVIEW_PACK_04.md` | 审查包第 4 批（10 个文件全文） | `32cf3e0ae2f742b54280e127796361c444e9441f6b665ad7466f366741fe1b1f` |

注：`SHA256SUMS.txt` 的 9 个条目哈希值见 `MUSE_AUDIT.md` §2.3（9/9 已核对 OK）。整树指纹：`9d158ba1758cee44ee3b7bc29d08dcba624ff49715a30001b9ae58593f5f0f1a`。

### 1.2 审查与决策文件（快照 A 内含）

- `docs/reviews/INDEPENDENT_REVIEW.md` — T012 独立审查报告：结论不通过（有条件），0 P0 / 2 P1 / 11 P2；许可证无冲突。
- `docs/reviews/INDEPENDENT_REVIEW_REREVIEW.md` — T012 复审报告：结论通过，2 条 P1 均已修复并经独立复核证实，未发现新的 P0/P1，可进 T013。
- `docs/DECISIONS.md` — 决策记录 D-001～D-006：P2-1/P2-2 接受为有记录的偏离、P2-3 已知限制已披露、P2-9 勘误、T012 对 T003–T008 的 14 项裁决、其余 P2 登记为已知项。
- `handoffs/` 14 份交接文件（T001–T011、DEFECT-001 修复、P1-1 修复、P1-2 修复；T013 交接文件写于打包之后，不在快照内，见 1.3）。

### 1.3 T014 产出的文件（不在快照 A 内，随快照一并提交）

- `docs/MUSE_AUDIT.md` — 本次最终证据审计报告（需求–测试–证据矩阵、发布包核对、审计发现 OBS-T014-01、诚实限制）。
- `docs/HANDOFF.md` — 本文件（终审交接）。
- `handoffs/P014-T014.md` — T014 任务交接（验收命令结果、审计结论、未完成项）。
- `evidence/test-logs/p95-T014-audit.json` — P95 计时第二次自跑的 JSON 输出（mean 247.9ms、P95 391.9ms、pass=true）。

### 1.4 冻结规格（5 份，`SPEC_MANIFEST.json` 校验 5/5 OK）

`PROJECT_BOOK.md` / `PROJECT_BOOK.docx` / `IMPLEMENTATION_PLAN.md` / `IMPLEMENTATION_PLAN.docx` / `IDEATION_REPORT.md`（均在 source.zip 内；另有 `P014_SPEC_BUNDLE.zip`）。

## 2. 如何使用 REVIEW_PACK 原文（给 GPT 终审的操作说明）

1. **不要只看文件名。** 按工厂证据规则：若 GPT 读不到某个文件，不得假装读取——须用 `evidence/REVIEW_PACK_01–04.md` 的原文补，或在终审报告中明确标记“仅见元数据”。
2. **审查包结构：** 4 批，每批 ≤25 个文件；82 个文本文件全文在包内，3 个二进制文件（2 个 .docx + `P014_SPEC_BUNDLE.zip`）只列哈希。分批索引见 `evidence/REVIEW_INDEX.md`。
3. **优先阅读顺序（建议）：** `MUSE_AUDIT.md`（矩阵与核对结果）→ `INDEPENDENT_REVIEW_REREVIEW.md`（P1 修复复核）→ `INDEPENDENT_REVIEW.md`（原始审查）→ `DECISIONS.md`（全部接受裁决）→ `REVIEW_PACK_*`（源码原文）→ `SOURCE_MANIFEST.csv`（逐文件哈希）。
4. **关键源文件：** `src/core/formula-policy.ts`（allowlist）、`src/core/mutators.ts`（M01–M07）、`src/core/mutation-runner.ts`（分类与评分）、`src/engine/hyperformula.ts`（引擎适配，含 P1-2 修复）、`src/ui/App.tsx`（状态机，含 P1-1 修复）、`src/worker/worker-client.ts`（取消与迟到丢弃）。
5. **测试日志：** `evidence/test-logs/`（各任务验收日志、T013 干净重建日志、P95 计时 JSON）；E2E 截图：`evidence/T009-baseline-fail.png`、`evidence/T009-mutant-detail.png`。

## 3. SHA 核对方法（重要：OBS-T014-01）

`release/SHA256SUMS.txt` 的 9 个条目用的是**裸文件名**（无目录前缀），其中 4 个文件在 `release/`、5 个文件在 `evidence/`。**从单一目录执行 `sha256sum -c SHA256SUMS.txt` 无法一次全部通过**，这是清单路径写法的 P2 观察项（内容本身已核对无误，见 `MUSE_AUDIT.md` §5）。正确核对方法：

```sh
cd release && sha256sum -c <(grep -E "RELEASE_METADATA|SOURCE_MANIFEST|dist.zip|source.zip" SHA256SUMS.txt)
# 预期：4/4 OK
cd ../evidence && python3 -c "
import hashlib
sums = dict((l.split()[1], l.split()[0]) for l in open('../release/SHA256SUMS.txt'))
for n in ['REVIEW_INDEX.md','REVIEW_PACK_01.md','REVIEW_PACK_02.md','REVIEW_PACK_03.md','REVIEW_PACK_04.md']:
    h = hashlib.sha256(open(n,'rb').read()).hexdigest()
    print('OK' if h == sums[n] else 'MISMATCH', n)
"
# 预期：5/5 OK
```

或直接比对 `MUSE_AUDIT.md` §2.3 的核对表（9/9 OK）与 §2.1 的 source.zip / dist.zip 哈希值。

## 4. 已知限制与决策记录位置（终审须保留，不得淡化）

1. **Windows NOT_TESTED。** 全部测试与计时均在 Linux VM（Node v24.22.1）上运行。
2. **USER_VALUE_NOT_MEASURED。** 0 名真人参与者；频率/强度假设（每周 2–4 次、强度 4/5）未经访谈验证，不得当作市场事实。
3. **51 个未安装可选平台包的许可取自锁文件元数据**（esbuild/rollup 的非 linux-x64 变体）；升级依赖或换平台须重新审计。
4. **Golden 期望值未由 T012 全面独立重推导**（只抽查 FW-D05 与 P95 基准值 118）；48 例逐项重推导是 T004 独立会话的工作。
5. **屏幕阅读器未实测。**
6. **P95 计时只适用于冻结小规模样例与普通 CPU**，不承诺大型工作簿性能。
7. **决策记录：** 全部接受裁决与已知限制见 `docs/DECISIONS.md`（D-001～D-006），其中 D-001（平行 union）与 D-002（SPILL/LIC 按 `#ERROR!` 计）是**接受为有记录的偏离**，终审时不得当作“未发现的合同违反”。
8. **许可证：** 项目 GPL-3.0-only；HyperFormula GPL-3.0-only（`licenseKey 'gpl-v3'`）；142 个依赖中唯一的 GPL 家族依赖就是 HyperFormula；分发须遵守 GPL-3.0 义务（提供源码、保留许可声明与第三方声明）。发布包已含 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与完整源码及锁文件。

## 5. 终审关注点（建议 GPT 重点核对）

1. 两处 P1 修复是否真正闭环：P1-1（旧报告失效，`App.tsx` 的 `invalidateReport` + 新增 E2E）与 P1-2（`HyperFormulaEngine` 残留，`evaluate()` 恢复逻辑 + 3 个对照测试）——复审报告 §2–§3 有代码复核、探针与单跑证据。
2. 需求–测试–证据矩阵是否完整：`MUSE_AUDIT.md` §3（FR01–FR13、§8.2 九项门槛、§7.2 八条不变量、§5.1/§5.3/§5.4）。
3. 决策记录 D-001～D-006 的接受裁决是否合理（尤其是 D-001 平行 union 与 D-002 SPILL/LIC）。
4. 许可证：GPL-3.0-only 项目 + HyperFormula GPL-3.0-only 是否无冲突（T012 §5）。
5. OBS-T014-01（SHA 清单裸文件名）是否接受为 P2 观察项（内容无误，仅核对不便）。
6. 诚实限制（§4）是否已充分披露。

## 6. 终审流程提醒（工厂规则）

- 终审在 P014 立项对话中进行，模型与思考强度用 **极高（xhigh / Extra High，4/5）**，不是 Pro（立项才用 Pro）；每条消息末尾加“请使用谷歌云盘以及任何需要的插件，如果有了的话就算了。”
- 终审前须先把本交接 §1 的文件归档到 Drive（`agent project auto/P014-formulawitness/`），归档后做 Drive 回读验证（下载回文件并比对 SHA-256）；**Drive 回读记录待主控在归档后补记**，不在本交接内。
- 终审轮次：本立项对话内最多 5 轮（不算立项轮）；FAIL 与 EVIDENCE_INCOMPLETE 均计轮次；超 5 轮未通过则开新对话继续。
- 通过标准：GPT 明确给出 `FINAL_VERDICT: PASS`；通过后把终审报告与完成通知一并上传到 P014 Drive 文件夹，并更新 FACTORY_INDEX.md（**先从 Drive 拉取最新版并 diff 再合并**）。
- GitHub 上传须 Sam 批准；等待批准期间不停止其他工作。
