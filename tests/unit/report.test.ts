/**
 * P014-T007 测试：报告组装与 Mutation Score（report.ts）。
 *
 * score 公式按项目书 §5.4 手工复核：K/(K+S)×100%，INVALID /
 * TIMEOUT / EQUIVALENT_SUSPECTED 不进分母；分母为 0 时为 null。
 */
import { describe, expect, it } from "vitest";
import {
  buildRunReport,
  computeMutationScore,
  countMutantResults,
  emptyMutantCounts,
} from "../../src/core/report.js";
import type { MutantResult } from "../../src/core/types.js";

function mutantResult(
  mutantId: string,
  status: MutantResult["status"],
): MutantResult {
  return {
    mutantId,
    status,
    killedByCaseId: status === "KILLED" ? "c1" : null,
    actual: status === "KILLED" ? 0 : null,
    expected: status === "KILLED" ? 1 : null,
    reason: "测试构造",
  };
}

describe("computeMutationScore", () => {
  it("K=3、S=0 → 100", () => {
    expect(computeMutationScore(3, 0)).toBe(100);
  });

  it("K=0、S=2 → 0", () => {
    expect(computeMutationScore(0, 2)).toBe(0);
  });

  it("K=1、S=3 → 25", () => {
    expect(computeMutationScore(1, 3)).toBe(25);
  });

  it("K=1、S=2 → 100/3（不舍入）", () => {
    expect(computeMutationScore(1, 2)).toBeCloseTo(100 / 3, 12);
  });

  it("K+S=0（无可计分变异体）→ null，不伪造成 0 或 100", () => {
    expect(computeMutationScore(0, 0)).toBeNull();
  });
});

describe("emptyMutantCounts / countMutantResults", () => {
  it("空计数覆盖全部五类，均为 0", () => {
    expect(emptyMutantCounts()).toEqual({
      KILLED: 0,
      SURVIVED: 0,
      INVALID: 0,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
  });

  it("汇总时 INVALID/TIMEOUT/EQUIV 计入 counts，但不进 score 分母", () => {
    const counts = countMutantResults([
      mutantResult("M01-001", "KILLED"),
      mutantResult("M03-001", "SURVIVED"),
      mutantResult("M06-001", "INVALID"),
      mutantResult("M06-002", "INVALID"),
      mutantResult("M03-002", "EQUIVALENT_SUSPECTED"),
      mutantResult("M03-003", "TIMEOUT"),
    ]);
    expect(counts).toEqual({
      KILLED: 1,
      SURVIVED: 1,
      INVALID: 2,
      TIMEOUT: 1,
      EQUIVALENT_SUSPECTED: 1,
    });
    expect(computeMutationScore(counts.KILLED, counts.SURVIVED)).toBe(50);
  });
});

describe("buildRunReport", () => {
  it("基线 PASS 时计算 score，schemaVersion 为冻结值", () => {
    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: "=A2+B2",
      baseline: {
        status: "PASS",
        cases: [{ caseId: "c1", actual: 3, expected: 3, pass: true }],
      },
      mutants: [
        mutantResult("M03-001", "KILLED"),
        mutantResult("M03-002", "SURVIVED"),
        mutantResult("M06-001", "INVALID"),
      ],
      limitations: ["测试 limitations"],
    });
    expect(report.schemaVersion).toBe("formulawitness.report/1");
    expect(report.engineVersion).toBe("3.5.0");
    expect(report.originalFormula).toBe("=A2+B2");
    expect(report.baseline).toBe("PASS");
    expect(report.mutationScore).toBe(50);
    expect(report.counts).toEqual({
      KILLED: 1,
      SURVIVED: 1,
      INVALID: 1,
      TIMEOUT: 0,
      EQUIVALENT_SUSPECTED: 0,
    });
  });

  it("基线 FAIL 时即使传入非空 mutants，score 也强制为 null（不变量 1）", () => {
    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: "=A2+B2",
      baseline: {
        status: "FAIL",
        cases: [{ caseId: "c1", actual: 0, expected: 3, pass: false }],
      },
      mutants: [mutantResult("M03-001", "KILLED")],
      limitations: [],
    });
    expect(report.baseline).toBe("FAIL");
    expect(report.mutationScore).toBeNull();
  });

  it("基线 PASS 但无可计分变异体时 score 为 null", () => {
    const report = buildRunReport({
      engineVersion: "3.5.0",
      originalFormula: "=A2+B2",
      baseline: {
        status: "PASS",
        cases: [{ caseId: "c1", actual: 3, expected: 3, pass: true }],
      },
      mutants: [
        mutantResult("M06-001", "INVALID"),
        mutantResult("M03-001", "EQUIVALENT_SUSPECTED"),
      ],
      limitations: [],
    });
    expect(report.mutationScore).toBeNull();
    expect(report.counts.INVALID).toBe(1);
    expect(report.counts.EQUIVALENT_SUSPECTED).toBe(1);
  });
});
