import { useState, type FormEvent } from "react";
import { api } from "../api";
import { FormError } from "./Async";
import { SourceFields, emptySource, toPayload } from "./SourceFields";

/** "Add evidence": cite one more source on a card. Used on the card page and in the board panel. */
export function AddEvidence({ cardId, onAdded }: { cardId: number; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(emptySource);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.post<{ inReview: boolean }>(`/v1/cards/${cardId}/sources`, toPayload(source));
      setSource(emptySource); setOpen(false); setError(null);
      setNote(r.inReview ? "Thanks. This source is waiting on a review before it counts." : null);
      onAdded();
    } catch (err) { setError((err as Error).message); }
  };

  if (!open) return <><button className="btn btn-red" onClick={() => { setOpen(true); setNote(null); }}>Add evidence</button>{note && <p className="notice">{note}</p>}</>;
  return (
    <form className="form panel" onSubmit={submit}>
      <h3>Add evidence</h3>
      <SourceFields value={source} onChange={setSource} />
      <FormError message={error} />
      <div className="actions"><button className="btn btn-red">Submit</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
