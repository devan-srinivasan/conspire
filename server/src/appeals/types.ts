export interface AppealInput {
  /** The string being challenged. */
  edge: { id: number; fromTitle: string; toTitle: string; relation: string };
  reason: string;
}

export type AppealDecision =
  | { decision: "uphold"; rationale: string } // the appeal is right: the string comes down
  | { decision: "reject"; rationale: string } // the string stays
  | { decision: "escalate"; rationale: string }; // a human decides

/** The single interface appeals are triaged behind: today auto-approve, later an AI then a human. */
export interface AppealReviewer {
  readonly name: string;
  review(input: AppealInput): Promise<AppealDecision>;
}
