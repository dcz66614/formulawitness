/**
 * P014-T010 测试：报告导出（report.ts 导出部分）。
 *
 * 验收依据：PROJECT_BOOK.md §7.4 `exportReport(report, format): Blob`、
 * §4 FR10（显式导出、版本化 schema、隐私提醒）、§7.3（RunReport）。
 * JSON 与 Markdown 导出同一份报告；Markdown 为确定性输出。
 */
import { describe, expect, it } from "vitest";
import {
  buildRunReport,
  exportFileName,
  exportReport,
  renderReportMarkdown,
} from "../../src/core/report.js";
import type { MutantResult, RunReport } from "../../src/core/types.js";

function mutantResult(
  mutantId: string,
  status: MutantResult["status"],
): MutantResult {
  return {
    mutantId,
    status,
    killedByCaseId: status === "KILLED" ? "c1" : null,
    actual: status === "KILLED" ? "补考" : null,
    expected: status === "KILLED" ? "通过" : null,
    reason: "测试构造：比较边界",
  };
}

/** 一份基线通过的报告：K=2、S=1、INVALID=1，score = 200/3。 */
function passingReport(): RunReport {
  return buildRunReport({
    engineVersion: "3.5.0",
    originalFormula: '=IF(B2>=60,"通过","补考")',
    baseline: {
      status: "PASS",
      cases: [
        { caseId: "c1", actual: "通过", expected: "通过", pass: true },
        { caseId: "c2", actual: "补考", expected: "补考", pass: true },
      ],
    },
    mutants: [
      mutantResult("M01-001", "KILLED"),
      mutantResult("M02-001", "KILLED"),
      mutantResult("M07-001", "SURVIVED"),
      mutantResult("M06-001", "INVALID"),
    ],
    limitations: ["期望值由用户提供；工具不验证业务规则。"],
  });
}

/** 一份基线失败的报告：score 必须为 null，不展示百分比。 */
function failingReport(): RunReport {
  return buildRunReport({
    engineVersion: "3.5.0",
    originalFormula: "=A2+B2",
    baseline: {
      status: "FAIL",
      cases: [
        { caseId: "c1", actual: 3, expected: 4, pass: false },
        { caseId: "c2", actual: 5, expected: 5, pass: true },
      ],
    },
    mutants: [],
    limitations: ["基线未通过，未执行变异体。"],
  });
}

describe("exportFileName", () => {
  it("JSON 与 Markdown 各一个固定文件名", () => {
    expect(exportFileName("json")).toBe("formulawitness-report.json");
    expect(exportFileName("markdown")).toBe("formulawitness-report.md");
  });
});

describe("exportReport JSON", () => {
  it("Blob 类型为 application/json，内容与报告逐字一致", async () => {
    const report = passingReport();
    const blob = exportReport(report, "json");
    expect(blob.type).toBe("application/json");
    expect(JSON.parse(await blob.text())).toEqual(report);
  });

  it("含版本化 schema（formulawitness.report/1）与五类计数", async () => {
    const blob = exportReport(passingReport(), "json");
    const parsed = JSON.parse(await blob.text()) as RunReport;
    expect(parsed.schemaVersion).toBe("formulawitness.report/1");
    expect(parsed.counts).toEqual({
      KILLED: 2,
      SURVIVED: 1,
      INVALID: 1,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
    expect(parsed.mutationScore).toBeCloseTo(200 / 3, 12);
  });

  it("基线失败的报告：score 为 null，不伪造成百分比", async () => {
    const blob = exportReport(failingReport(), "json");
    const parsed = JSON.parse(await blob.text()) as RunReport;
    expect(parsed.baseline).toBe("FAIL");
    expect(parsed.mutationScore).toBeNull();
  });
});

describe("exportReport Markdown", () => {
  it("Blob 类型为 text/markdown，含 schema、公式、引擎版本", async () => {
    const blob = exportReport(passingReport(), "markdown");
    expect(blob.type).toBe("text/markdown");
    const text = await blob.text();
    expect(text).toContain("formulawitness.report/1");
    expect(text).toContain('=IF(B2>=60,"通过","补考")');
    expect(text).toContain("3.5.0");
  });

  it("含逐例对照、五类计数与杀死率（不只展示百分比）", async () => {
    const text = await exportReport(passingReport(), "markdown").text();
    expect(text).toContain("c1");
    expect(text).toContain("被杀死（KILLED）：2 个");
    expect(text).toContain("存活（SURVIVED）：1 个");
    expect(text).toContain("无效（INVALID）：1 个");
    expect(text).toContain("变异杀死率：");
    // score 按 K/(K+S)×100% 计算：(2/3)*100，注意与 200/3 的浮点
    // 最短表示不同（66.66666666666666 vs 66.66666666666667）。
    expect(text).toContain(String((2 / 3) * 100));
  });

  it("KILLED 有杀死见证（触发案例、变异结果、期望结果）", async () => {
    const text = await exportReport(passingReport(), "markdown").text();
    expect(text).toContain("M01-001");
    expect(text).toContain("杀死案例：c1");
    expect(text).toContain("变异结果 补考");
    expect(text).toContain("期望结果 通过");
  });

  it("含 limitations 全文与隐私提醒", async () => {
    const text = await exportReport(passingReport(), "markdown").text();
    expect(text).toContain("期望值由用户提供；工具不验证业务规则。");
    expect(text).toContain("可能包含业务数据");
  });

  it("基线失败：写明未计算杀死率，不展示百分比", async () => {
    const text = await exportReport(failingReport(), "markdown").text();
    expect(text).toContain("基线：FAIL");
    expect(text).toContain("未计算");
    expect(text).not.toContain("变异杀死率：100");
    expect(text).toContain("无变异体");
  });

  it("同一报告两次导出逐字相同（确定性）", async () => {
    const report = passingReport();
    const first = await exportReport(report, "markdown").text();
    const second = await exportReport(report, "markdown").text();
    expect(first).toBe(second);
    expect(renderReportMarkdown(report)).toBe(first);
  });

  it("含竖线的字符串期望值不破坏表格", async () => {
    const report = passingReport();
    const piped: RunReport = {
      ...report,
      cases: [
        { caseId: "c1", actual: "A|B", expected: "A|B", pass: true },
      ],
    };
    const text = renderReportMarkdown(piped);
    expect(text).toContain("A\\|B");
  });
});
