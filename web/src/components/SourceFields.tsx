import { useState } from "react";
import { api } from "../api";
import type { Relation } from "../types";

export interface SourceValues { url: string; title: string; relation: Relation; quote: string; documentId?: number; documentName?: string }
export const emptySource: SourceValues = { url: "", title: "", relation: "supports", quote: "" };

/** What the API expects: the UI-only file name is left out. */
export const toPayload = ({ documentName: _name, ...rest }: SourceValues) => rest;

const MAX_MB = 10;

/** The fields for citing a source; shared by "Add a claim" and "Add evidence". */
export function SourceFields({ value, onChange }: { value: SourceValues; onChange: (v: SourceValues) => void }) {
  const set = <K extends keyof SourceValues>(k: K, v: SourceValues[K]) => onChange({ ...value, [k]: v });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    if (file.type !== "application/pdf") return setUploadError("Only PDF files can be uploaded.");
    if (file.size > MAX_MB * 1024 * 1024) return setUploadError(`PDFs can be at most ${MAX_MB} MB.`);
    setUploading(true);
    try {
      const { id } = await api.upload<{ id: number }>(`/v1/documents?name=${encodeURIComponent(file.name.slice(0, 200))}`, file);
      onChange({ ...value, documentId: id, documentName: file.name });
    } catch (err) { setUploadError((err as Error).message); }
    setUploading(false);
  };

  return (
    <>
      <label>{value.documentId ? "Where you downloaded the PDF from" : "Source link"}
        <input type="url" required maxLength={2000} placeholder="https://" value={value.url} onChange={(e) => set("url", e.target.value)} />
      </label>
      <label>Source title (optional)
        <input maxLength={200} value={value.title} onChange={(e) => set("title", e.target.value)} />
      </label>
      <label>This source…
        <select value={value.relation} onChange={(e) => set("relation", e.target.value as Relation)}>
          <option value="supports">supports the claim</option>
          <option value="contradicts">contradicts the claim</option>
          <option value="context">adds context</option>
        </select>
      </label>
      <label>Quote from the source (optional)
        <textarea maxLength={1000} rows={3} value={value.quote} onChange={(e) => set("quote", e.target.value)} />
      </label>
      <div className="pdf-field">
        <span className="field-label">PDF (optional)</span>
        {value.documentId ? (
          <p className="pdf-chosen">
            <span>📄 {value.documentName}</span>
            <button type="button" className="link" onClick={() => onChange({ ...value, documentId: undefined, documentName: undefined })}>Remove</button>
          </p>
        ) : (
          <input type="file" accept="application/pdf" disabled={uploading} onChange={(e) => pickFile(e.target.files?.[0])} aria-label="Upload a PDF" />
        )}
        <small className="muted">A PDF must be cited with the link above, the page you downloaded it from. Uploads are checked by AI and sometimes by a person.</small>
        {uploadError && <p className="notice notice-error" role="alert">{uploadError}</p>}
      </div>
    </>
  );
}
