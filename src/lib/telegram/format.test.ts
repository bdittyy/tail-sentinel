import { describe, expect, it } from "vitest";

import type { StoredCall } from "../ledger/ledger.js";
import type { StoredGrade } from "../grade/types.js";
import { formatAbout, formatCallLookup, formatCallPush, formatLatest, formatTrack, formatUsage, parseCommand, summarizeGrades } from "./format.js";

function call(overrides: Partial<StoredCall> = {}): StoredCall {
  return {
    id: "call-1",
    scannedAt: "2026-12-02T21:00:00.000Z",
    network: "solana",
    poolAddress: "POOLADDR",
    baseTokenAddress: "MINTADDR",
    baseTokenSymbol: "BONO",
    poolName: "BONO / SOL",
    verdict: "Caution",
    score: 75,
    reasonsJson: "[]",
    priceUsd: "0.01",
    reserveInUsd: "12532.11",
    fdvUsd: null,
    volumeH24Usd: "3000",
    evidenceIdsJson: "[]",
    gradeDue1h: "2026-12-02T22:00:00.000Z",
    gradeDue6h: "2026-12-03T03:00:00.000Z",
    gradeDue24h: "2026-12-03T21:00:00.000Z",
    memoText: "Verdict: Caution. Not financial advice.",
    memoSource: "template",
    verificationJson: "{}",
    ...overrides,
  };
}

describe("parseCommand", () => {
  it("reads a command, a bot suffix, and the argument", () => {
    expect(parseCommand("/call@TailSentinelBot BONO")).toEqual({ name: "call", arg: "BONO" });
    expect(parseCommand("/latest@TailSentinelBot")).toEqual({ name: "latest", arg: "" });
    expect(parseCommand("/start@TailSentinelBot")).toEqual({ name: "start", arg: "" });
    expect(parseCommand("/help")).toEqual({ name: "help", arg: "" });
    expect(parseCommand("/track")).toEqual({ name: "track", arg: "" });
    expect(parseCommand("hello")).toBeNull();
  });
});

describe("telegram text", () => {
  it("formats the latest calls and an empty ledger", () => {
    expect(formatLatest([])).toContain("No calls in the ledger yet.");
    const text = formatLatest([call()]);
    expect(text).toContain("BONO · Caution · score 75");
    expect(text).toContain("$12.5K");
    expect(text).toContain("https://tail-sentinel.vercel.app/call/call-1");
    expect(text.endsWith("Not financial advice. Tail Sentinel never trades.\nData by CoinGecko API")).toBe(true);
    expect(formatLatest([]).endsWith("Data by CoinGecko API")).toBe(true);
  });

  it("looks up a symbol and says when nothing matches", () => {
    expect(formatCallLookup([])).toContain("No call matched");
    expect(formatCallLookup([call()])).toContain("BONO / SOL");
  });

  it("formats a track summary and the empty state", () => {
    const empty = formatTrack([
      { label: "All", correct: 0, incorrect: 0, unavailable: 0 },
    ]);
    expect(empty).toContain("No calls have been graded yet");
    const text = formatTrack([{ label: "Caution", correct: 2, incorrect: 1, unavailable: 4 }]);
    expect(text).toContain("Caution: 2/3 correct (4 unavailable)");
  });

  it("summarizes hit rate by verdict and horizon", () => {
    const grades: StoredGrade[] = [
      grade("c1", "1h", "correct"),
      grade("c1", "6h", "incorrect"),
      grade("w1", "1h", "unavailable"),
    ];
    const verdicts = new Map([
      ["c1", "Caution"],
      ["w1", "Watch"],
    ]);
    const rows = summarizeGrades(grades, verdicts);
    expect(rows.find((row) => row.label === "Caution")).toMatchObject({ correct: 1, incorrect: 1, unavailable: 0 });
    expect(rows.find((row) => row.label === "1h")).toMatchObject({ correct: 1, unavailable: 1 });
    expect(rows.find((row) => row.label === "Avoid")).toMatchObject({ correct: 0, incorrect: 0, unavailable: 0 });
  });

  it("keeps the about text free of trade instructions", () => {
    const text = formatAbout();
    expect(text).toContain("autonomous Solana new-pool scout");
    expect(text).toContain("Watch, Caution, or Avoid");
    expect(text).toContain("/latest");
    expect(text).toContain("/help");
    expect(text).toContain("https://tail-sentinel.vercel.app");
    expect(text).toContain("never trades");
    expect(text.endsWith("Not financial advice. Tail Sentinel never trades.\nData by CoinGecko API")).toBe(true);
  });

  it("ends the channel push, track record, lookup, and usage replies with the attribution", () => {
    for (const text of [formatCallPush(call()), formatTrack([{ label: "All", correct: 1, incorrect: 0, unavailable: 0 }]), formatCallLookup([call()]), formatUsage(), formatUsage(true)]) {
      expect(text.endsWith("Not financial advice. Tail Sentinel never trades.\nData by CoinGecko API")).toBe(true);
    }
    expect(formatCallPush(call())).toContain("https://tail-sentinel.vercel.app/call/call-1");
  });
});

function grade(callId: string, horizon: string, outcome: string): StoredGrade {
  return {
    callId,
    horizon,
    gradedAt: "2026-12-02T23:00:00.000Z",
    priceUsd: "1",
    reserveInUsd: "1",
    pctChangePrice: -10,
    pctChangeLiquidity: -10,
    outcome,
    evidenceId: "e1",
  };
}
