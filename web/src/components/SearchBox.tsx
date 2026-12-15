import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

/** Search field shared by the nav bar and the topic page. Clearing it returns to the home page. */
export function SearchBox({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const urlQuery = useSearchParams()[0].get("q") ?? "";
  const [q, setQ] = useState(urlQuery);

  // Keep the field in step with the page: shows the active query, empties elsewhere.
  useEffect(() => setQ(pathname === "/search" ? urlQuery : ""), [pathname, urlQuery]);

  const onChange = (value: string) => {
    setQ(value);
    if (!value.trim() && pathname === "/search") navigate("/");
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <form className={`search ${className}`} onSubmit={onSubmit} role="search">
      <input type="search" value={q} onChange={(e) => onChange(e.target.value)} placeholder="Search topics, claims and sources" aria-label="Search" maxLength={100} />
    </form>
  );
}
