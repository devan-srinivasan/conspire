import { config } from "../config.js";
import type { Verifier } from "./types.js";

/**
 * PLACEHOLDER: approves everything, uploaded PDFs included. A real PDF check extracts the text,
 * confirms the origin page really hosts it, and returns `escalate: true` when it cannot. Replace with real model-backed verifiers
 * (tier 1 classifier, tier 2 LLM judge, ...) behind the same `Verifier` interface.
 */
export const approveAllVerifier: Verifier = {
  name: "placeholder-approve-all",
  async check({ declaredRelation }) {
    if (config.placeholderLatencyMs) await new Promise((r) => setTimeout(r, config.placeholderLatencyMs));
    return {
      relation: declaredRelation === "contradicts" ? "contradicts" : "supports",
      confidence: 1,
      quote: "",
      rationale: "Placeholder verifier: automatic approval, no model has checked this source yet.",
    };
  },
};
