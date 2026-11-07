/**
 * P014 公式试车台 FormulaWitness — 四阶段主 UI（T009）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §6（四栏阶段导航：公式 → 样本 →
 * 期望 → 见证；顶部边界文案；§6.2 状态文案）、§4 FR01–FR13；
 * 实施计划 P014-T009。
 *
 * 职责边界：
 * - 本文件只管理 UI 状态与 Worker 任务状态机：阶段切换、运行/取消、
 *   基线进度展示、报告展示。求值、分类、评分全部在 Worker 内复用
 *   T006/T007；变异体生成复用 T005（经 runInput.ts 组装）。
 * - 取消（cancelled）时报告为 null，UI 不更新结果，只显示“已取消”
 *   的状态提示（T008 契约）；超时时展示合成的 TIMEOUT 报告。
 * - 导出与清空（T010）：导出为显式用户操作，导出前弹出隐私提示
 *   （报告可能包含业务数据），确认后才下载；清空置空全部编辑与
 *   运行状态，显示 §6.2 的“清空完成”文案，清空后不再引用旧输入。
 */
import { useEffect, useRef, useState } from "react";
import type { BaselineResult } from "../core/compare.js";
import {
  exportFileName,
  exportReport,
  type ReportFormat,
} from "../core/report.js";
import type { Grid, Mutant, RunReport, TestCase } from "../core/types.js";
import { FormulaWorkerClient } from "../worker/worker-client.js";
import { CaseEditor } from "./CaseEditor.js";
import { buildClearedState } from "./clearTrial.js";
import {
  FormulaEditor,
  syntaxStyleToSeparator,
  type SyntaxStyle,
} from "./FormulaEditor.js";
import { GridEditor } from "./GridEditor.js";
import { PRESET_FORMULA, PRESET_GRID, presetToDrafts } from "./presets.js";
import {
  buildRunPayload,
  draftToTestCase,
  isExpectedMissing,
  type CaseDraft,
} from "./runInput.js";
import {
  BOUNDARY_BANNER,
  STAGES,
  STATUS_TEXTS,
  type StageId,
} from "./statusTexts.js";
import { WitnessPanel } from "./WitnessPanel.js";

type RunState = "idle" | "running" | "done" | "cancelled" | "timeout" | "error";

