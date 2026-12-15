import { FormEvent, useState } from "react";
import { api } from "../api";
import type { Tie } from "./CardPanel";

interface Result { status: "approved" | "rejected" | "in_review"; decision: string }

/** Challenge one string. The appeal system decides; today it approves everything and removes the string. */
export function AppealPanel({ tie, onDone, onClose }: { tie: Tie; onDone: () => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      setResult(await api.post<Result>(`/v1/edges/${tie.edgeId}/appeals`, { reason }));
      onDone(); // the string may be gone: refresh the board
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };

  const outcome = {
    approved: "Appeal approved. The connection was removed.",
    rejected: "Appeal reviewed. The connection stays.",
    in_review: "Appeal received. It is waiting for a reviewer; the connection stays until then.",
  };

  return (
    <aside className="glass hud-card hud-appeal" aria-label="Appeal a connection">
      <button className="hud-close" onClick={onClose} aria-label="Close">×</button>
      <h2>Appeal this string</h2>
      <p className="hud-desc"><strong>{tie.factTitle}</strong> <span className="muted">{tie.relation}</span> <strong>{tie.cardTitle}</strong></p>
      {result ? (
        <>
          <p className="notice" role="status">{outcome[result.status]}</p>
          <small className="muted">{result.decision}</small>
          <div className="hud-actions"><button className="btn" onClick={onClose}>Done</button></div>
        </>
      ) : (
        <form onSubmit={submit} className="hud-actions">
          <label>Why is this connection wrong?
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required minLength={5} />
          </label>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <button className="btn btn-red" disabled={busy}>{busy ? "Submitting…" : "Submit appeal"}</button>
          <small className="muted">Appeals are checked automatically for now; later they'll be triaged by AI and reviewed by a person.</small>
        </form>
      )}
    </aside>
  );
}
