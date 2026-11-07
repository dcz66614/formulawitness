/**
 * P014-T009 E2E 测试：四阶段主 UI（真实浏览器 + 真实 Worker）。
 *
 * 覆盖（实施计划 P014-T009 验收）：
 * - 边界文案与四阶段导航始终可见
 * - 键盘流程：Tab 首焦点、Enter 切换阶段、Enter 运行、Enter 展开变异详情
 * - baseline fail：期望值改错 → BASELINE_FAILED 文案、不显示变异杀死率
 * - mutant detail：展开 KILLED 变异体，见证表含触发案例与 actual/expected
 * - 取消：CPU 节流下运行中取消 → “任务已取消”、上一份报告保留、重建后可再跑
 *
 * 与 T008 的 worker.spec.ts 一样：beforeAll 做一次真实运行预热，
 * 触发 vite dev 首次加载 Worker + HyperFormula 的依赖优化（否则首个
 * 测试会遇到整页重载导致执行上下文被销毁）。
 */
import { expect, test } from "@playwright/test";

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

test("边界文案与四阶段导航", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByText("本工具只验证你填写的样例；不判断业务规则是否正确"),
  ).toBeVisible();
  for (const stage of ["公式", "样本", "期望", "见证"]) {
    await expect(
      page.getByRole("button", { name: stage, exact: true }),
    ).toBeVisible();
  }
  // 预置示例已填入公式框。
  await expect(page.locator("#formula-input")).toHaveValue(
    '=IF(B2>=60,"通过","补考")',
  );
  await expect(
    page.getByRole("button", { name: "运行试车" }),
  ).toBeEnabled();
});

test("键盘流程：Tab 首焦点、Enter 切换阶段与运行", async ({ page }) => {
  await page.goto("/");
  // 首个 Tab 落在第一个阶段按钮上（可键盘到达，无鼠标依赖）。
  await page.keyboard.press("Tab");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.textContent))
    .toBe("公式");

  // 键盘切换到“样本”阶段。
  await page.getByRole("button", { name: "样本", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "样本" }),
  ).toBeVisible();

  // 键盘激活“运行试车”，运行完成自动切到见证阶段。
  await page.getByRole("button", { name: "运行试车" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("heading", { name: "见证" }),
  ).toBeVisible();
});

test("baseline fail：期望值改错 → BASELINE_FAILED，不显示杀死率", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "期望", exact: true }).click();
  // 案例 c1（B2=60）的期望由“通过”改成“补考”，原式必然失败。
  await page.locator("#case-0-expected").fill("补考");
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(
    page.getByText("原公式与至少一个期望样例不一致；尚未计算测试集强度。"),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("（界面状态：BASELINE_FAILED）")).toBeVisible();
  await expect(page.getByText("变异杀死率：")).toHaveCount(0);
  await expect(page.getByText("未计算变异杀死率")).toBeVisible();
  await page.screenshot({ path: "evidence/T009-baseline-fail.png" });
});

test("mutant detail：展开 KILLED 变异体，见证表含触发案例", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });
  const firstKilled = page
    .locator("details", { has: page.locator("summary", { hasText: "KILLED" }) })
    .first();
  await expect(firstKilled.locator("summary")).toBeVisible();
  // 键盘展开详情（summary 原生支持 Enter 切换）。
  await firstKilled.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(
    firstKilled.getByText("杀死见证：触发案例的变异结果 vs 期望结果"),
  ).toBeVisible();
  await expect(firstKilled.getByText("变异公式：")).toBeVisible();
  await page.screenshot({ path: "evidence/T009-mutant-detail.png" });
});

