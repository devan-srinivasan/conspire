import { useState } from "react";
import { Link } from "react-router-dom";
import { Async } from "../components/Async";
import { useAuth } from "../auth";
import { useApi } from "../hooks";
import { plural } from "../labels";
import type { TopicSummary } from "../types";

const FILTERS = [["all", "All"], ["trending", "Trending"], ["recent", "Recently updated"], ["following", "Following"]] as const;
const TINTS = ["#e4ddd0", "#dde3ee", "#e6e0ee", "#e0e5de", "#ede3d9", "#dedfe5"];

export const TopicTile = ({ t, i }: { t: TopicSummary; i: number }) => (
  <Link to={`/topics/${t.slug}`} className="tile">
    <div className="tile-img" style={{ background: TINTS[i % TINTS.length] }}>Header image</div>
    <div className="tile-body">
      <h2>{t.title}</h2>
      <p>{t.description}</p>
      <div className="tags">
        <span className="tag tag-fact">{plural(t.counts.fact, "fact", "facts")}</span>
        <span className="tag tag-theory">{plural(t.counts.theory, "theory", "theories")}</span>
        <span className="tag tag-event">{plural(t.counts.event, "event", "events")}</span>
      </div>
    </div>
  </Link>
);

export function HomePage() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const { data, error } = useApi<TopicSummary[]>(`/v1/topics?filter=${filter}`);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Topics</h1>
          <p className="lede">Every claim on a topic page cites a source, and every source is checked to confirm it says what the claim says.</p>
        </div>
        <div className="pills" role="group" aria-label="Filter topics">
          {FILTERS.map(([key, label]) => (
            <button key={key} className={`pill ${filter === key ? "pill-on" : ""}`} onClick={() => setFilter(key)}>{label}</button>
          ))}
        </div>
      </div>
      <Async data={data} error={error}>
        {(topics) =>
          topics.length ? (
            <div className="grid">{topics.map((t, i) => <TopicTile key={t.slug} t={t} i={i} />)}</div>
          ) : (
            <p className="muted">{filter === "following" && !user ? "Sign in to follow topics." : "No topics here yet."}</p>
          )
        }
      </Async>
    </>
  );
}
