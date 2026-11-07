/**
 * P014-T007 测试：批量 mutant runner、分类、Mutation Score 与 witness。
 *
 * 手工 score oracle（实施计划 §4 P014-T007 验收）：
 * 下面三组端到端 oracle 的变异体清单、每例分类与 score 全部由人工
 * 按项目书 §5.3/§5.4 逐项手算，不是用生产代码的 score 去验证它自己：
 * - Oracle A（=A2+B2，3 个变异体）：M03-001、M06-001、M06-002
 *   全部被杀死，K=3、S=0，score 应为 100。
 * - Oracle B（=A2+0，4 个变异体）：M03-001 疑似等价，其余 3 个
 *   被杀死，K=3、S=0、EQUIV=1，score 应为 100。
 * - Oracle FW-A（golden FW-A01–A07，=IF(B2>=60,...)，仅 C2 覆盖）：
 *   M01-001、M02-001、M07-001、M07-002 被杀死，M06 因覆盖不足
 *   合成 1 个 INVALID，K=4、S=0、INVALID=1，score 应为 100。
 * 变异体清单本身来自 T005 的 generateMutants（探针已核对与手工
 * 枚举一致）；分类与 score 是本测试的手工断言对象。
 */
import { describe, expect, it } from "vitest";
import {
  classifyMutantResult,
  runMutationSuite,
  synthesizeM06InvalidResults,
} from "../../src/core/mutation-runner.js";
import { generateMutants } from "../../src/core/mutators.js";
import type { Mutant, TestCase } from "../../src/core/types.js";

function makeCase(
  id: string,
  inputPatch: Record<string, number | string | boolean | null>,
  formulaCell: string,
  expected: number | string | boolean | null,
): TestCase {
  return { id, inputPatch, formulaCell, expected, tags: [], note: "" };
}

describe("classifyMutantResult（纯分类，不依赖引擎）", () => {
  it("任一案例与期望不一致即 KILLED，killedByCaseId 为首个不一致案例", () => {
    const result = classifyMutantResult("M01-001", [
      { caseId: "c1", mutantActual: 3, originalActual: 3, expected: 3 },
      { caseId: "c2", mutantActual: -1, originalActual: 11, expected: 11 },
      { caseId: "c3", mutantActual: 99, originalActual: 7, expected: 7 },
    ]);
    expect(result.status).toBe("KILLED");
    expect(result.killedByCaseId).toBe("c2");
    expect(result.actual).toBe(-1);
    expect(result.expected).toBe(11);
    expect(result.reason).toContain("c2");
  });

  it("杀死判定只看变异结果 vs 期望值：与原式不同但符合期望不算杀死", () => {
    // 容差边缘手工构造：原式 1.0000000009、期望 1、变异 0.9999999991；
    // 变异与期望差 9e-10（容差内，符合期望），与原式差 1.8e-9
    // （超容差，与原式不同）→ SURVIVED，不是 KILLED，也不是等价疑似。
    const result = classifyMutantResult("M03-001", [
      {
        caseId: "c1",
        mutantActual: 0.9999999991,
        originalActual: 1.0000000009,
        expected: 1,
      },
    ]);
    expect(result.status).toBe("SURVIVED");
    expect(result.killedByCaseId).toBeNull();
    expect(result.reason).toContain("c1");
  });

  it("全部案例与原式结果相同 → EQUIVALENT_SUSPECTED", () => {
    const result = classifyMutantResult("M03-001", [
      { caseId: "c1", mutantActual: 5, originalActual: 5, expected: 5 },
      { caseId: "c2", mutantActual: 10, originalActual: 10, expected: 10 },
      { caseId: "c3", mutantActual: 7, originalActual: 7, expected: 7 },
    ]);
    expect(result.status).toBe("EQUIVALENT_SUSPECTED");
    expect(result.killedByCaseId).toBeNull();
    expect(result.actual).toBeNull();
    expect(result.expected).toBeNull();
  });

  it("KILLED 的 actual/expected 只承载杀死见证；SURVIVED/EQUIV 为 null", () => {
    const killed = classifyMutantResult("M01-001", [
      { caseId: "c1", mutantActual: "补考", originalActual: "通过", expected: "通过" },
    ]);
    expect(killed.actual).toBe("补考");
    expect(killed.expected).toBe("通过");
    const survived = classifyMutantResult("M03-001", [
      {
        caseId: "c1",
        mutantActual: 0.9999999991,
        originalActual: 1.0000000009,
        expected: 1,
      },
    ]);
    expect(survived.actual).toBeNull();
    expect(survived.expected).toBeNull();
  });
});

