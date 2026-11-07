import { defineConfig } from "@playwright/test";

/**
 * P014 E2E 配置（T008 建立，T011 扩展）。
 * webServer 启动 vite dev（5173），供浏览器测试加载源码模块
 * 与真实 Dedicated Worker；测试本身不依赖 UI（T009 才有）。
 */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  webServer: {
    // 显式 --host 127.0.0.1：vite 默认只绑 localhost（本机解析为
    // IPv6 ::1），127.0.0.1 的健康检查与浏览器访问会连不上。
    command: "npm run dev -- --port 5173 --strictPort --host 127.0.0.1",
    url: "http://127.0.0.1:5173/",
    reuseExistingServer: false,
    timeout: 60_000,
  },
  use: {
    baseURL: "http://127.0.0.1:5173",
  },
});
