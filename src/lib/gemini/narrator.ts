/**
 * Server-side Gemini narrator.
 *
 * The API key is passed in by the scanner. It is sent as the header
 * x-goog-api-key and never placed in the URL. Do not import this from a
 * browser component.
 */

import type { NarratorInput } from "../scan/memo.js";
import type { MemoClaim, MemoDraft } from "../scan/verify.js";

const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

/** The configured model id is rejected by Gemini. This is a config problem, not a transient outage. */
export class GeminiConfigError extends Error {
  readonly name = "GeminiConfigError";

  constructor(message: string) {
    super(message);
  }
}

export interface GeminiNarratorOptions {
  apiKey: string;
  model: string;
  input: NarratorInput;
  fetchImpl?: typeof fetch;
}

export async function writeGeminiMemo(options: GeminiNarratorOptions): Promise<MemoDraft> {
  if (typeof (globalThis as { window?: unknown }).window !== "undefined") {
    throw new Error("The Gemini narrator can only run on the server.");
  }
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is empty.");
  if (/[\r\n]/.test(apiKey)) throw new Error("GEMINI_API_KEY contains a newline and was refused.");
  if (!/^[A-Za-z0-9._-]+$/.test(options.model)) {
    throw new GeminiConfigError(`Gemini config error: GEMINI_MODEL must be a model id such as ${DEFAULT_MODEL}.`);
  }

  const url = `${GEMINI_ORIGIN}/${options.model}:generateContent`;
  if (url.includes(apiKey)) throw new Error("Refusing to send the Gemini key in the URL.");

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(requestBody(options.input)),
    signal: AbortSignal.timeout(20_000),
  });
  const raw = await response.text();
  if (response.status === 404) {
    const detail = clip(errorDetail(raw));
    const google = detail ? ` Google said: ${detail}` : "";
    throw new GeminiConfigError(
      `Gemini config error: model "${options.model}" is not available (HTTP 404). Set GEMINI_MODEL to a current model such as ${DEFAULT_MODEL}.${google}`,
    );
  }
  if (!response.ok) {
    throw new Error(`Gemini request failed (${response.status}). ${clip(errorDetail(raw))}`);
  }

  const text = extractText(raw);
  const parsed = JSON.parse(text) as { sentences?: unknown };
  if (!Array.isArray(parsed.sentences) || parsed.sentences.length === 0) {
    throw new Error("Gemini returned no sentences.");
  }
  const claims: MemoClaim[] = parsed.sentences.map(readSentence);
  return { source: "llm", claims };
}

function requestBody(input: NarratorInput): unknown {
  const allowed = input.facts.map((fact) => ({
    evidence_id: fact.evidenceId,
    json_path: fact.jsonPath,
    value: fact.value,
    label: fact.label,
  }));
  const prompt = [
    "Write a short memo about one Solana pool.",
    `The verdict is already decided: ${input.verdict}. Do not change it. Do not name any other verdict.`,
    "Use only the facts below. Every sentence must copy one fact's evidence_id, json_path, and value exactly.",
    "In the sentence text, round scores and percentages to 1 decimal place and USD amounts to 2 decimal places. Do not use K or M suffixes.",
    "The value field must be the exact raw fact value, or that same number rounded as in the sentence. Do not invent a different number.",
    "Do not say the token is safe.",
    "Do not recommend buying, selling, or trading. This is not financial advice.",
    "Reasons already found by the rules:",
    ...input.reasons.map((reason) => `- ${reason.level}: ${reason.message}`),
    "Facts you may cite:",
    JSON.stringify(allowed),
  ].join("\n");

  return {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        required: ["sentences"],
        properties: {
          sentences: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              required: ["text", "evidence_id", "json_path", "value"],
              properties: {
                text: { type: "STRING" },
                evidence_id: { type: "STRING" },
                json_path: { type: "STRING" },
                value: { type: "STRING" },
              },
            },
          },
        },
      },
    },
  };
}

function extractText(raw: string): string {
  const parsed = JSON.parse(raw) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = parsed.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  if (!text.trim()) throw new Error("Gemini returned an empty body.");
  return text;
}

function readSentence(value: unknown): MemoClaim {
  if (!value || typeof value !== "object") throw new Error("Gemini returned a sentence that is not an object.");
  const row = value as Record<string, unknown>;
  if (typeof row.text !== "string" || typeof row.evidence_id !== "string" || typeof row.json_path !== "string") {
    throw new Error("Gemini returned a sentence missing text or a citation.");
  }
  const cited = row.value;
  return {
    text: row.text,
    evidenceId: row.evidence_id,
    jsonPath: row.json_path,
    value: cited === null || cited === undefined ? null : String(cited),
  };
}

function errorDetail(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: unknown } };
    return typeof parsed.error?.message === "string" ? parsed.error.message : "";
  } catch {
    return "";
  }
}

function clip(text: string): string {
  return text.replace(/\s+/g, " ").slice(0, 200);
}
