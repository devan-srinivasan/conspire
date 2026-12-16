import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { useApi } from "../hooks";
import { formatEventDate } from "../labels";
import type { CardDetail, EdgeStatus, Relation } from "../types";
import { AddEvidence } from "./AddEvidence";
import { KindTag, VerdictBadge } from "./Tags";

export type LinkRelation = Exclude<Relation, "context">;
/** A string on the board, described for people: the fact, how it bears on the card, and the card. */
export interface Tie { edgeId: number; fromId: number; toId: number; factTitle: string; cardTitle: string; relation: string; appealed: boolean; status: EdgeStatus }
interface Props {
  id: number;
  version: number; // bump to refetch after the board changed
  linking: LinkRelation | null;
  onLinking: (r: LinkRelation | null) => void;
  linkError: string | null;
  /** Strings touching this card. */
  ties: Tie[];
  appealId: number | null;
  onAppeal: (edgeId: number) => void;
  onChanged: () => void;
  onClose: () => void;
}

/** A compact card view that floats over the board: read it, cite more evidence, or tie a fact to it. */
export function CardPanel({ id, version, linking, onLinking, linkError, ties, appealId, onAppeal, onChanged, onClose }: Props) {
  const { user } = useAuth();
  const { data, error, reload } = useApi<CardDetail>(`/v1/cards/${id}?v=${version}`);
  const changed = () => { reload(); onChanged(); };

  return (
    <aside className="glass hud-card" aria-label="Selected card">
      <button className="hud-close" onClick={onClose} aria-label="Close">×</button>
      {error && <p className="notice notice-error">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <div className="tags"><KindTag kind={data.card.kind} extra={data.card.eventAt ? formatEventDate(data.card.eventAt) : undefined} /><VerdictBadge verdict={data.card.verdict} /></div>
          <h2>{data.card.title}</h2>
          {data.card.summary && <p className="hud-desc">{data.card.summary}</p>}

          <h3>Sources</h3>
          <ul className="mini-sources">
            {data.sources.length === 0 && <li className="muted">No sources yet.</li>}
            {data.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.title || s.domain}</a>
                <span className="muted"> · {s.relation}{s.documentId && <> · <a href={`/api/v1/documents/${s.documentId}`} download>PDF</a></>}{s.result === "fail" && " · flagged"}</span>
              </li>
            ))}
          </ul>

          {ties.length > 0 && (
            <>
              <h3>Connections</h3>
              <ul className="tie-list">
                {ties.map((t) => (
                  <li key={t.edgeId}>
                    <span className="tie-title">{t.fromId === id ? t.cardTitle : t.factTitle} <span className="muted">· {t.fromId === id ? `this ${t.relation === "supports" ? "supports" : "contradicts"} it` : t.relation}</span></span>
                    {t.status !== "verified" ? <span className="muted tie-pending">{t.status === "pending" ? "checking…" : "in review"}</span>
                      : user && <button className={`appeal-btn${t.edgeId === appealId ? " on" : ""}`} disabled={t.appealed} onClick={() => onAppeal(t.edgeId)} aria-label="Appeal this connection" title={t.appealed ? "Already appealed" : "Appeal this connection"}>⚑</button>}
                  </li>
                ))}
              </ul>
            </>
          )}

          {user ? (
            <div className="hud-actions">
              {linking ? (
                <div className="linking">
                  <p><strong>Click a highlighted fact on the board.</strong></p>
                  <label>That fact…
                    <select value={linking} onChange={(e) => onLinking(e.target.value as LinkRelation)}>
                      <option value="supports">supports this card</option>
                      <option value="contradicts">contradicts this card</option>
                    </select>
                  </label>
                  {linkError && <p className="notice notice-error" role="alert">{linkError}</p>}
                  <button className="btn" onClick={() => onLinking(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <AddEvidence cardId={id} onAdded={changed} />
                  <button className="btn" onClick={() => onLinking("supports")}>Tie a fact to this</button>
                </>
              )}
            </div>
          ) : <p className="muted"><Link to="/signin">Sign in</Link> to add evidence.</p>}
          <Link to={`/cards/${id}`} className="back">Open full page →</Link>
        </>
      )}
    </aside>
  );
}
