/**
 * T001 skeleton smoke test ONLY.
 * Purpose: prove the toolchain (vitest) runs and the frozen engine
 * (HyperFormula 3.5.0, pinned in package-lock.json) can be imported
 * and evaluates a formula with the GPL license key.
 * This is an environment check, not a product test.
 * It does NOT test any product formula policy and must not be mistaken
 * for golden/oracle coverage (T004 owns that).
 */
import { describe, expect, it } from "vitest";
import { HyperFormula } from "hyperformula";

describe("T001 skeleton", () => {
  it("toolchain runs", () => {
    expect(1 + 1).toBe(2);
  });

  it("HyperFormula engine is importable and evaluates with the GPL key", () => {
    expect(typeof HyperFormula).toBe("function");
    const hf = HyperFormula.buildFromArray(
      [
        [1, 2],
        [3, 4],
      ],
      { licenseKey: "gpl-v3" },
    );
    hf.setCellContents({ col: 2, row: 0, sheet: 0 }, "=SUM(A1:B2)");
    expect(hf.getCellValue({ col: 2, row: 0, sheet: 0 })).toBe(10);
    hf.destroy();
  });
});