test("取消：运行中取消 → 已取消提示、报告保留、重建后可再跑", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  // 重负载场景（DEFECT-001 修复后必须用大表：小表上每次求值约
  // 0.3ms，30 变异体 × 30 案例的运行窗口不足 1 秒，取消点击落下时
  // 运行已结束，旧测试因此失效；200×20 全范围 SUM 单次求值约
  // 7.6ms，31 变异体 × 30 案例 ≈ 930 次求值，窗口约 7 秒）。
  // 公式 =SUM(A3:T200)+1+2+...+10：A3:T200 为 198 行 × 20 列共
  // 3960 个 1，常量 1..10 之和 55，期望值 4015；公式放在 C2，
  // 引用范围从第 3 行起，不含自身，无自引用。
  const tsv = Array.from({ length: 200 }, () =>
    Array.from({ length: 20 }, () => "1").join("\t"),
  ).join("\n");
  await page.getByRole("button", { name: "样本", exact: true }).click();
  await page.locator("#tsv-input").fill(tsv);
  await page.getByRole("button", { name: "应用 TSV" }).click();
  await expect(
    page.getByText("已应用 TSV：200 行 × 20 列。"),
  ).toBeVisible();
  await page.getByRole("button", { name: "期望", exact: true }).click();
  for (const id of ["c2", "c3", "c4", "c5"]) {
    await page.getByRole("button", { name: `删除案例 ${id}` }).click();
  }
  await page.locator("#case-0-expected-kind").selectOption("number");
  await page.locator("#case-0-expected").fill("4015");
  for (let index = 1; index <= 29; index++) {
    await page.getByRole("button", { name: "添加案例" }).click();
    await page
      .locator(`#case-${index}-expected-kind`)
      .selectOption("number");
    await page.locator(`#case-${index}-expected`).fill("4015");
  }
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page
    .locator("#formula-input")
    .fill("=SUM(A3:T200)+1+2+3+4+5+6+7+8+9+10");

  // 先跑一次拿到报告（score 100），作为取消后“报告保留”的对照。
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 60_000,
  });

  // 运行与取消同时发出：取消点击会等待按钮变为可用后立即落下，
  // 落在运行窗口内（重负载保证窗口约 1–3 秒）。
  await Promise.all([
    page.getByRole("button", { name: "运行试车" }).click(),
    page.getByRole("button", { name: "取消" }).click(),
  ]);
  await expect(page.getByText("任务已取消，未更新结果。")).toBeVisible({
    timeout: 10_000,
  });
  // 上一份报告保留（仍显示杀死率），未被取消的任务覆盖。
  await expect(page.getByText("变异杀死率：")).toBeVisible();

  // Worker 已重建：再跑一次仍能成功。
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });
});

test("改输入后旧报告失效：运行 → 改公式/改期望 → 见证区不再展示旧报告", async ({
  page,
}) => {
  await page.goto("/");
  // 先跑一次预置示例，拿到 100% 杀死率的报告。
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });

  // 改公式（B2>=60 → B2>60，真实变化）：旧报告必须失效。
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page
    .locator("#formula-input")
    .fill('=IF(B2>60,"通过","补考")');
  await page.getByRole("button", { name: "见证", exact: true }).click();
  await expect(page.getByText("变异杀死率：")).toHaveCount(0);
  await expect(page.getByText("运行完成，基线通过")).toHaveCount(0);
  await expect(
    page.getByText("尚未运行。填写公式、样本与期望后，点击“运行试车”。"),
  ).toBeVisible();
  await expect(
    page.getByText("就绪：点击“运行试车”开始检查。"),
  ).toBeVisible();

  // 公式改回原式再跑一次，报告重新出现。
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page
    .locator("#formula-input")
    .fill('=IF(B2>=60,"通过","补考")');
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("变异杀死率：")).toBeVisible({
    timeout: 30_000,
  });

  // 改期望（案例 c1 的期望由“通过”改成“补考”）：旧报告同样失效。
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-0-expected").fill("补考");
  await page.getByRole("button", { name: "见证", exact: true }).click();
  await expect(page.getByText("变异杀死率：")).toHaveCount(0);
  await expect(page.getByText("运行完成，基线通过")).toHaveCount(0);
  await expect(
    page.getByText("尚未运行。填写公式、样本与期望后，点击“运行试车”。"),
  ).toBeVisible();
});

test("P1-3：FW-B04 经真实 UI 输入路径重现——A2 输入单个空格仍判“有值”", async ({
  page,
}) => {
  await page.goto("/");
  // 只留案例 c1（formulaCell C2），其余删除。
  await page.getByRole("button", { name: "期望", exact: true }).click();
  for (const id of ["c2", "c3", "c4", "c5"]) {
    await page.getByRole("button", { name: `删除案例 ${id}` }).click();
  }
  // A2 输入单个空格 " "（修复前会被 trim 成 null，走“空”分支而 FAIL）。
  await page.getByRole("button", { name: "样本", exact: true }).click();
  await page.getByLabel("第2行A列").fill(" ");
  await expect(page.getByLabel("第2行A列")).toHaveValue(" ");
  // 公式与期望按 Golden FW-B04 填写。
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page
    .locator("#formula-input")
    .fill('=IF(A2="","空","有值")');
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-0-expected").fill("有值");
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("运行完成，基线通过")).toBeVisible({
    timeout: 30_000,
  });
});

