/**
 * P014 公式试车台 — 变异见证区（T009）
 *
 * 项目书 §6.1：原式基线卡、变异体分类条、可展开的 mutant 详情、
 * 触发案例表格。项目书 §5.4：只有原公式通过全部样例时才显示
 * 变异杀死率；否则只显示 counts，不展示百分比。
 * 全部状态均用文字表达，不只靠颜色（FR13）。
 */
import type { BaselineResult } from "../core/compare.js";
import type {
  Mutant,
  MutantResult,
  MutantStatus,
  RunReport,
  TestCase,
} from "../core/types.js";
import { formatValue } from "./format.js";
import { STATUS_TEXTS } from "./statusTexts.js";

const STATUS_LABELS: Record<MutantStatus, string> = {
  KILLED: "被杀死",
  SURVIVED: "存活",
  INVALID: "无效",
  TIMEOUT: "超时",
  EQUIVALENT_SUSPECTED: "疑似等价",
};

const STATUS_ORDER: MutantStatus[] = [
  "KILLED",
  "SURVIVED",
  "INVALID",
  "TIMEOUT",
  "EQUIVALENT_SUSPECTED",
];

interface WitnessPanelProps {
  /** 已完成的报告；运行中为 null。 */
  report: RunReport | null;
  /** Worker 发来的基线进度（尽早展示逐例对照）；未收到时为 null。 */
  baselineProgress: BaselineResult | null;
  engineVersion: string | null;
  running: boolean;
  /** 用于在杀死见证中展示触发案例的 formulaCell 与备注。 */
  cases: TestCase[];
  /** 本次任务生成的变异体（用于详情中展示变异公式与解释）。 */
  mutants: Mutant[];
}

