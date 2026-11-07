/**
 * P014 公式试车台 FormulaWitness — 批量变异执行、分类与见证（T007）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.3（变异算子冻结表；M06 仅当
 * 测试案例覆盖至少两个不同 formulaCell 位置时启用，否则记为 INVALID）、
 * §5.4（评分公式与分母规则）、§7.3（Mutant、MutantResult、RunReport）、
 * §7.4（API 契约 runMutationSuite：必须在 baseline === PASS 时才进入
 * 变异执行）；§4（FR05 基线门禁、FR06–FR09 变异生成/执行/见证/存活
 * 提示）；实施计划 §2.3、§4（P014-T007）、§7.2（不变量 1–5）。
 *
 * 职责边界：
 * - 本文件只做变异执行与分类：基线门禁、逐变异体逐案例执行、
 *   KILLED/SURVIVED/INVALID/TIMEOUT/EQUIVALENT_SUSPECTED 五类分类、
 *   杀死见证、报告组装（委托 report.ts）。不做变异生成（T005）、
 *   不做基线比较规则（T006 compareValues）、不写 UI、不写 Worker
 *   协议（T008）。
 * - 杀死判定是“变异结果与用户期望值不一致”，不是“变异结果与原式
 *   不一致”（项目书 §5.4）。每个 KILLED 必须记录 killedByCaseId
 *   与该案例的 actual/expected（见证可追溯，计划 §7.2 不变量 2）。
 * - 等价疑似判定是“变异体在所有测试输入上的结果与原式结果相同”，
 *   按 T006 的同一比较规则（compareValues，数字容差 1e-9）判定；
 *   它不是一般等价性证明（见 limitations）。
 * - 同步执行无中断式超时判定：TIMEOUT 只由 Worker 层（T008）产出，
 *   本层不产出 TIMEOUT，counts 中 TIMEOUT 恒为 0，见 limitations。
 *
 * M06 的处理（项目书 §5.3/§7.4 + handoffs/P014-T005.md §7）：
 * - generateMutants 在调用方未声明 ≥2 个不同 formulaCell 位置时
 *   不生成 M06（冻结的 Mutant 类型无状态字段，生成器无法直接记
 *   INVALID）。因此本 runner 在执行前用 m06Eligibility() 判定：
 *   未启用时，传入列表中的 M06 变异体直接记 INVALID；同时用
 *   “强制启用”再生成一次，找出本应存在的 M06 变异体，也记为
 *   INVALID（按规范化公式去重，不重复记）。这样报告的 INVALID
 *   计数如实反映“本应有但因覆盖不足而未启用”的 M06。
 */
import { ENGINE_VERSION, EvaluationSession } from "../engine/hyperformula.js";
import {
  applyInputPatch,
  compareValues,
  runBaseline,
} from "./compare.js";
import { m06Eligibility, generateMutants, normalizeFormula } from "./mutators.js";
import { buildRunReport } from "./report.js";
import {
  DEFAULT_FORMULA_CELL,
  MUTANT_OPERATORS,
  type Grid,
  type Mutant,
  type MutantResult,
  type RunReport,
  type TestCase,
  type Value,
} from "./types.js";
import { gridBoundsOf, validateMutants } from "./validate.js";
import {
  policyForArgumentSeparator,
  validateFormula,
  type ArgumentSeparator,
} from "./formula-policy.js";

// ---------------------------------------------------------------------------
// 值格式化（用于分类原因）
// ---------------------------------------------------------------------------