test("P1-3：FW-B03 经真实 UI 输入路径重现——A2 留空仍判“空”", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "期望", exact: true }).click();
  for (const id of ["c2", "c3", "c4", "c5"]) {
    await page.getByRole("button", { name: `删除案例 ${id}` }).click();
  }
  // A2 留空即空白 null；Excel 语义下空白等于 ""，公式走“空”分支。
  // 注：空字符串 "" 本身无法经输入框输入（与 Excel 单元格一致），
  // 本测试复现的是 FW-B03 的公式与期望，A2 以空白表达。
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page
    .locator("#formula-input")
    .fill('=IF(A2="","空","有值")');
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-0-expected").fill("空");
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("运行完成，基线通过")).toBeVisible({
    timeout: 30_000,
  });
});

test("P1-3：期望值可显式表达空字符串与纯空格", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "期望", exact: true }).click();
  for (const id of ["c2", "c3", "c4", "c5"]) {
    await page.getByRole("button", { name: `删除案例 ${id}` }).click();
  }
  // 场景一：期望值为空字符串 ""（勾选复选框）。
  await page.getByRole("button", { name: "样本", exact: true }).click();
  await page.getByLabel("第2行A列").fill("2");
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page.locator("#formula-input").fill('=IF(A2=1,"x","")');
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-0-expected-empty").check();
  await expect(page.locator("#case-0-expected")).toBeDisabled();
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("运行完成，基线通过")).toBeVisible({
    timeout: 30_000,
  });

  // 场景二：期望值为纯空格 " "（直接输入，不再被当作“未填写”）。
  await page.goto("/");
  await page.getByRole("button", { name: "期望", exact: true }).click();
  for (const id of ["c2", "c3", "c4", "c5"]) {
    await page.getByRole("button", { name: `删除案例 ${id}` }).click();
  }
  await page.getByRole("button", { name: "样本", exact: true }).click();
  await page.getByLabel("第2行A列").fill(" ");
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page.locator("#formula-input").fill('=IF(A2=" "," ","其他")');
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-0-expected").fill(" ");
  await expect(
    page.getByRole("button", { name: "运行试车" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("运行完成，基线通过")).toBeVisible({
    timeout: 30_000,
  });
});

test("P1-3：inputPatch 的值不被静默修剪——B2=空格", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "期望", exact: true }).click();
  for (const id of ["c2", "c3", "c4", "c5"]) {
    await page.getByRole("button", { name: `删除案例 ${id}` }).click();
  }
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page.locator("#formula-input").fill('=IF(B2=" ","空格","其他")');
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-0-expected").fill("空格");
  await page.locator("#case-0-patches").fill("B2= ");
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("运行完成，基线通过")).toBeVisible({
    timeout: 30_000,
  });
});

test("NEW-P2-2：语法风格选择器——Sheets 风格用分号分隔参数", async ({
  page,
}) => {
  await page.goto("/");
  // 切到 Sheets 风格：预置的逗号公式应立即报不支持。
  await page.locator("#syntax-style").selectOption("sheets");
  await expect(
    page.getByText("函数 IF 的参数之间请用分号分隔"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "运行试车" }),
  ).toBeEnabled();
  // 改成分号公式：校验通过，运行基线通过。
  await page
    .locator("#formula-input")
    .fill('=IF(B2>=60;"通过";"补考")');
  await expect(page.getByText("公式可用。")).toBeVisible();
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText("运行完成，基线通过")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("变异杀死率：")).toBeVisible();
  // 切回 Excel 风格：分号公式报不支持，旧报告已失效。
  await page.getByRole("button", { name: "公式", exact: true }).click();
  await page.locator("#syntax-style").selectOption("excel");
  await expect(
    page.getByText("函数 IF 的参数之间请用逗号分隔"),
  ).toBeVisible();
  await page.getByRole("button", { name: "见证", exact: true }).click();
  await expect(page.getByText("变异杀死率：")).toHaveCount(0);
  await expect(
    page.getByText("尚未运行。填写公式、样本与期望后，点击“运行试车”。"),
  ).toBeVisible();
});

test("P2-6：两个案例同 id 时输入不串位，运行被重复 id 拦截", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "期望", exact: true }).click();
  await page.locator("#case-1-id").fill("c1");
  // 两个案例的期望输入仍各归其位（React key 冲突会串位）。
  await expect(page.locator("#case-0-expected")).toHaveValue("通过");
  await expect(page.locator("#case-1-expected")).toHaveValue("补考");
  await page.getByRole("button", { name: "运行试车" }).click();
  await expect(page.getByText(/测试案例 id.*重复/)).toBeVisible();
  await expect(page.getByText("变异杀死率：")).toHaveCount(0);
});

test("P2-11：改单元格后 TSV 文本框同步刷新，不再残留旧 TSV", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "样本", exact: true }).click();
  await page.getByLabel("第2行A列").fill("99");
  await expect(page.locator("#tsv-input")).toHaveValue(/99/);
});