export function WitnessPanel({
  report,
  baselineProgress,
  engineVersion,
  running,
  cases,
  mutants,
}: WitnessPanelProps): React.JSX.Element {
  const baseline: BaselineResult | null =
    report !== null
      ? { status: report.baseline, cases: report.cases }
      : baselineProgress;
  const caseById = new Map(cases.map((testCase) => [testCase.id, testCase]));
  const mutantById = new Map(mutants.map((mutant) => [mutant.id, mutant]));

  return (
    <section aria-labelledby="witness-heading">
      <h2 id="witness-heading">见证</h2>
      {report === null && baselineProgress === null && !running && (
        <p>尚未运行。填写公式、样本与期望后，点击“运行试车”。</p>
      )}
      {running && baselineProgress === null && (
        <p role="status">正在运行基线检查……</p>
      )}
      {running && baselineProgress !== null && (
        <p role="status">基线已出，正在执行变异体……</p>
      )}

      {baseline !== null && (
        <>
          <h3>原式基线</h3>
          <p role="status">
            {baseline.status === "PASS" && STATUS_TEXTS.BASELINE_PASSED}
            {baseline.status === "FAIL" && STATUS_TEXTS.BASELINE_FAILED}
            {baseline.status === "INCOMPLETE" &&
              `基线未完成：${baseline.reason ?? "输入或公式未通过校验"}。`}
            {baseline.status === "FAIL" && "（界面状态：BASELINE_FAILED）"}
          </p>
          {baseline.cases.length > 0 && (
            <table>
              <caption>逐例对照（实际结果 vs 期望结果）</caption>
              <thead>
                <tr>
                  <th scope="col">案例</th>
                  <th scope="col">公式位置</th>
                  <th scope="col">实际结果</th>
                  <th scope="col">期望结果</th>
                  <th scope="col">结果</th>
                </tr>
              </thead>
              <tbody>
                {baseline.cases.map((result) => {
                  const testCase = caseById.get(result.caseId);
                  return (
                    <tr key={result.caseId}>
                      <td>{result.caseId}</td>
                      <td>{testCase?.formulaCell ?? "—"}</td>
                      <td>{formatValue(result.actual)}</td>
                      <td>{formatValue(result.expected)}</td>
                      <td>{result.pass ? "通过" : "未通过"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}

      {report !== null && (
        <>
          <h3>变异体分类</h3>
          <p>
            引擎版本：{report.engineVersion}
            {engineVersion !== null &&
              engineVersion !== report.engineVersion &&
              `（进度消息版本：${engineVersion}）`}
            ；原公式：<code>{report.originalFormula}</code>
          </p>
          <ul>
            {STATUS_ORDER.map((status) => (
              <li key={status}>
                {STATUS_LABELS[status]}（{status}）：{report.counts[status]} 个
                {status === "KILLED" && report.counts[status] > 0 && (
                  <>——{STATUS_TEXTS.MUTANT_KILLED}</>
                )}
                {status === "SURVIVED" && report.counts[status] > 0 && (
                  <>——{STATUS_TEXTS.MUTANT_SURVIVED}</>
                )}
                {status === "INVALID" && report.counts[status] > 0 && (
                  <>——{STATUS_TEXTS.MUTANT_INVALID}</>
                )}
              </li>
            ))}
          </ul>
          {report.baseline === "PASS" && report.mutationScore !== null ? (
            <p role="status">
              变异杀死率：{report.mutationScore.toFixed(2)}%（被杀死{" "}
              {report.counts.KILLED} 个 / 存活 {report.counts.SURVIVED}{" "}
              个；无效、超时、疑似等价不计入分母）
            </p>
          ) : (
            <p role="status">
              未计算变异杀死率
              {report.baseline !== "PASS"
                ? "（原公式未通过全部样例，见上方基线状态）"
                : "（无可计分的变异体）"}
              。各分类计数见上方列表。
            </p>
          )}
          {report.counts.TIMEOUT > 0 && (
            <p role="status">
              有 {report.counts.TIMEOUT} 个变异体超时（TIMEOUT），不进入
              mutation score 分母。
            </p>
          )}

          <h3>变异体详情</h3>
          {report.mutants.length === 0 ? (
            <p>本次运行没有变异体结果（基线未通过时变异体不执行）。</p>
          ) : (
            <ol>
              {report.mutants.map((mutant) => (
                <li key={mutant.mutantId}>
                  <MutantDetail
                    mutant={mutant}
                    mutantDef={mutantById.get(mutant.mutantId)}
                    caseById={caseById}
                  />
                </li>
              ))}
            </ol>
          )}

          <h3>报告说明</h3>
          <ul>
            {report.limitations.map((limitation, index) => (
              <li key={index}>{limitation}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function MutantDetail({
  mutant,
  mutantDef,
  caseById,
}: {
  mutant: MutantResult;
  mutantDef: Mutant | undefined;
  caseById: Map<string, TestCase>;
}): React.JSX.Element {
  const killedCase =
    mutant.killedByCaseId !== null
      ? caseById.get(mutant.killedByCaseId)
      : undefined;
  return (
    <details>
      <summary>
        {mutant.mutantId}：{STATUS_LABELS[mutant.status]}（{mutant.status}）
        {mutant.killedByCaseId !== null &&
          `，由案例 ${mutant.killedByCaseId} 杀死`}
      </summary>
      {mutantDef !== undefined && (
        <>
          <p>
            变异公式：<code>{mutantDef.formula}</code>
          </p>
          <p>{mutantDef.explanation}</p>
        </>
      )}
      <p>{mutant.reason}</p>
      {mutant.status === "KILLED" && mutant.killedByCaseId !== null && (
        <table>
          <caption>杀死见证：触发案例的变异结果 vs 期望结果</caption>
          <thead>
            <tr>
              <th scope="col">触发案例</th>
              <th scope="col">公式位置</th>
              <th scope="col">变异结果</th>
              <th scope="col">期望结果</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{mutant.killedByCaseId}</td>
              <td>{killedCase?.formulaCell ?? "—"}</td>
              <td>{mutant.actual !== null ? formatValue(mutant.actual) : "—"}</td>
              <td>
                {mutant.expected !== null ? formatValue(mutant.expected) : "—"}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </details>
  );
}
