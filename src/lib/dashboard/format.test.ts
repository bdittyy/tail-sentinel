import { describe, expect, it } from "vitest";

import { formatAge, formatGt, formatPctChange, formatPercent, formatUsd } from "./format.js";

describe("display formatting", () => {
  it("compacts USD and keeps small prices readable", () => {
    expect(formatUsd("12532.1107")).toBe("$12.5K");
    expect(formatUsd("3465.095")).toBe("$3,465");
    expect(formatUsd("0.00003179")).toBe("$0.000032");
    expect(formatUsd(null)).toBe("—");
    expect(formatUsd("nope")).toBe("—");
  });

  it("rounds a GT score to one decimal and a share to one decimal", () => {
    expect(formatGt("72.74778837438193")).toBe("72.7");
    expect(formatGt(80)).toBe("80.0");
    expect(formatPercent("32.9547")).toBe("33.0%");
    expect(formatPercent("10.72")).toBe("10.7%");
  });

  it("formats pool age from the creation timestamp", () => {
    const created = "2026-12-02T20:43:10Z";
    const now = Date.parse("2026-12-02T22:00:00Z");
    expect(formatAge(created, now)).toBe("1h");
    expect(formatAge(created, Date.parse("2026-12-02T20:50:00Z"))).toBe("6m");
    expect(formatAge(null, now)).toBe("—");
  });

  it("formats a signed percentage change", () => {
    expect(formatPctChange(-50)).toBe("-50.0%");
    expect(formatPctChange(12.34)).toBe("+12.3%");
    expect(formatPctChange(null)).toBe("—");
  });
});