describe("runMutationSuite 手工 oracle A：=A2+B2", () => {
  const formula = "=A2+B2";
  // 注意 A1 地址是 1 起计：第 1 行全空，第 2 行 A2=1、B2=2，
  // 第 3 行 A3=3、B3=4；这样 C2 处 =A2+B2 得 3，C3 处平移后得 7。
  const grid = [
    [null, null, null],
    [1, 2, null],
    [3, 4, null],
  ];
  const cases = [
    makeCase("A-c1", {}, "C2", 3),
    makeCase("A-c2", { B2: 10 }, "C2", 11),
    makeCase("A-c3", {}, "C3", 7),
  ];

  it("3 个变异体全部被杀死，K=3、S=0，score=100", async () => {
    const mutants = generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] });
    // 手工核对变异体清单（探针已确认）：M03-001 =A2-B2、M06-001 =$A$2+B2、
    // M06-002 =A2+$B$2。
    expect(mutants.map((m) => m.id)).toEqual(["M03-001", "M06-001", "M06-002"]);
    const report = await runMutationSuite(formula, grid, cases, mutants);
    expect(report.baseline).toBe("PASS");
    expect(report.schemaVersion).toBe("formulawitness.report/1");
    expect(report.engineVersion).toBe("3.5.0");
    expect(report.mutationScore).toBe(100);
    expect(report.counts).toEqual({
      KILLED: 3,
      SURVIVED: 0,
      INVALID: 0,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
    // 手工逐项分类：M03-001 在 A-c1 被杀死（1-2=-1 ≠ 3）；
    // M06-001/M06-002 均在 A-c3 被杀死（$ 锁定后为 5 ≠ 7）。
    const byId = new Map(report.mutants.map((r) => [r.mutantId, r]));
    expect(byId.get("M03-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "A-c1",
      actual: -1,
      expected: 3,
    });
    expect(byId.get("M06-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "A-c3",
      actual: 5,
      expected: 7,
    });
    expect(byId.get("M06-002")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "A-c3",
      actual: 5,
      expected: 7,
    });
    // 每个 KILLED 都有 caseId，且 actual != expected。
    for (const result of report.mutants) {
      expect(result.killedByCaseId).not.toBeNull();
      expect(result.actual).not.toEqual(result.expected);
    }
  });

  it("同一输入两次运行输出完全确定", async () => {
    const mutants = generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] });
    const first = await runMutationSuite(formula, grid, cases, mutants);
    const second = await runMutationSuite(formula, grid, cases, mutants);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});