export function App(): React.JSX.Element {
  const [stage, setStage] = useState<StageId>("formula");
  const [formula, setFormula] = useState<string>(PRESET_FORMULA);
  // 语法风格（终审 R1 NEW-P2-2：项目书 line 59 承诺的 Excel / Google
  // Sheets 风格选择；默认 Excel 风格逗号分隔）。
  const [syntaxStyle, setSyntaxStyle] = useState<SyntaxStyle>("excel");
  const [grid, setGrid] = useState<Grid>(PRESET_GRID);
  const [drafts, setDrafts] = useState<CaseDraft[]>(() => presetToDrafts());
  const [report, setReport] = useState<RunReport | null>(null);
  const [reportMutants, setReportMutants] = useState<Mutant[]>([]);
  const [reportCases, setReportCases] = useState<TestCase[]>([]);
  const [baselineProgress, setBaselineProgress] =
    useState<BaselineResult | null>(null);
  const [baselineEngineVersion, setBaselineEngineVersion] = useState<
    string | null
  >(null);
  const [runState, setRunState] = useState<RunState>("idle");
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [inputIssues, setInputIssues] = useState<string[]>([]);
  // 待确认导出的格式（null = 未在导出）；导出前必须先过隐私确认。
  const [pendingExport, setPendingExport] = useState<ReportFormat | null>(
    null,
  );
  const clientRef = useRef<FormulaWorkerClient | null>(null);

  /**
   * 旧报告失效（实施计划 §7.2 不变量 6、T012 P1-1）：
   * 用户改公式/样本/Expected 后，上一份报告不再对应当前输入，
   * 必须置空报告与运行状态、回到 idle；否则见证区会继续展示旧
   * 报告与旧杀死率。运行中三个编辑器全部 disabled（FormulaEditor
   * / GridEditor / CaseEditor 均透传 disabled 到输入控件与操作按
   * 钮），输入回调不会在运行中触发，不会误触失效。
   */
  const invalidateReport = (): void => {
    setReport(null);
    setReportMutants([]);
    setReportCases([]);
    setBaselineProgress(null);
    setBaselineEngineVersion(null);
    setInputIssues([]);
    setPendingExport(null);
    setRunState("idle");
    setRunMessage(null);
  };

  /**
   * 任一输入变化时先失效旧报告（守卫：无报告且状态已是 idle 时
   * 无事可做，避免每次按键都无谓地重置运行消息）。
   */
  const handleFormulaChange = (next: string): void => {
    setFormula(next);
    if (report !== null || runState !== "idle") {
      invalidateReport();
    }
  };

  const handleGridChange = (next: Grid): void => {
    setGrid(next);
    if (report !== null || runState !== "idle") {
      invalidateReport();
    }
  };

  const handleDraftsChange = (next: CaseDraft[]): void => {
    setDrafts(next);
    if (report !== null || runState !== "idle") {
      invalidateReport();
    }
  };

  /**
   * 语法风格变化同样使旧报告失效（旧报告对应另一套参数分隔符语义）。
   */
  const handleSyntaxStyleChange = (next: SyntaxStyle): void => {
    setSyntaxStyle(next);
    if (report !== null || runState !== "idle") {
      invalidateReport();
    }
  };

  // Worker 客户端随组件创建、随卸载释放；任意时刻最多 1 个 Worker。
  useEffect(() => {
    const client = new FormulaWorkerClient({
      onProgress: (event) => {
        setBaselineProgress(event.baseline);
        setBaselineEngineVersion(event.engineVersion);
      },
    });
    clientRef.current = client;
    return () => {
      client.dispose();
      clientRef.current = null;
    };
  }, []);

  const missingExpected = drafts.filter((draft) =>
    isExpectedMissing(draft),
  ).length;
  const canRun = runState !== "running" && drafts.length > 0 && missingExpected === 0;

  const runTrial = async (): Promise<void> => {
    const client = clientRef.current;
    if (client === null || runState === "running") {
      return;
    }
    const built = buildRunPayload(
      formula,
      grid,
      drafts,
      syntaxStyleToSeparator(syntaxStyle),
    );
    if (!built.ok) {
      setInputIssues(built.issues);
      setRunMessage(STATUS_TEXTS.EXPECTED_MISSING);
      setRunState("idle");
      return;
    }
    setInputIssues([]);
    setRunMessage(null);
    setBaselineProgress(null);
    setBaselineEngineVersion(null);
    setRunState("running");
    setStage("witness");
    try {
      const outcome = await client.run(built.payload);
      if (outcome.status === "completed" && outcome.report !== null) {
        setReport(outcome.report);
        setReportMutants(built.payload.mutants);
        setReportCases(built.payload.cases);
        setRunState("done");
        setRunMessage(
          outcome.report.baseline === "PASS"
            ? "运行完成，基线通过，见下方变异见证。"
            : "运行完成，基线未通过，变异体未执行。",
        );
      } else if (outcome.status === "timeout" && outcome.report !== null) {
        // 超时：展示合成的 TIMEOUT 报告（变异体全记 TIMEOUT 或为空）。
        setReport(outcome.report);
        setReportMutants(built.payload.mutants);
        setReportCases(built.payload.cases);
        setRunState("timeout");
        setRunMessage(
          outcome.message ?? "变异执行超时，已按 TIMEOUT 记分。",
        );
      } else if (outcome.status === "cancelled") {
        // 取消：报告为 null，UI 不更新结果（保留上一份报告），只提示状态。
        setRunState("cancelled");
        setRunMessage("任务已取消，未更新结果。");
      } else {
        setRunState("error");
        setRunMessage(outcome.message ?? "任务未完成。");
      }
    } catch (error) {
      setRunState("error");
      setRunMessage(
        error instanceof Error ? error.message : "Worker 执行失败，任务未完成。",
      );
    }
  };

  const cancelTrial = (): void => {
    clientRef.current?.cancel();
  };

  const loadPreset = (): void => {
    // 加载示例即重开一次试车：旧报告不再属于当前试车，先失效。
    invalidateReport();
    setFormula(PRESET_FORMULA);
    setGrid(PRESET_GRID);
    setDrafts(presetToDrafts());
    setInputIssues([]);
    setRunMessage("已加载示例：IF 阈值分类（B2≥60 通过，否则补考）。");
  };

  /**
   * 清空试车（PROJECT_BOOK.md §3 步骤 9、§4 FR12）：
   * 编辑状态（公式、样本、期望）与运行状态（报告、变异体、基线进度、
   * 运行消息）全部置空，回到公式阶段；清空后不再引用旧输入。
   * 运行中禁用（与“加载示例”一致：先取消再清空），避免迟到结果
   * 覆盖已清空的状态。只清应用内存状态，不声称删除系统剪贴板或
   * 用户自行导出的文件（§6.2 文案原文）。
   */
  const clearTrial = (): void => {
    if (runState === "running") {
      return;
    }
    const cleared = buildClearedState();
    setFormula(cleared.formula);
    setGrid(cleared.grid);
    setDrafts(cleared.drafts);
    setReport(null);
    setReportMutants([]);
    setReportCases([]);
    setBaselineProgress(null);
    setBaselineEngineVersion(null);
    setInputIssues([]);
    setPendingExport(null);
    setStage("formula");
    setRunState("idle");
    setRunMessage(STATUS_TEXTS.CLEARED);
  };

  /** 触发浏览器下载（Blob URL，下载发起后延时释放）。 */
  const downloadBlob = (blob: Blob, fileName: string): void => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /**
   * 导出报告（PROJECT_BOOK.md §3 步骤 8、§4 FR10）：
   * 显式操作，分两步——先点“导出 JSON / Markdown”，弹出隐私提示，
   * 确认后才生成 Blob 并下载。无报告时按钮禁用，不导出空报告。
   */
  const requestExport = (format: ReportFormat): void => {
    if (report === null || runState === "running") {
      return;
    }
    setPendingExport(format);
  };

  const confirmExport = (): void => {
    if (report === null || pendingExport === null) {
      return;
    }
    const format = pendingExport;
    downloadBlob(exportReport(report, format), exportFileName(format));
    setPendingExport(null);
    setRunMessage(
      `已导出报告（${format === "json" ? "JSON" : "Markdown"}），文件为 ${exportFileName(format)}。`,
    );
  };

  const cancelExport = (): void => {
    setPendingExport(null);
  };

  // 见证区展示的案例：有报告时用报告对应的案例，否则用当前草稿转换结果。
  const witnessCases: TestCase[] =
    report !== null
      ? reportCases
      : drafts.flatMap((draft) => {
          const converted = draftToTestCase(draft);
          return converted.ok && converted.testCase !== null
            ? [converted.testCase]
            : [];
        });

  return (
    <div className="app-shell">
      <header>
        <h1>公式试车台 FormulaWitness</h1>
        <p className="boundary-banner" role="note">
          {BOUNDARY_BANNER}
        </p>
      </header>
      <nav aria-label="试车阶段">
        <ol className="stage-nav">
          {STAGES.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setStage(item.id)}
                aria-current={stage === item.id ? "step" : undefined}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="action-bar">
        <button type="button" onClick={() => void runTrial()} disabled={!canRun}>
          运行试车
        </button>{" "}
        <button
          type="button"
          onClick={cancelTrial}
          disabled={runState !== "running"}
        >
          取消
        </button>{" "}
        <button type="button" onClick={loadPreset} disabled={runState === "running"}>
          加载示例
        </button>{" "}
        <button
          type="button"
          onClick={() => requestExport("json")}
          disabled={report === null || runState === "running"}
        >
          导出 JSON
        </button>{" "}
        <button
          type="button"
          onClick={() => requestExport("markdown")}
          disabled={report === null || runState === "running"}
        >
          导出 Markdown
        </button>{" "}
        <button type="button" onClick={clearTrial} disabled={runState === "running"}>
          清空试车
        </button>
        <p role="status" className="run-status">
          {runState === "running" && "正在运行……（可点击“取消”终止）"}
          {runState !== "running" && runMessage !== null && runMessage}
          {runState === "idle" && runMessage === null && (
            <>
              {missingExpected > 0
                ? STATUS_TEXTS.EXPECTED_MISSING
                : "就绪：点击“运行试车”开始检查。"}
            </>
          )}
        </p>
      </div>
      {pendingExport !== null && (
        <div role="alertdialog" aria-label="导出确认" className="export-confirm">
          <p>
            报告包含公式、样例和结果，可能包含业务数据。确认导出
            {pendingExport === "json" ? " JSON " : " Markdown "}
            报告吗？
          </p>
          <button type="button" onClick={confirmExport}>
            确认导出
          </button>{" "}
          <button type="button" onClick={cancelExport}>
            取消
          </button>
        </div>
      )}
      {inputIssues.length > 0 && (
        <div role="alert" className="input-issues">
          <p>输入未通过校验，未执行：</p>
          <ul>
            {inputIssues.map((issue, index) => (
              <li key={index}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
      <main>
        {stage === "formula" && (
          <FormulaEditor
            formula={formula}
            onFormulaChange={handleFormulaChange}
            disabled={runState === "running"}
            syntaxStyle={syntaxStyle}
            onSyntaxStyleChange={handleSyntaxStyleChange}
          />
        )}
        {stage === "grid" && (
          <GridEditor grid={grid} onGridChange={handleGridChange} disabled={runState === "running"} />
        )}
        {stage === "cases" && (
          <CaseEditor
            drafts={drafts}
            onDraftsChange={handleDraftsChange}
            disabled={runState === "running"}
          />
        )}
        {stage === "witness" && (
          <WitnessPanel
            report={report}
            baselineProgress={runState === "running" ? baselineProgress : null}
            engineVersion={baselineEngineVersion}
            running={runState === "running"}
            cases={witnessCases}
            mutants={reportMutants}
          />
        )}
      </main>
      <footer>
        <p>
          期望值由你提供；工具不验证业务规则。变异杀死率不是业务正确率；
          原式通过当前样例不代表其他数据也正确。导出报告前会提示可能包含业务数据；
          清空只清除应用内状态，已导出的文件不受影响。
        </p>
        <p>
          当前案例 {drafts.length} 个；期望未填 {missingExpected} 个。
        </p>
      </footer>
    </div>
  );
}
