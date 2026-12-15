import { KIND_LABEL, VERDICT_LABEL, plural } from "../labels";
import type { Kind, Verdict } from "../types";

export const KindTag = ({ kind, extra }: { kind: Kind; extra?: string }) => (
  <span className={`tag tag-${kind}`}>{KIND_LABEL[kind].toUpperCase()}{extra ? ` · ${extra}` : ""}</span>
);

export function VerdictText({ verdict, sources }: { verdict: Verdict; sources?: number }) {
  const label = VERDICT_LABEL[verdict];
  return (
    <span className={`verdict verdict-${verdict}`}>
      {label}
      {sources !== undefined && verdict !== "contradicted" && ` · ${plural(sources, "source", "sources")}`}
    </span>
  );
}

export const VerdictBadge = ({ verdict }: { verdict: Verdict }) => (
  <span className={`badge badge-${verdict}`}>{VERDICT_LABEL[verdict]}</span>
);
