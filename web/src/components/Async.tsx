import type { ReactNode } from "react";

/** Shared loading / error states so pages only render the happy path. */
export function Async<T>({ data, error, children }: { data: T | null; error: string | null; children: (d: T) => ReactNode }) {
  if (error) return <p className="notice notice-error" role="alert">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  return <>{children(data)}</>;
}

export const FormError = ({ message }: { message: string | null }) =>
  message ? <p className="notice notice-error" role="alert">{message}</p> : null;
