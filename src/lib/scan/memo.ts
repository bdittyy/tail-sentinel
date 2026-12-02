import type { CitedFact, Reason, Verdict } from "./risk.js";
import type { MemoClaim, MemoDraft } from "./verify.js";

export interface NarratorInput {
  verdict: Verdict;
  reasons: Reason[];
  facts: CitedFact[];
}

/** Memo built only from rule results. Used when Gemini is unset or the request fails. */
export function templateMemo(input: NarratorInput): MemoDraft {
  const claims: MemoClaim[] = input.reasons.map((reason) => {
    if (reason.evidenceId && reason.jsonPath && reason.observed !== null) {
      return {
        text: `${reason.message} Observed value is ${reason.observed}.`,
        evidenceId: reason.evidenceId,
        jsonPath: reason.jsonPath,
        value: reason.observed,
      };
    }
    return {
      text: reason.message,
      evidenceId: reason.evidenceId,
      jsonPath: reason.jsonPath,
      value: null,
    };
  });
  return { source: "template", claims };
}
