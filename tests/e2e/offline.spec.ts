/**
 * P014-T011 E2E：离线（项目书 §8.2“离线 0 外部请求”门槛的第二半：
 * Playwright 网络拦截与本地断网测试；T010 已验证同源 0 外部请求，
 * 本文件补网络拦截与断网后仍可运行）。
 *
 * - 网络拦截：除 dev 服务器同源请求外全部 abort，页面加载与一次
 *   完整试车仍成功，且外部请求列表为空。
 * - 断网：页面加载并完成一次运行（Worker chunk 已加载、Worker 已
 *   创建）后 `context.setOffline(true)`，再次运行仍成功——证明
 *   加载完成后的运行不依赖任何网络。
 *
 * 预热：与 ui.spec.ts 同款——vite dev 首次加载 Worker +
 * HyperFormula 依赖优化会整页重载一次，失败时重载重试。
 */
import { expect, test } from "@playwright/test";

const ORIGIN = "http://127.0.0.1:5173";

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto("/");
  const run = async (): Promise<void> => {
    await page.getByRole("button", { name: "运行试车" }).click();
    await expect(page.getByText("变异杀死率：")).toBeVisible({
      timeout: 30_000,
    });
  };
  try {
    await run();
  } catch {
    await page.reload();
    await run();
  }
  await page.close();
});

test("网络拦截：仅同源请求放行，应用仍可完整运行", async ({ page }) => {
  const external: string[] = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      void route.continue();
    } else {
      external.push(route.request().url());
      void route.abort();
    }
  });
  await page.goto("/");
  await expect(
    page.getByText("本工具只验证你填写的样例；不判断业务规则是否正确"),
  ).toBeVisible();
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });
  // 预置示例：基线 PASS，变异杀死率 100%（KILLED 5，见 T009 截图）。
  await expect(page.getByText("被杀死（KILLED）：5 个")).toBeVisible();
  expect(external).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});

test("断网：加载并运行一次后离线，再次运行仍成功", async ({
  page,
  context,
}) => {
  await page.goto("/");
  // 第一次运行：加载 Worker chunk、创建 Worker、拿到报告。
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });

  // 断网：此后任何网络请求都会失败；再次运行必须全程内存内完成。
  await context.setOffline(true);
  try {
    await page.getByRole("button", { name: "运行试车" }).click();
    await expect(page.getByText("变异杀死率：")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("被杀死（KILLED）：5 个")).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