describe("runMutationSuite 手工 oracle B：=A2+0", () => {
  it("M03-001 疑似等价，其余 3 个被杀死，K=3、EQUIV=1，score=100", async () => {
    const formula = "=A2+0";
    // 第 1 行全空，第 2 行 A2=5，第 3 行 A3=7。
    const grid = [
      [null, null, null],
      [5, 2, null],
      [7, 3, null],
    ];
    const cases = [
      makeCase("B-c1", {}, "C2", 5),
      makeCase("B-c2", { A2: 10 }, "C2", 10),
      makeCase("B-c3", {}, "C3", 7),
    ];
    const mutants = generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] });
    // 手工核对变异体清单：M03-001 =A2-0、M06-001 =$A$2+0、
    // M07-001 =A2+1、M07-002 =A2+-1。
    expect(mutants.map((m) => m.id)).toEqual(["M03-001", "M06-001", "M07-001", "M07-002"]);
    const report = await runMutationSuite(formula, grid, cases, mutants);
    expect(report.baseline).toBe("PASS");
    expect(report.mutationScore).toBe(100);
    expect(report.counts).toEqual({
      KILLED: 3,
      SURVIVED: 0,
      INVALID: 0,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 1,
    });
    const byId = new Map(report.mutants.map((r) => [r.mutantId, r]));
    // M03-001 =A2-0 在全部案例上与原式结果相同 → 疑似等价。
    expect(byId.get("M03-001")).toMatchObject({ status: "EQUIVALENT_SUSPECTED" });
    // M06-001 在 B-c3 被杀死（$A$2=5，5+0=5 ≠ 7）。
    expect(byId.get("M06-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "B-c3",
      actual: 5,
      expected: 7,
    });
    // M07-001 =A2+1 在 B-c1 被杀死（6 ≠ 5）；M07-002 =A2+-1 同样（4 ≠ 5）。
    expect(byId.get("M07-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "B-c1",
      actual: 6,
      expected: 5,
    });
    expect(byId.get("M07-002")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "B-c1",
      actual: 4,
      expected: 5,
    });
  });
});

