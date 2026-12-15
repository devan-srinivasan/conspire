import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { FormError } from "../components/Async";

export function NewTopicPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { slug } = await api.post<{ slug: string }>("/v1/topics", { title, description });
      navigate(`/topics/${slug}`);
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <form className="form narrow" onSubmit={submit}>
      <h1>New topic</h1>
      <label>Title<input required minLength={3} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Description<textarea rows={3} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <FormError message={error} />
      <button className="btn btn-red">Create topic</button>
    </form>
  );
}
