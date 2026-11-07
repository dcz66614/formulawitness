/**
 * P014-T010 E2E 测试：JSON/Markdown 导出、清空、离线资源检查
 * （真实浏览器 + 真实 Worker）。
 *
 * 覆盖（实施计划 P014-T010 验收）：
 * - 导出 schema：JSON 可解析且 schemaVersion 为 formulawitness.report/1；
 *   Markdown 含 schema、原公式与杀死率
 * - 导出前隐私提示：点导出先弹确认框（含“可能包含业务数据”），
 *   确认后才下载；取消则不下载
 * - 清空：公式/样本/期望/报告全部置空，显示 §6.2“清空完成”文案，
 *   见证区回到“尚未运行”，旧报告不再被引用（导出按钮禁用）
 * - 离线：从加载到运行完成，全程 0 外部请求；不写 localStorage
 *
 * 与 ui.spec.ts 一样：beforeAll 做一次真实运行预热，触发 vite dev
 * 首次加载 Worker + HyperFormula 的依赖优化（否则首个测试会遇到
 * 整页重载导致执行上下文被销毁）。
 */
import { expect, test, type Download, type Page } from "@playwright/test";

const ORIGIN = "http://127.0.0.1:5173";

/**
 * 读出下载文件的全文。不用 node:fs（项目未装 @types/node，
 * tsconfig 的 types 只含 vitest/globals，T004 同款限制）：
 * 用 Playwright 的 Download.createReadStream() 读流。
 */
async function downloadText(download: Download): Promise<string> {
  const stream = await download.createReadStream();
  const chunks: Array<Uint8Array> = [];
  for await (const chunk of stream as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(merged);
}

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
    // vite dev 首次加载 Worker 可能触发整页重载：重载后重试一次。
    await page.reload();
    await run();
  }
  await page.close();
});

/** 预置示例运行一次，见证区出现杀死率。 */
async function runPreset(page: Page): Promise<void> {
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });
}

test("导出 JSON：隐私确认后下载，schemaVersion 与计数正确", async ({
  page,
}) => {
  await page.goto("/");
  await runPreset(page);

  // 无确认不下载：点“导出 JSON”只弹出确认框。
  await page.getByRole("button", { name: "导出 JSON" }).click();
  const dialog = page.getByRole("alertdialog", { name: "导出确认" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("可能包含业务数据");

  // 确认后才触发下载。
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "确认导出" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("formulawitness-report.json");
  const parsed = JSON.parse(await downloadText(download)) as {
    schemaVersion: string;
    originalFormula: string;
    baseline: string;
    mutationScore: number | null;
    counts: Record<string, number>;
  };
  expect(parsed.schemaVersion).toBe("formulawitness.report/1");
  expect(parsed.originalFormula).toBe('=IF(B2>=60,"通过","补考")');
  expect(parsed.baseline).toBe("PASS");
  expect(parsed.counts.KILLED).toBe(5);
  expect(parsed.mutationScore).toBe(100);
  await expect(dialog).toBeHidden();
});

test("导出 Markdown：隐私确认后下载，含 schema、公式与杀死率", async ({
  page,
}) => {
  await page.goto("/");
  await runPreset(page);

  await page.getByRole("button", { name: "导出 Markdown" }).click();
  const dialog = page.getByRole("alertdialog", { name: "导出确认" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("可能包含业务数据");

  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "确认导出" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("formulawitness-report.md");
  const text = await downloadText(download);
  expect(text).toContain("formulawitness.report/1");
  expect(text).toContain('=IF(B2>=60,"通过","补考")');
  expect(text).toContain("变异杀死率：100%");
  expect(text).toContain("被杀死（KILLED）：5 个");
  expect(text).toContain("可能包含业务数据");
});

test("导出确认框取消：不下载", async ({ page }) => {
  await page.goto("/");
  await runPreset(page);

  await page.getByRole("button", { name: "导出 JSON" }).click();
  const dialog = page.getByRole("alertdialog", { name: "导出确认" });
  await expect(dialog).toBeVisible();
  // 取消后确认框消失，且 1 秒内无下载事件（waitForEvent 超时是
  // reject 而不是 resolve，需 catch 后再竞速）。
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toBeHidden();
  const raced = await Promise.race([
    page
      .waitForEvent("download", { timeout: 1000 })
      .then(() => "downloaded")
      .catch(() => "none"),
    new Promise((resolve) => setTimeout(() => resolve("none"), 1100)),
  ]);
  expect(raced).toBe("none");
});

test("清空试车：全部置空，旧报告不再被引用", async ({ page }) => {
  await page.goto("/");
  await runPreset(page);
  await expect(
    page.getByRole("button", { name: "导出 JSON" }),
  ).toBeEnabled();

  await page.getByRole("button", { name: "清空试车" }).click();

  // §6.2“清空完成”文案原文。
  await expect(
    page.getByText("本次试车输入已从应用状态清空；已导出的文件不受影响。"),
  ).toBeVisible();
  // 公式、样本、期望全部置空。
  await expect(page.locator("#formula-input")).toHaveValue("");
  await page.getByRole("button", { name: "样本", exact: true }).click();
  await expect(page.getByText("当前表格：1 行 × 1 列。")).toBeVisible();
  await expect(page.getByText("当前案例 0 个；期望未填 0 个。")).toBeVisible();
  // 旧报告不再被引用：见证区回到“尚未运行”，导出按钮禁用，运行禁用。
  await page.getByRole("button", { name: "见证", exact: true }).click();
  await expect(page.getByText("尚未运行。")).toBeVisible();
  await expect(page.getByText("变异杀死率：")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "导出 JSON" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "运行试车" }),
  ).toBeDisabled();
});

test("离线：全程 0 外部请求，不写 localStorage", async ({ page }) => {
  const requestUrls: string[] = [];
  page.on("request", (request) => requestUrls.push(request.url()));
  await page.goto("/");
  await runPreset(page);

  const external = requestUrls.filter(
    (url) => !url.startsWith(`${ORIGIN}/`) && url !== `${ORIGIN}/`,
  );
  expect(external).toEqual([]);
  expect(requestUrls.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
