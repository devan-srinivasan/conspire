import { Link } from "react-router-dom";
import { formatEventDate } from "../labels";
import type { BoardCard } from "../types";
import { KindTag, VerdictText } from "./Tags";

/** Only cards with an event date appear here; the rest stay on the graph. */
export function Timeline({ cards }: { cards: BoardCard[] }) {
  const dated = cards.filter((c) => c.eventAt).sort((a, b) => a.eventAt!.localeCompare(b.eventAt!));
  if (!dated.length) return <p className="muted">No dated events on this topic yet.</p>;
  return (
    <ol className="timeline">
      {dated.map((c) => (
        <li key={c.id}>
          <time className="timeline-date">{formatEventDate(c.eventAt!)}</time>
          <div className="timeline-card">
            <KindTag kind={c.kind} />
            <Link to={`/cards/${c.id}`} className="pin-title">{c.title}</Link>
            {c.summary && <p className="pin-summary">{c.summary}</p>}
            <VerdictText verdict={c.verdict} sources={c.sourceCount} />
          </div>
        </li>
      ))}
    </ol>
  );
}
