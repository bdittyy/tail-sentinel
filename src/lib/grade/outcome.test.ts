import { describe, expect, it } from "vitest";

import { dueHorizons, gradeOutcome, percentChange } from "./outcome.js";

describe("percentChange", () => {
  it("measures a drop and a rise from the original snapshot", () => {
    expect(percentChange("100", "40")).toBeCloseTo(-60);
    expect(percentChange("10", "15")).toBeCloseTo(50);
    expect(percentChange("0", "10")).toBeNull();
    expect(percentChange(null, "10")).toBeNull();
  });
});

describe("gradeOutcome", () => {
  it("counts Caution or Avoid as correct when price or liquidity fell by half", () => {
    expect(gradeOutcome("Caution", -60, -10)).toBe("correct");
    expect(gradeOutcome("Avoid", -10, -50)).toBe("correct");
    expect(gradeOutcome("Caution", -49.9, -49.9)).toBe("incorrect");
    expect(gradeOutcome("Avoid", null, null)).toBe("unavailable");
    expect(gradeOutcome("Caution", 10, null)).toBe("incorrect");
  });

  it("counts Watch as correct only when liquidity is still alive", () => {
    expect(gradeOutcome("Watch", -80, -10)).toBe("correct");
    expect(gradeOutcome("Watch", 0, -50)).toBe("incorrect");
    expect(gradeOutcome("Watch", -90, null)).toBe("unavailable");
  });
});

describe("dueHorizons", () => {
  const call = {
    gradeDue1h: "2026-12-02T22:00:00.000Z",
    gradeDue6h: "2026-12-03T03:00:00.000Z",
    gradeDue24h: "2026-12-03T21:00:00.000Z",
  };

  it("returns only horizons whose time has passed and that are not graded", () => {
    expect(dueHorizons(call, "2026-12-02T22:30:00.000Z", [])).toEqual(["1h"]);
    expect(dueHorizons(call, "2026-12-03T04:00:00.000Z", ["1h"])).toEqual(["6h"]);
    expect(dueHorizons(call, "2026-12-02T21:00:00.000Z", [])).toEqual([]);
  });
});
