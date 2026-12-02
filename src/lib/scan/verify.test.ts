import { describe, expect, it } from "vitest";

import { numbersIn, valuesMatch, verifyMemo, type MemoDraft } from "./verify.js";

const body = JSON.stringify({
  data: { attributes: { reserve_in_usd: "12532.1107", mint_authority: "no" } },
});

describe("verifyMemo", () => {
  it("keeps a sentence whose number is the cited ledger value", () => {
    const draft: MemoDraft = {
      source: "llm",
      claims: [
        {
          text: "Liquidity is on the book. Observed value is 12532.1107.",
          evidenceId: "e1",
          jsonPath: "data.attributes.reserve_in_usd",
          value: "12532.1107",
        },
      ],
    };
    const result = verifyMemo(draft, "Caution", (id) => (id === "e1" ? body : null));
    expect(result.stats).toMatchObject({ claims: 1, verified: 1, dropped: 0, numbersUntraced: 0 });
    expect(result.publishedText).toContain("12532.1107");
    expect(result.publishedText).toContain("Verdict: Caution.");
  });

  it("drops a hallucinated number and a wrong path", () => {
    const draft: MemoDraft = {
      source: "llm",
      claims: [
        {
          text: "The reserve is 999999.",
          evidenceId: "e1",
          jsonPath: "data.attributes.reserve_in_usd",
          value: "999999",
        },
        {
          text: "Mint authority is no, and the secret score is 4.",
          evidenceId: "e1",
          jsonPath: "data.attributes.mint_authority",
          value: "no",
        },
      ],
    };
    const result = verifyMemo(draft, "Watch", () => body);
    expect(result.stats.verified).toBe(0);
    expect(result.stats.dropped).toBe(2);
    expect(result.publishedText).not.toContain("999999");
    expect(result.publishedText).not.toContain("secret score");
    expect(result.publishedText).toContain("Verdict: Watch.");
  });

  it("drops a sentence that calls the token safe or names another verdict", () => {
    const draft: MemoDraft = {
      source: "llm",
      claims: [
        { text: "This token is safe.", evidenceId: null, jsonPath: null, value: null },
        { text: "Verdict is Avoid.", evidenceId: null, jsonPath: null, value: null },
      ],
    };
    const result = verifyMemo(draft, "Watch", () => null);
    expect(result.stats.dropped).toBe(2);
    expect(result.publishedText.toLowerCase()).not.toContain("safe");
  });

  it("accepts a rounded citation and rejects a different magnitude", () => {
    expect(valuesMatch("12532.1107", "12532.11")).toBe(true);
    expect(valuesMatch("12532.1107", "12,532.11")).toBe(true);
    expect(valuesMatch("72.74778837438193", "72.7")).toBe(true);
    expect(valuesMatch("10.72", "10.7")).toBe(true);
    expect(valuesMatch("12532.1107", "99000")).toBe(false);
    expect(valuesMatch("72.74778837438193", "80")).toBe(false);
    expect(numbersIn("Address 7TprYui stays intact. Value is 10.72.")).toEqual(["10.72"]);
  });

  it("keeps a memo sentence that rounds a GT score to one decimal", () => {
    const raw = JSON.stringify({ data: { attributes: { gt_score: 72.74778837438193 } } });
    const draft: MemoDraft = {
      source: "llm",
      claims: [
        {
          text: "GT score is 72.7.",
          evidenceId: "e1",
          jsonPath: "data.attributes.gt_score",
          value: "72.7",
        },
      ],
    };
    const result = verifyMemo(draft, "Watch", () => raw);
    expect(result.stats.dropped).toBe(0);
    expect(result.stats.numbersUntraced).toBe(0);
    expect(result.kept[0]?.value).toBe("72.7");
  });
});
