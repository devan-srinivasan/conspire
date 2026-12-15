import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { FormError } from "../components/Async";
import { SourceFields, emptySource, toPayload } from "../components/SourceFields";
import type { Kind } from "../types";

export function AddClaimPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const [kind, setKind] = useState<Kind>("fact");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [eventAt, setEventAt] = useState("");
  const [source, setSource] = useState(emptySource);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { id } = await api.post<{ id: number }>(`/v1/topics/${slug}/cards`, { kind, title, summary, eventAt: kind === "event" ? eventAt : undefined, source: toPayload(source) });
      navigate(`/cards/${id}`);
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <form className="form narrow" onSubmit={submit}>
      <h1>Add a claim</h1>
      <p className="muted">Every claim must cite a source. It is checked in the background and the result appears on the card.</p>
      <label>Type
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="fact">Fact</option><option value="theory">Theory</option><option value="event">Event</option>
        </select>
      </label>
      <label>Claim<input required minLength={5} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Details (optional)<textarea rows={3} maxLength={500} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
      {kind === "event" && (
        <label>Date<input required placeholder="YYYY, YYYY-MM or YYYY-MM-DD" pattern="\d{4}(-\d{2}(-\d{2})?)?" value={eventAt} onChange={(e) => setEventAt(e.target.value)} /></label>
      )}
      <SourceFields value={source} onChange={setSource} />
      <FormError message={error} />
      <button className="btn btn-red">Submit claim</button>
    </form>
  );
}
