/** The single interface every model plugs in behind (see build plan: "One interface for every model"). */
export type Relation = "supports" | "partial" | "unrelated" | "contradicts";
export type Severity = "low" | "medium" | "high";
export type DeclaredRelation = "supports" | "contradicts" | "context";

export interface VerifierInput {
  claim: string;
  passages: string[]; // best passages from the source snapshot
  severity: Severity;
  /** What the submitter says the source does. Real verifiers must ignore this; only the placeholder reads it. */
  declaredRelation: DeclaredRelation;
  /** Set when the source is an uploaded PDF. `originUrl` is the page it was downloaded from. */
  document?: { id: number; originUrl: string };
}

export interface VerifierOutput {
  relation: Relation;
  confidence: number; // 0 to 1
  quote: string;
  rationale: string;
  /** True when the model is unsure (e.g. a PDF it cannot match to its origin): a human decides. */
  escalate?: boolean;
}

export interface Verifier {
  readonly name: string;
  check(input: VerifierInput): Promise<VerifierOutput>;
}