/** 把 Value 渲染为人类可读的短文本（用于 reason，不做业务判断）。 */
function formatValue(value: Value): string {
  if (value === null) {
    return "空白";
  }
  if (typeof value === "object") {
    return value.error;
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  return String(value);
}

// ---------------------------------------------------------------------------
// 纯分类函数（可独立测试，不依赖引擎）
// ---------------------------------------------------------------------------

/** 单个变异体在单个测试案例上的三方观测值。 */
export interface MutantCaseObservation {
  /** 测试案例 id。 */
  caseId: string;
  /** 变异体在该案例上的实际结果。 */
  mutantActual: Value;
  /** 原式在该案例上的实际结果（基线已通过时即约等于期望值）。 */
  originalActual: Value;
  /** 用户填写的期望值。 */
  expected: Value;
}

/**
 * 纯分类：按三方观测值把一个变异体归入五类之一（分类完备）。
 *
 * 判定顺序（项目书 §5.3/§5.4）：
 * 1. 任一案例上变异结果与期望值不一致 → KILLED，killedByCaseId
 *    为首个不一致的案例，actual/expected 为该案例的变异结果与
 *    期望值（见证）。杀死判定只看变异结果 vs 期望值。
 * 2. 全部案例上变异结果与原式结果相同（按 compareValues）→
 *    EQUIVALENT_SUSPECTED（疑似等价，未做一般等价性证明）。
 * 3. 其余（全部案例符合期望，但至少一例与原式结果不同）→
 *    SURVIVED。
 *
 * actual/expected 仅在 KILLED 时承载杀死见证；SURVIVED 与
 * EQUIVALENT_SUSPECTED 时为 null（无单一杀死案例），原因字符串
 * 说明判定依据。
 */
export function classifyMutantResult(
  mutantId: string,
  observations: MutantCaseObservation[],
): MutantResult {
  for (const obs of observations) {
    if (!compareValues(obs.mutantActual, obs.expected).equal) {
      return {
        mutantId,
        status: "KILLED",
        killedByCaseId: obs.caseId,
        actual: obs.mutantActual,
        expected: obs.expected,
        reason: `案例 ${obs.caseId}：变异结果 ${formatValue(obs.mutantActual)} 与期望 ${formatValue(obs.expected)} 不一致（原式结果 ${formatValue(obs.originalActual)}）`,
      };
    }
  }
  const differing = observations.filter(
    (obs) => !compareValues(obs.mutantActual, obs.originalActual).equal,
  );
  if (differing.length === 0) {
    return {
      mutantId,
      status: "EQUIVALENT_SUSPECTED",
      killedByCaseId: null,
      actual: null,
      expected: null,
      reason: `变异体在全部 ${String(observations.length)} 个测试案例上的结果与原式相同，疑似等价（未做一般等价性证明）`,
    };
  }
  return {
    mutantId,
    status: "SURVIVED",
    killedByCaseId: null,
    actual: null,
    expected: null,
    reason: `变异体在全部 ${String(observations.length)} 个测试案例上均符合期望，但至少在案例 ${differing.map((obs) => obs.caseId).join("、")} 上的结果与原式不同，测试集未能区分该变异体`,
  };
}

// ---------------------------------------------------------------------------
// M06 未启用时的 INVALID 合成
// ---------------------------------------------------------------------------

/**
 * 找出“若 M06 已启用本应存在”的 M06 变异体，并记为 INVALID。
 *
 * 做法：用两个不同的 formulaCell 位置强制启用 M06 再生成一次，
 * 只取其中算子为 M06 的变异体；按规范化公式与 id 双重去重，排除调用方
 * 传入列表中已有的变异体（避免重复记，也避免手工列表 id 冲突时产出
 * 重复 mutantId，见 P2-5）。原公式非法时 generateMutants
 * 返回空数组，本函数同样返回空数组。
 *
 * 本函数只在 m06Eligibility 判定未启用时由 runMutationSuite 调用。
 */
export function synthesizeM06InvalidResults(
  formula: string,
  grid: Grid,
  existingMutants: Mutant[],
  eligibilityReason: string,
  argumentSeparator: ArgumentSeparator = ",",
): MutantResult[] {
  const bounds = gridBoundsOf(grid);
  const candidates = generateMutants(formula, bounds, {
    formulaCells: ["C2", "C3"],
    argumentSeparator,
  }).filter((mutant) => mutant.operator === "M06");
  const existing = new Set(
    existingMutants.map((mutant) => normalizeFormula(mutant.formula)),
  );
  // P2-5：同时按 id 去重——调用方手工传入 id 与公式不一致的列表时，
  // 仅按公式去重可能产出重复 mutantId（同一 id、不同公式）。
  const existingIds = new Set(existingMutants.map((mutant) => mutant.id));
  const results: MutantResult[] = [];
  for (const mutant of candidates) {
    if (
      existing.has(normalizeFormula(mutant.formula)) ||
      existingIds.has(mutant.id)
    ) {
      continue;
    }
    results.push({
      mutantId: mutant.id,
      status: "INVALID",
      killedByCaseId: null,
      actual: null,
      expected: null,
      reason: `M06 ${mutant.id}（${mutant.formula}）：${eligibilityReason}`,
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// 报告 limitations
// ---------------------------------------------------------------------------

/** 每次运行都附带的标准 limitations（产品边界，不随结果改变）。 */
function standardLimitations(): string[] {
  return [
    "期望值由你提供；工具不验证业务规则。",
    "EQUIVALENT_SUSPECTED 仅表示变异体在当前测试输入上的结果与原式相同，不是对一般等价性的证明。",
    "同步执行无中断式超时判定；TIMEOUT 由 Worker 层（T008）实现，本层不产出 TIMEOUT。",
    "引擎已知语义差异：含 { error: \"#NULL!\" } 的输入格在引擎内退化为字符串 \"#NULL!\"；字符串内的 \"\" 转义可通过校验、但引擎求值返回 #ERROR!。",
  ];
}

// ---------------------------------------------------------------------------
// 批量变异执行
// ---------------------------------------------------------------------------

/**
 * 批量变异执行（PROJECT_BOOK.md §7.4 契约）：
 * `runMutationSuite(formula, grid, cases, mutants): Promise<RunReport>`。
 *
 * 流程：
 * 1. 变异体列表结构校验（validateMutants）：未通过时仍跑基线
 *    （报告保留基线结果），但不执行任何变异体，mutationScore 为
 *    null，limitations 说明原因。
 * 2. 基线门禁（FR05、计划 §7.2 不变量 1）：先跑 runBaseline；
 *    status 不是 "PASS"（FAIL 即界面显示 BASELINE_FAILED，或
 *    INCOMPLETE）时不执行变异体，mutationScore 为 null。
 * 3. 基线通过时：对每个变异体在同一组测试案例上执行
 *    （applyInputPatch + 会话 evaluate；全部变异体 × 案例共用一个
 *    EvaluationSession，DEFECT-001 修复，结果与逐例新建实例一致，
 *    无跨案例残留），按 classifyMutantResult 分类。
 *    M06 未启用时，列表中的 M06 变异体记 INVALID，并合成
 *    本应存在的 M06 变异体同样记 INVALID。
 * 4. 同一输入（公式、表格、案例、变异体列表）下输出确定：执行
 *    顺序固定为传入列表顺序，最终结果按算子顺序（M01→M07）与
 *    id 排序后返回。
 */
export async function runMutationSuite(
  formula: string,
  grid: Grid,
  cases: TestCase[],
  mutants: Mutant[],
  options: { argumentSeparator?: ArgumentSeparator } = {},
): Promise<RunReport> {
  const argumentSeparator = options.argumentSeparator ?? ",";
  const policy = policyForArgumentSeparator(argumentSeparator);
  // ① 变异体列表结构校验（id 唯一、算子合法、公式非空、span 合法）。
  const mutantIssues = validateMutants(mutants);
  const baseline = await runBaseline(formula, grid, cases, {
    argumentSeparator,
  });
  if (mutantIssues.length > 0) {
    const first = mutantIssues[0] as { code: string; message: string };
    return buildRunReport({
      engineVersion: ENGINE_VERSION,
      originalFormula: formula,
      baseline,
      mutants: [],
      limitations: [
        `变异体列表未通过校验，未执行变异体：${first.message}（${first.code}）`,
        ...standardLimitations(),
      ],
    });
  }

  // ② 基线门禁：未全部通过时不执行变异体、不计算 score。
  if (baseline.status !== "PASS") {
    const gateReason =
      baseline.status === "FAIL"
        ? "原公式基线未通过（界面显示 BASELINE_FAILED），变异体未执行，不计算 mutation score。"
        : "原公式基线未完成，变异体未执行，不计算 mutation score。";
    return buildRunReport({
      engineVersion: ENGINE_VERSION,
      originalFormula: formula,
      baseline,
      mutants: [],
      limitations: [gateReason, ...standardLimitations()],
    });
  }

  // ③ 基线通过：执行变异体。全部变异体 × 案例共用一个求值会话
  // （DEFECT-001 修复；会话内每次求值前恢复旧公式格、只写回变化
  // 的格子，结果与逐例新建实例逐项一致）。
  const formulaCells = cases.map((testCase) => testCase.formulaCell);
  const m06 = m06Eligibility(formulaCells);
  const results: MutantResult[] = [];

  let session: EvaluationSession;
  try {
    session = new EvaluationSession(grid, { argumentSeparator });
  } catch (error) {
    // 防御分支：基线已通过，表格合法，正常路径不应走到这里；会话
    // 创建失败时全部变异体记 INVALID，不伪造求值结果。
    const reason = `求值会话创建失败：${error instanceof Error ? error.message : String(error)}`;
    for (const mutant of mutants) {
      results.push({
        mutantId: mutant.id,
        status: "INVALID",
        killedByCaseId: null,
        actual: null,
        expected: null,
        reason,
      });
    }
    return buildRunReport({
      engineVersion: ENGINE_VERSION,
      originalFormula: formula,
      baseline,
      mutants: results,
      limitations: [reason, ...standardLimitations()],
    });
  }
  try {
    for (const mutant of mutants) {
      // M06 未启用：列表中的 M06 变异体直接记 INVALID，不执行。
      if (mutant.operator === "M06" && !m06.enabled) {
        results.push({
          mutantId: mutant.id,
          status: "INVALID",
          killedByCaseId: null,
          actual: null,
          expected: null,
          reason: `M06 ${mutant.id}：${m06.reason}`,
        });
        continue;
      }
      // 变异公式本身未通过策略校验：INVALID，不送进引擎。
      const policyResult = validateFormula(mutant.formula, policy);
      if (!policyResult.ok) {
        const first = policyResult.issues[0] as {
          code: string;
          message: string;
        };
        results.push({
          mutantId: mutant.id,
          status: "INVALID",
          killedByCaseId: null,
          actual: null,
          expected: null,
          reason: `变异公式未通过策略校验：${first.message}（${first.code}）`,
        });
        continue;
      }
      // 逐案例执行；求值抛错时整个变异体记 INVALID。
      const observations: MutantCaseObservation[] = [];
      let invalidReason: string | null = null;
      for (let i = 0; i < cases.length; i++) {
        const testCase = cases[i] as TestCase;
        try {
          const patched = applyInputPatch(grid, testCase.inputPatch);
          const evaluated = session.evaluate(
            mutant.formula,
            patched,
            testCase.formulaCell,
            DEFAULT_FORMULA_CELL,
          );
          observations.push({
            caseId: testCase.id,
            mutantActual: evaluated.value,
            originalActual: (baseline.cases[i] as { actual: Value }).actual,
            expected: testCase.expected,
          });
        } catch (error) {
          invalidReason = `案例 ${testCase.id} 求值失败：${error instanceof Error ? error.message : String(error)}`;
          break;
        }
      }
      if (invalidReason !== null) {
        results.push({
          mutantId: mutant.id,
          status: "INVALID",
          killedByCaseId: null,
          actual: null,
          expected: null,
          reason: invalidReason,
        });
        continue;
      }
      results.push(classifyMutantResult(mutant.id, observations));
    }
  } finally {
    session.destroy();
  }

  // M06 未启用时：合成“本应存在”的 M06 变异体，同样记 INVALID。
  const operatorById = new Map<string, (typeof MUTANT_OPERATORS)[number]>();
  for (const mutant of mutants) {
    operatorById.set(mutant.id, mutant.operator);
  }
  if (!m06.enabled) {
    const synthesized = synthesizeM06InvalidResults(
      formula,
      grid,
      mutants,
      m06.reason,
      argumentSeparator,
    );
    for (const result of synthesized) {
      operatorById.set(result.mutantId, "M06");
    }
    results.push(...synthesized);
  }

  // 确定性输出：按算子顺序（M01→M07）与 id 排序。
  results.sort((a, b) => {
    const indexA = MUTANT_OPERATORS.indexOf(
      operatorById.get(a.mutantId) as (typeof MUTANT_OPERATORS)[number],
    );
    const indexB = MUTANT_OPERATORS.indexOf(
      operatorById.get(b.mutantId) as (typeof MUTANT_OPERATORS)[number],
    );
    if (indexA !== indexB) {
      return indexA - indexB;
    }
    return a.mutantId < b.mutantId ? -1 : a.mutantId > b.mutantId ? 1 : 0;
  });

  const limitations = [...standardLimitations()];
  const killed = results.filter((r) => r.status === "KILLED").length;
  const survived = results.filter((r) => r.status === "SURVIVED").length;
  if (killed + survived === 0) {
    limitations.push(
      "无可计分变异体（全部为 INVALID / TIMEOUT / EQUIVALENT_SUSPECTED），mutationScore 为 null。",
    );
  }
  return buildRunReport({
    engineVersion: ENGINE_VERSION,
    originalFormula: formula,
    baseline,
    mutants: results,
    limitations,
  });
}
