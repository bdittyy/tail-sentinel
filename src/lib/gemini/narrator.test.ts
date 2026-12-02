import { describe, expect, it, vi } from "vitest";

import type { NarratorInput } from "../scan/memo.js";
import { GeminiConfigError, writeGeminiMemo } from "./narrator.js";

const KEY = "gemini-key-not-real";

const input: NarratorInput = {
  verdict: "Caution",
  reasons: [{ code: "reserve_thin", level: "caution", message: "Liquidity is thin.", evidenceId: "e1", jsonPath: "data[0].attributes.reserve_in_usd", observed: "9000" }],
  facts: [{ label: "Reserve in USD", evidenceId: "e1", jsonPath: "data[0].attributes.reserve_in_usd", value: "9000" }],
};

describe("writeGeminiMemo", () => {
  it("sends the key as a header and parses the sentences", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    sentences: [
                      {
                        text: "Liquidity is thin. Observed value is 9000.",
                        evidence_id: "e1",
                        json_path: "data[0].attributes.reserve_in_usd",
                        value: "9000",
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    );

    const draft = await writeGeminiMemo({ apiKey: KEY, model: "gemini-3.5-flash-lite", input, fetchImpl });
    expect(draft.source).toBe("llm");
    expect(draft.claims[0]?.value).toBe("9000");
    expect(draft.claims[0]?.evidenceId).toBe("e1");

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(url).not.toContain(KEY);
    expect(init.headers["x-goog-api-key"]).toBe(KEY);
    const sent = JSON.parse(init.body) as { contents: Array<{ parts: Array<{ text: string }> }> };
    expect(sent.contents[0]?.parts[0]?.text).toContain("Do not say the token is safe");
    expect(sent.contents[0]?.parts[0]?.text).toContain("9000");
    expect(sent.contents[0]?.parts[0]?.text).not.toContain(KEY);
  });

  it("throws on a Gemini error without echoing the key", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429 }));
    const error = await writeGeminiMemo({ apiKey: KEY, model: "gemini-3.5-flash-lite", input, fetchImpl }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("429");
    expect((error as Error).message).not.toContain(KEY);
    expect(error).not.toBeInstanceOf(GeminiConfigError);
  });

  it("treats a 404 for a retired model as a config error", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 404,
              message: "models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite",
              status: "NOT_FOUND",
            },
          }),
          { status: 404 },
        ),
    );
    const error = await writeGeminiMemo({ apiKey: KEY, model: "gemini-2.5-flash", input, fetchImpl }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(GeminiConfigError);
    expect((error as Error).message).toMatch(/Gemini config error/);
    expect((error as Error).message).toContain("gemini-2.5-flash");
    expect((error as Error).message).toContain("gemini-3.5-flash-lite");
    expect((error as Error).message).toContain("no longer available");
    expect((error as Error).message).not.toContain(KEY);
  });
});
