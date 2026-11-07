/**
 * P014-T004 测试专用：JSON 模块的类型声明。
 *
 * 项目未安装 @types/node（T001 锁定），且 tsconfig 的 `types` 限定为
 * vitest/globals，因此测试文件不能 import "node:fs" 等模块。
 * Vite 原生支持 import JSON 文件；本声明只让 tsc 接受
 * `import ... from "./GOLDEN_FORMULAS.json"` 这种写法，
 * 不改动 tsconfig、package.json 或任何生产代码。
 * 导入值一律按 unknown 处理，调用方自行收窄类型。
 */
declare module "*.json" {
  const value: unknown;
  export default value;
}
