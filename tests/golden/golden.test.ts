/**
 * P014 公式试车台 FormulaWitness — Golden runner（T004）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.2（期望值类型与容差）、
 * §8.1（48 个冻结 golden cases）、§8.2（48/48 门槛）；
 * 实施计划 §4（P014-T004）、§7.1（独立 oracle）、§7.3（验收命令）。
 *
 * 职责边界：
 * - 本文件只做“手工期望值对照”：从 tests/golden/GOLDEN_FORMULAS.json
 *   读入 48 个 case（期望值全部由独立会话手工推导，见
 *   docs/GOLDEN_ORACLE.md），逐一调用生产 evaluator
 *   （src/engine/hyperformula.ts 的 evaluateFormula）求实际值，
 *   按冻结容差对照。期望值本身绝不由本文件或引擎生成。
 * - 数字比较用冻结容差 NUMBER_TOLERANCE（1e-9，绝对误差）；
 *   字符串、布尔、空白（null）、错误码严格比较。
 * - 对照失败时不改期望值迎合实现：按实施计划 §11，暂停并独立核实
 *   Excel/Sheets 语义与约定，问题记入 handoffs/P014-T004.md，
 *   由主控决定（修期望值须记录原因；修生产代码另开任务）。
 * - 本文件不改 src/core/、src/engine/ 的任何生产代码。
 */
import { describe, expect, it } from "vitest";
import { NUMBER_TOLERANCE, type Grid, type Value } from "../../src/core/types.js";
import { evaluateFormula } from "../../src/engine/hyperformula.js";
import goldenRaw from "./GOLDEN_FORMULAS.json";

/** Golden case（与 GOLDEN_FORMULAS.json 的结构一致）。 */
interface GoldenCase {
  id: string;
  group: string;
  formula: string;
  grid: Grid;
  formulaCell: string;
  expected: Value;
  derivation: string;
  tags: string[];
  note: string;
}

/** Golden 文件顶层结构。 */
interface GoldenFile {
  schemaVersion: string;
  engine: string;
  tolerance: number;
  authoring: string;
  cases: GoldenCase[];
}

/**
 * 读入手工期望值文件（Vite 原生支持 import JSON；类型见
 * ./golden-json.d.ts，导入值为 unknown，调用方收窄）。
 */
function loadGolden(): GoldenFile {
  return goldenRaw as GoldenFile;
}

/** 按冻结规则比较实际值与手工期望值。 */
function valuesEqual(actual: Value, expected: Value): boolean {
  if (typeof actual === "number" && typeof expected === "number") {
    return Math.abs(actual - expected) <= NUMBER_TOLERANCE;
  }
  if (
    actual !== null &&
    typeof actual === "object" &&
    expected !== null &&
    typeof expected === "object"
  ) {
    return actual.error === expected.error;
  }
  return actual === expected;
}

/** 值的人类可读描述（用于失败信息）。 */
function describeValue(value: Value): string {
  if (value === null) {
    return "空白";
  }
  if (typeof value === "object") {
    return value.error;
  }
  return JSON.stringify(value);
}

const golden = loadGolden();

describe("golden cases（手工期望值对照，48/48）", () => {
  it("结构：共 48 个 case，6 组，每组 8 例，id 唯一，容差与文件头一致", () => {
    expect(golden.schemaVersion).toBe("formulawitness.golden/1");
    expect(golden.tolerance).toBe(NUMBER_TOLERANCE);
    expect(golden.cases).toHaveLength(48);
    const groups = new Map<string, number>();
    const ids = new Set<string>();
    const formulaCells = new Set<string>();
    for (const c of golden.cases) {
      groups.set(c.group, (groups.get(c.group) ?? 0) + 1);
      expect(ids.has(c.id)).toBe(false);
      ids.add(c.id);
      formulaCells.add(c.formulaCell);
      expect(c.derivation.trim().length).toBeGreaterThan(0);
    }
    expect([...groups.entries()].sort()).toEqual([
      ["FW-A", 8],
      ["FW-B", 8],
      ["FW-C", 8],
      ["FW-D", 8],
      ["FW-E", 8],
      ["FW-F", 8],
    ]);
    // 实施计划 §7.1：至少两个不同 formulaCell 位置，使 M06 有可观察差异。
    expect(formulaCells.size).toBeGreaterThanOrEqual(2);
  });

  for (const c of golden.cases) {
    it(`${c.id}: ${c.formula} @${c.formulaCell} → 期望 ${describeValue(c.expected)}`, () => {
      const result = evaluateFormula(c.formula, c.grid, c.formulaCell);
      if (!valuesEqual(result.value, c.expected)) {
        throw new Error(
          `${c.id} 对照失败：实际 ${describeValue(result.value)}，期望 ${describeValue(c.expected)}；` +
            `手工推导：${c.derivation}；实际送入引擎的公式：${result.relocatedFormula}。` +
            `按实施计划 §11，不得改期望值迎合实现，须独立核实语义。`,
        );
      }
    });
  }
});
