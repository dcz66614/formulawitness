# 公式试车台 FormulaWitness（P014）

**状态：T001 骨架阶段（SKELETON ONLY），尚未实现任何功能。**

- 项目书：`PROJECT_BOOK.md` 1.0.0（已冻结）
- 实施计划：`IMPLEMENTATION_PLAN.md` 1.0.0（已冻结）
- 许可证：GPL-3.0（项目冻结许可；HyperFormula 为 GPL-3.0-only 双授权之一）
- 环境与许可证据：`docs/ENVIRONMENT.md`、`docs/DEPENDENCY_AUDIT.md`
- 原始环境日志：`evidence/env-probe-2026-11-06.log`

## 当前骨架包含什么

- `package.json` / `package-lock.json`：冻结技术栈（React 19.3.1、TypeScript 5.9.3、Vite 7.3.7、HyperFormula 3.5.0）
- `tsconfig.json` / `vite.config.ts` / `vitest.config.ts`：工具链接线
- `src/main.tsx`：仅为让构建有入口的占位文件，T009 替换
- `tests/unit/skeleton.test.ts`：仅验证工具链可跑、引擎可导入并报出固定版本

## 不包含什么

- 不含任何业务算法、公式策略、变异算子、Worker、UI 组件
- `npm run test:golden`：尚无 golden 测试，属 NOT_RUN（T004）
- `npm run test:e2e`：尚无 E2E 测试，属 NOT_RUN（T011）

## 常用命令

```sh
npm run typecheck
npm test
npm run build
npm run dev
```
