import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { emptyVerdictMessage, secretNamesInSnapshot, selectCallsForSnapshot } from "./snapshot.js";

describe("selectCallsForSnapshot", () => {
  const calls = [
    { id: "new-1", verdict: "Caution" },
    { id: "new-2", verdict: "Caution" },
    { id: "older-watch", verdict: "Watch" },
    { id: "older-avoid", verdict: "Avoid" },
    { id: "ancient-watch", verdict: "Watch" },
  ];

  it("keeps the newest calls and adds one real call for each missing verdict", () => {
    const picked = selectCallsForSnapshot(calls, 2);
    expect(picked.map((call) => call.id)).toEqual(["new-1", "new-2", "older-watch", "older-avoid"]);
  });

  it("does not invent a verdict that the ledger does not have", () => {
    const picked = selectCallsForSnapshot(calls.filter((call) => call.verdict === "Caution"), 25);
    expect(picked.every((call) => call.verdict === "Caution")).toBe(true);
    expect(picked).toHaveLength(2);
  });
});

describe("secretNamesInSnapshot", () => {
  it("names a secret whose value leaked and ignores blanks", () => {
    const json = JSON.stringify({ note: "libsql://sentinel.turso.io is here" });
    expect(
      secretNamesInSnapshot(json, [
        { name: "TURSO_DATABASE_URL", value: "libsql://sentinel.turso.io" },
        { name: "TURSO_AUTH_TOKEN", value: "   " },
        { name: "GEMINI_API_KEY", value: undefined },
      ]),
    ).toEqual(["TURSO_DATABASE_URL"]);
  });

  it("does not flag a short value that could be a substring of ordinary data", () => {
    expect(secretNamesInSnapshot('{"score":85}', [{ name: "TINY", value: "85" }])).toEqual([]);
  });
});

describe("empty verdict copy", () => {
  it("names the filter that has no calls", () => {
    expect(emptyVerdictMessage("Watch")).toBe("No Watch calls in this snapshot.");
    expect(emptyVerdictMessage("Avoid")).toBe("No Avoid calls in this snapshot.");
  });
});

describe("committed demo snapshot", () => {
  const snapshot = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../fixtures/demo-snapshot.json"), "utf8"),
  ) as {
    calls: Array<{ id: string; verdict: string }>;
    evidence: Array<{ id: string }>;
    grades?: Array<{ callId: string; outcome: string; evidenceId: string | null }>;
  };

  it("lists real calls and only real grades, with evidence ids that exist in the file", () => {
    expect(snapshot.calls.length).toBeGreaterThan(0);
    const evidenceIds = new Set(snapshot.evidence.map((row) => row.id));
    const callIds = new Set(snapshot.calls.map((call) => call.id));
    for (const grade of snapshot.grades ?? []) {
      expect(["correct", "incorrect", "unavailable"]).toContain(grade.outcome);
      expect(callIds.has(grade.callId)).toBe(true);
      if (grade.evidenceId) expect(evidenceIds.has(grade.evidenceId)).toBe(true);
    }
  });
});
