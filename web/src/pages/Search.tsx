import { Link, useSearchParams } from "react-router-dom";
import { Async } from "../components/Async";
import { VerdictBadge } from "../components/Tags";
import { KindTag } from "../components/Tags";
import { useApi } from "../hooks";
import type { TopicSummary, Verdict, Kind } from "../types";
import { TopicTile } from "./Home";

interface Results {
  topics: TopicSummary[];
  cards: { id: number; kind: Kind; title: string; verdict: Verdict }[];
  sources: { title: string; url: string; domain: string }[];
}

export function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get("q") ?? "";
  const { data, error } = useApi<Results>(`/v1/search?q=${encodeURIComponent(q)}`);

  return (
    <>
      <h1>Results for “{q}”</h1>
      <Async data={data} error={error}>
        {(r) => (
          <>
            {!r.topics.length && !r.cards.length && !r.sources.length && <p className="muted">Nothing matched.</p>}
            {r.topics.length > 0 && <><h2>Topics</h2><div className="grid">{r.topics.map((t, i) => <TopicTile key={t.slug} t={t} i={i} />)}</div></>}
            {r.cards.length > 0 && (
              <><h2>Claims</h2>
                <div className="list">
                  {r.cards.map((c) => (
                    <Link key={c.id} to={`/cards/${c.id}`} className="row">
                      <KindTag kind={c.kind} /><span className="row-title">{c.title}</span><VerdictBadge verdict={c.verdict} />
                    </Link>
                  ))}
                </div></>
            )}
            {r.sources.length > 0 && (
              <><h2>Sources</h2>
                <div className="list">
                  {r.sources.map((s) => (
                    <a key={s.url} className="row" href={s.url} target="_blank" rel="noopener noreferrer">
                      <span className="row-title">{s.title || s.url}</span><span className="muted">{s.domain}</span>
                    </a>
                  ))}
                </div></>
            )}
          </>
        )}
      </Async>
    </>
  );
}
