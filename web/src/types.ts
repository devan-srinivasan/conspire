export type Kind = "fact" | "theory" | "event";
export type Verdict = "pending" | "supported" | "contradicted" | "weak";
export type Relation = "supports" | "contradicts" | "context";

export interface User { id: number; username: string }
export interface TopicSummary {
  slug: string; title: string; description: string;
  counts: Record<Kind, number>;
}
export interface BoardCard {
  id: number; kind: Kind; title: string; summary: string; eventAt: string | null;
  verdict: Verdict; sourceCount: number;
  upvotes: number; downvotes: number; myVote: 1 | -1 | 0;
}
/** `pending` while the verifier works, `in_review` while a human does; only `verified` strings can be appealed. */
export type EdgeStatus = "pending" | "verified" | "in_review";
export interface Edge { id: number; from: number; to: number; relation: string; appealed: boolean; status: EdgeStatus }
export interface TopicDetail {
  topic: { slug: string; title: string; description: string; updated_at: string };
  followers: number; following: boolean; summary: { text: string; placeholder: boolean } | null;
  cards: BoardCard[]; edges: Edge[];
}
export interface CardDetail {
  card: {
    id: number; kind: Kind; title: string; summary: string; eventAt: string | null; verdict: Verdict;
    createdAt: string; author: string | null; arguments?: { quote: string; rebuttal: string }[];
  };
  claim: { id: number; text: string; status: string; lastVerifiedAt: string | null };
  sources: {
    url: string; domain: string; title: string; relation: Relation; quote: string;
    documentId: number | null; documentName: string | null; documentSize: number | null;
    result: "pass" | "fail" | null; rationale: string | null;
  }[];
  linked: { id: number; kind: Kind; title: string; verdict: Verdict; relation: string; sourceCount: number }[];
  topic: { slug: string; title: string } | null;
}
export interface Submission {
  id: number; cardId: number | null; title: string; kind: Kind; topic: string | null;
  status: "accepted" | "in_review" | "rejected"; reason: string | null; createdAt: string;
}
export interface Profile {
  user: { id: number; username: string; email: string | null; createdAt: string };
  submissions: Submission[];
  follows: { slug: string; title: string }[];
}
