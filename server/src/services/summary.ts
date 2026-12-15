/** What a summarizer sees: each theory with the checked cards tied to it. Unchecked or contradicted cards are left out. */
export interface TheoryEvidence {
  title: string;
  /** Cards whose own sources check out, with which way they point at the theory. */
  supportedBy: { title: string; kind: string; points: "for" | "against" | "related" }[];
}

export interface TopicSummary {
  text: string;
  /** True while the text comes from the placeholder instead of a model. */
  placeholder: boolean;
}

export interface Summarizer {
  summarize(theories: TheoryEvidence[]): string;
}

/**
 * PLACEHOLDER: stitches a summary together from card titles. Replace with an AI summarizer that
 * is regenerated whenever a theory, fact or event is added, and that may only state what the
 * supported cards say.
 */
export const placeholderSummarizer: Summarizer = {
  summarize(theories) {
    return theories
      .map((t) => {
        if (!t.supportedBy.length) return `${t.title}: no supported facts or events are tied to this theory yet.`;
        const list = (points: string) => t.supportedBy.filter((c) => c.points === points).map((c) => c.title);
        const against = list("against"), forIt = list("for");
        const parts = [
          against.length && `Supported evidence against it: ${against.join("; ")}.`,
          forIt.length && `Supported evidence for it: ${forIt.join("; ")}.`,
        ].filter(Boolean);
        return `${t.title}: ${parts.join(" ") || "supported cards are tied to it without a stated direction."}`;
      })
      .join("\n\n");
  },
};