describe("runMutationSuite 手工 oracle FW-A（golden FW-A01–A07）", () => {
  it("K=4、INVALID=1（M06 合成）、score=100", async () => {
    const formula = '=IF(B2>=60,"通过","补考")';
    const grid = [
      [null, null, null],
      [null, null, null],
    ];
    // 手工转录 golden FW-A01–A07（T004 的 GOLDEN_FORMULAS.json，
    // 全部 formulaCell 均为 C2；FW-A08 公式不同，不在本轮）。
    const cases = [
      makeCase("FW-A01", { B2: 60 }, "C2", "通过"),
      makeCase("FW-A02", { B2: 59 }, "C2", "补考"),
      makeCase("FW-A03", { B2: 61 }, "C2", "通过"),
      makeCase("FW-A04", { B2: 0 }, "C2", "补考"),
      makeCase("FW-A05", { B2: 100 }, "C2", "通过"),
      makeCase("FW-A06", { B2: -5 }, "C2", "补考"),
      makeCase("FW-A07", { B2: 59.5 }, "C2", "补考"),
    ];
    const mutants = generateMutants(formula, { rows: 2, cols: 3 }, { formulaCells: ["C2"] });
    // 手工核对变异体清单：仅 C2 覆盖时 M06 不生成；
    // M01-001 =IF(B2>60,...)、M02-001 =IF(B2<=60,...)、
    // M07-001 =IF(B2>=61,...)、M07-002 =IF(B2>=59,...)。
    expect(mutants.map((m) => m.id)).toEqual(["M01-001", "M02-001", "M07-001", "M07-002"]);
    const report = await runMutationSuite(formula, grid, cases, mutants);
    expect(report.baseline).toBe("PASS");
    expect(report.mutants).toHaveLength(5);
    expect(report.mutationScore).toBe(100);
    expect(report.counts).toEqual({
      KILLED: 4,
      SURVIVED: 0,
      INVALID: 1,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
    const byId = new Map(report.mutants.map((r) => [r.mutantId, r]));
    // 手工逐项分类：M01-001 在 FW-A01 被杀死（60>60 为假 → 补考）；
    // M02-001 在 FW-A02 被杀死（59<=60 为真 → 通过）；
    // M07-001 在 FW-A01 被杀死（60>=61 为假 → 补考）；
    // M07-002 在 FW-A02 被杀死（59>=59 为真 → 通过）。
    expect(byId.get("M01-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "FW-A01",
      actual: "补考",
      expected: "通过",
    });
    expect(byId.get("M02-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "FW-A02",
      actual: "通过",
      expected: "补考",
    });
    expect(byId.get("M07-001")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "FW-A01",
      actual: "补考",
      expected: "通过",
    });
    expect(byId.get("M07-002")).toMatchObject({
      status: "KILLED",
      killedByCaseId: "FW-A02",
      actual: "通过",
      expected: "补考",
    });
    // M06 未启用：合成的 M06-001（=IF($B$2>=60,...)）记 INVALID。
    expect(byId.get("M06-001")).toMatchObject({ status: "INVALID" });
    expect(byId.get("M06-001")?.reason).toContain("M06");
    // 结果按算子顺序 M01→M07 排列。
    expect(report.mutants.map((r) => r.mutantId)).toEqual([
      "M01-001",
      "M02-001",
      "M06-001",
      "M07-001",
      "M07-002",
    ]);
  });
});

describe("M06 未启用时的 INVALID 处理", () => {
  const formula = "=A2+B2";
  const grid = [
    [null, null, null],
    [1, 2, null],
    [3, 4, null],
  ];
  const casesC2Only = [
    makeCase("A-c1", {}, "C2", 3),
    makeCase("A-c2", { B2: 10 }, "C2", 11),
  ];

  it("仅覆盖 C2 时：传入列表无 M06，runner 合成 2 个 M06 INVALID", async () => {
    const mutants = generateMutants(formula, { rows: 3, cols: 3 });
    expect(mutants.map((m) => m.id)).toEqual(["M03-001"]);
    const report = await runMutationSuite(formula, grid, casesC2Only, mutants);
    expect(report.baseline).toBe("PASS");
    expect(report.mutants.map((r) => r.mutantId)).toEqual(["M03-001", "M06-001", "M06-002"]);
    expect(report.counts).toEqual({
      KILLED: 1,
      SURVIVED: 0,
      INVALID: 2,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
    // M06 不进分母：score = 1/(1+0) = 100。
    expect(report.mutationScore).toBe(100);
    const byId = new Map(report.mutants.map((r) => [r.mutantId, r]));
    expect(byId.get("M06-001")?.reason).toContain("M06");
    expect(byId.get("M06-002")?.reason).toContain("M06");
  });

  it("传入列表含 M06 但案例仅覆盖 C2 时：列表中的 M06 直接记 INVALID，不重复合成", async () => {
    const mutants = generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] });
    expect(mutants.map((m) => m.id)).toEqual(["M03-001", "M06-001", "M06-002"]);
    const report = await runMutationSuite(formula, grid, casesC2Only, mutants);
    expect(report.mutants).toHaveLength(3);
    expect(report.counts).toEqual({
      KILLED: 1,
      SURVIVED: 0,
      INVALID: 2,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
  });

  it("synthesizeM06InvalidResults：直接导出函数的行为", () => {
    const results = synthesizeM06InvalidResults(
      formula,
      grid,
      [],
      "仅覆盖 1 个不同 formulaCell 位置（至少需要 2 个），M06 未启用，应分类为 INVALID",
    );
    expect(results.map((r) => r.mutantId)).toEqual(["M06-001", "M06-002"]);
    expect(results.every((r) => r.status === "INVALID")).toBe(true);
    // 已在列表中的变异体不重复合成。
    const existing: Mutant[] = generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] });
    expect(synthesizeM06InvalidResults(formula, grid, existing, "原因")).toEqual([]);
  });

  it("P2-5：手工传入 id 与公式不一致的列表，不产出重复 mutantId", () => {
    // 调用方传入一个 id 为 M06-001、但公式与生成器产物不同的变异体：
    // 仅按公式去重会漏掉它，合成结果里出现第二个 M06-001（同一 id、
    // 不同公式）。按 id 去重后，合成列表不再含 M06-001。
    const forged: Mutant[] = [
      {
        id: "M06-001",
        operator: "M06",
        formula: "=A2+B2",
        changedSpan: [0, 0] as [number, number],
        explanation: "手工伪造",
      },
    ];
    const results = synthesizeM06InvalidResults(formula, grid, forged, "原因");
    const ids = results.map((r) => r.mutantId);
    expect(ids).not.toContain("M06-001");
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("基线门禁（FR05）", () => {
  it("基线 FAIL（界面 BASELINE_FAILED）：变异体不执行，score 为 null", async () => {
    const formula = '=IF(B2>=60,"通过","补考")';
    const grid = [
      [null, null, null],
      [null, null, null],
    ];
    const cases = [
      makeCase("FW-A01", { B2: 60 }, "C2", "通过"),
      // 期望故意写错：B2=59 实际为“补考”，此处写“通过”。
      makeCase("F-bad", { B2: 59 }, "C2", "通过"),
    ];
    const mutants = generateMutants(formula, { rows: 2, cols: 3 }, { formulaCells: ["C2"] });
    expect(mutants.length).toBeGreaterThan(0);
    const report = await runMutationSuite(formula, grid, cases, mutants);
    expect(report.baseline).toBe("FAIL");
    expect(report.cases).toHaveLength(2);
    expect(report.cases.map((c) => c.pass)).toEqual([true, false]);
    expect(report.mutants).toEqual([]);
    expect(report.mutationScore).toBeNull();
    expect(report.counts).toEqual({
      KILLED: 0,
      SURVIVED: 0,
      INVALID: 0,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
    expect(report.limitations[0]).toContain("BASELINE_FAILED");
  });

  it("基线 INCOMPLETE（易变函数）：变异体不执行，score 为 null", async () => {
    const grid = [
      [null, null, null],
      [null, null, null],
    ];
    const cases = [makeCase("I-1", {}, "C2", 1)];
    const report = await runMutationSuite("=NOW()", grid, cases, []);
    expect(report.baseline).toBe("INCOMPLETE");
    expect(report.mutants).toEqual([]);
    expect(report.mutationScore).toBeNull();
  });
});

describe("变异体列表与单个变异体非法", () => {
  it("变异体 id 重复：整列表拒绝，仍保留基线结果，score 为 null", async () => {
    const formula = "=A2+B2";
    const grid = [
      [null, null, null],
      [1, 2, null],
      [3, 4, null],
    ];
    const cases = [makeCase("A-c1", {}, "C2", 3)];
    const mutants = generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] });
    const duplicated = [...mutants, mutants[0] as Mutant];
    const report = await runMutationSuite(formula, grid, cases, duplicated);
    expect(report.baseline).toBe("PASS");
    expect(report.cases).toHaveLength(1);
    expect(report.mutants).toEqual([]);
    expect(report.mutationScore).toBeNull();
    expect(report.limitations[0]).toContain("校验");
  });

  it("单个变异公式未通过策略校验：该变异体记 INVALID，其余照常执行", async () => {
    const formula = "=A2+B2";
    const grid = [
      [null, null, null],
      [1, 2, null],
      [3, 4, null],
    ];
    const cases = [
      makeCase("A-c1", {}, "C2", 3),
      makeCase("A-c3", {}, "C3", 7),
    ];
    const mutants: Mutant[] = [
      ...generateMutants(formula, { rows: 3, cols: 3 }, { formulaCells: ["C2", "C3"] }),
      {
        id: "X-001",
        operator: "M03",
        formula: "=A2+",
        changedSpan: [3, 4],
        explanation: "手工构造的非法变异公式",
      },
    ];
    const report = await runMutationSuite(formula, grid, cases, mutants);
    const byId = new Map(report.mutants.map((r) => [r.mutantId, r]));
    expect(byId.get("X-001")).toMatchObject({ status: "INVALID" });
    expect(byId.get("X-001")?.reason).toContain("策略校验");
    expect(byId.get("M03-001")).toMatchObject({ status: "KILLED" });
    expect(report.counts.KILLED).toBe(3);
    expect(report.counts.INVALID).toBe(1);
  });
});
