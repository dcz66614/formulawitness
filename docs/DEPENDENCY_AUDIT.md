# P014 公式试车台 — 依赖与许可证审计（T001）

**审计时间：** 2026-11-06
**审计方法：** 读取 `package-lock.json`（lockfileVersion 3，142 个包条目）的 license 字段，并与 `node_modules/<包>/package.json` 的 license 字段逐一核对；未安装的可选平台包以锁文件元数据为准（见 §3）。原始逐包清单见 `evidence/license-audit-raw-2026-11-06.log`。
**项目许可：** GPL-3.0（已冻结；根目录 `LICENSE` 为 GNU GPLv3 全文，35,149 字节，取自 https://www.gnu.org/licenses/gpl-3.0.txt）。

## 1. 结论

**无冲突。全部 142 个依赖的许可均与 GPL-3.0 兼容，可继续使用 HyperFormula 3.5.0 作为首选引擎，无需替换引擎、无需 ADR、无需购买商业许可。**

许可分布：MIT 127、Apache-2.0 7、ISC 5、CC-BY-4.0 1、BSD-3-Clause 1、GPL-3.0-only 1。

唯一的 GPL 家族依赖就是 HyperFormula 本身（GPL-3.0-only），与项目 GPL-3.0 许可一致。未发现 LGPL、AGPL、SSPL、BUSL 或其他 copyleft/专有许可依赖。

## 2. 运行时依赖（进入生产包的 6 个包）

| 包 | 版本 | 许可 | 许可文件原文 | 说明 |
|---|---|---|---|---|
| hyperformula | 3.5.0 | GPL-3.0-only | `node_modules/hyperformula/LICENSE.txt`（双授权声明） | 首选引擎；本项目使用 `licenseKey: 'gpl-v3'`，即 GPLv3 选项；其 LICENSE.txt 明确写明双授权由 license key 决定，GPLv3 全文见 gnu.org |
| chevrotain | 6.5.0 | Apache-2.0 | `node_modules/chevrotain/LICENSE.txt` | HyperFormula 的运行时依赖（解析器） |
| tiny-emitter | 2.1.0 | MIT | `node_modules/tiny-emitter/LICENSE` | HyperFormula 的运行时依赖 |
| react | 19.3.1 | MIT | `node_modules/react/LICENSE` | |
| react-dom | 19.3.1 | MIT | `node_modules/react-dom/LICENSE` | |
| scheduler | 0.28.0 | MIT | `node_modules/scheduler/LICENSE` | react-dom 的运行时依赖 |

上述 6 个包的许可文本已逐字收录于根目录 `THIRD_PARTY_NOTICES.md`（19,045 字节，含各文件 SHA-256）。注：React 19 已不再依赖 `loose-envify`（锁文件中无此包），无需为其登记。

兼容性说明：MIT、Apache-2.0 均为宽松许可，与 GPL-3.0 兼容（可作为 GPL-3.0 项目的依赖分发）；Apache-2.0 的专利授权条款与 GPL-3.0 无冲突。

## 3. 全部依赖许可分布

| 许可 | 数量 | 备注 |
|---|---:|---|
| MIT | 127 | 含 51 个未安装的可选平台原生包（@esbuild/*、@rollup/* 的非 linux-x64 变体），其许可取自锁文件元数据；本平台仅安装 linux-x64 变体 |
| Apache-2.0 | 7 | @playwright/test、playwright、playwright-core、typescript、chevrotain、baseline-browser-mapping、expect-type |
| ISC | 5 | electron-to-chromium、lru-cache、picocolors、semver、yallist |
| CC-BY-4.0 | 1 | caniuse-lite（browserslist 数据，构建时依赖，不进入生产包） |
| BSD-3-Clause | 1 | source-map-js |
| GPL-3.0-only | 1 | hyperformula（唯一 GPL 家族依赖） |

非 MIT 完整清单（15 项）：

```text
@playwright/test 1.65.0 :: Apache-2.0
baseline-browser-mapping 2.11.35 :: Apache-2.0
caniuse-lite 1.0.30001823 :: CC-BY-4.0
chevrotain 6.5.0 :: Apache-2.0
electron-to-chromium 1.5.478 :: ISC
expect-type 1.4.0 :: Apache-2.0
hyperformula 3.5.0 :: GPL-3.0-only
lru-cache 5.1.1 :: ISC
picocolors 1.1.1 :: ISC
playwright 1.65.0 :: Apache-2.0
playwright-core 1.65.0 :: Apache-2.0
semver 6.3.2 :: ISC
source-map-js 1.2.2 :: BSD-3-Clause
typescript 5.9.3 :: Apache-2.0
yallist 3.1.1 :: ISC
```

## 4. 审计方法说明与局限

1. 锁文件条目 142 个（`Object.keys(packages).length` 为 143，含根条目 `""`，故实际包数为 142）。
2. 51 个可选平台包（esbuild/rollup 的非当前平台变体）未安装到 node_modules，其许可来自 npm 注册表写入锁文件的元数据；若后续在其他平台安装，应重新核对。
3. 本审计只覆盖 npm 依赖；项目不引入其他来源的代码、字体或图片资源（离线静态应用，禁止外部 CDN/远程字体）。
4. 依赖升级时须重新审计；新增依赖若引入 GPL 家族以外 copyleft 或专有许可，须走 ADR。
