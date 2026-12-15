import { useState } from "react";
import { api } from "../api";
import type { BoardCard } from "../types";
import type { LinkRelation } from "./CardPanel";

/**
 * Opens when a string is dragged between two cards. Evidence must be a fact: the dropped card if it is
 * one, otherwise the card the string started from. The server then runs the tie through verification.
 */
export function TiePanel({ from, to, onDone, onClose }: { from: BoardCard; to: BoardCard; onDone: (note: string | null) => void; onClose: () => void }) {
  const [relation, setRelation] = useState<LinkRelation>("supports");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fact, card] = to.kind === "fact" ? [to, from] : from.kind === "fact" ? [from, to] : [null, null];

  const confirm = async () => {
    if (!fact || !card) return;
    setBusy(true); setError(null);
    try {
      const res = await api.post<{ status: string }>(`/v1/cards/${card.id}/links`, { cardId: fact.id, relation });
      onDone(res.status === "in_review" ? "That tie passed the first check and is waiting for a reviewer before it appears." : null);
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };

  return (
    <aside className="glass hud-card hud-appeal" aria-label="Tie a fact">
      <button className="hud-close" onClick={onClose} aria-label="Close">×</button>
      <h2>Tie a fact</h2>
      {!fact || !card ? (
        <p className="notice notice-error" role="alert">Evidence has to be a fact. Drag the string so that one of the two cards is a fact.</p>
      ) : (
        <div className="hud-actions">
          <p className="hud-desc"><strong>{fact.title}</strong></p>
          <label>…
            <select value={relation} onChange={(e) => setRelation(e.target.value as LinkRelation)}>
              <option value="supports">supports</option>
              <option value="contradicts">contradicts</option>
            </select>
          </label>
          <p className="hud-desc"><strong>{card.title}</strong></p>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <button className="btn btn-red" onClick={confirm} disabled={busy}>{busy ? "Checking…" : "Tie them"}</button>
        </div>
      )}
    </aside>
  );
}
