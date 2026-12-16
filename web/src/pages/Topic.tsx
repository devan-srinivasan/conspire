import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { Async } from "../components/Async";
import { AppealPanel } from "../components/AppealPanel";
import { CardPanel, type LinkRelation, type Tie } from "../components/CardPanel";
import { TiePanel } from "../components/TiePanel";
import { Graph } from "../components/Graph";
import { SearchBox } from "../components/SearchBox";
import { Timeline } from "../components/Timeline";
import { useAuth } from "../auth";
import { useApi } from "../hooks";
import { plural } from "../labels";
import type { BoardCard, Kind, TopicDetail } from "../types";

/** Full-screen topic: the board fills the window and the controls float over it as glass panels. */
export function TopicPage() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const { data, error, reload } = useApi<TopicDetail>(`/v1/topics/${slug}`);
  const [view, setView] = useState<"graph" | "timeline">("graph");
  const [copied, setCopied] = useState(false);
  const [showSummary, setShowSummary] = useState(true);
  const [show, setShow] = useState({ fact: true, event: true });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [linking, setLinking] = useState<LinkRelation | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null); // how a tie turned out, when it needs saying
  const [watching, setWatching] = useState<number[]>([]); // strings this visitor just tied and is waiting on
  const [appeal, setAppeal] = useState<Tie | null>(null); // kept whole, so the result still shows once the string is gone
  const [draft, setDraft] = useState<{ from: BoardCard; to: BoardCard } | null>(null); // a string dragged between two cards
  const appealId = appeal?.edgeId ?? null;
  const openAppeal = (edgeId: number) => setAppeal(ties.find((t) => t.edgeId === edgeId && t.status === "verified") ?? null);
  const [version, setVersion] = useState(0); // bumped when a string is added, so the panel refetches

  const visible = useMemo(() => (data?.cards ?? []).filter((c) => c.kind === "theory" || show[c.kind]), [data, show]);

  // Facts that could be tied to the selected card: not itself and not already connected.
  const candidates = useMemo(() => {
    if (!linking || !selectedId || !data) return null;
    const tied = new Set(data.edges.flatMap((e) => (e.from === selectedId ? [e.to] : e.to === selectedId ? [e.from] : [])));
    return new Set(visible.filter((c) => c.kind === "fact" && c.id !== selectedId && !tied.has(c.id)).map((c) => c.id));
  }, [linking, selectedId, data, visible]);

  // Every string described by the titles of the cards it joins; the fact is always the `from` end.
  const ties = useMemo(() => {
    const title = new Map((data?.cards ?? []).map((c) => [c.id, c.title]));
    return (data?.edges ?? []).map((e): Tie => ({ edgeId: e.id, fromId: e.from, toId: e.to, factTitle: title.get(e.from) ?? "A fact", cardTitle: title.get(e.to) ?? "a card", relation: e.relation, appealed: e.appealed, status: e.status }));
  }, [data]);

  // While the server is still verifying a string, keep asking how it went.
  const anyPending = !!data?.edges.some((e) => e.status === "pending");
  useEffect(() => {
    if (!anyPending) return;
    const timer = setInterval(reload, 1500);
    return () => clearInterval(timer);
  }, [anyPending, reload]);

  // Tell the visitor what became of the strings they tied: a rejected one has disappeared from the board.
  useEffect(() => {
    if (!data || !watching.length) return;
    const byId = new Map(data.edges.map((e) => [e.id, e]));
    const done = watching.filter((id) => byId.get(id)?.status !== "pending");
    if (!done.length) return;
    setWatching((w) => w.filter((id) => !done.includes(id)));
    for (const id of done) {
      if (byId.get(id)?.status === "in_review") setNotice("That tie passed the first check and is waiting for a reviewer.");
      else if (!byId.has(id)) {
        api.get<{ status: string; rationale: string }>(`/v1/edges/${id}`)
          .then((r) => { if (r.status === "rejected") setNotice(`That tie didn't pass verification: ${r.rationale}`); })
          .catch(() => {});
      }
    }
  }, [data, watching]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (linking) setLinking(null); else if (draft) setDraft(null); else if (appealId) setAppeal(null); else setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [linking, appealId, draft]);

  const toggleFollow = async (following: boolean) => {
    await (following ? api.del : api.put)(`/v1/topics/${slug}/follow`);
    reload();
  };
  const share = async () => {
    await navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const onCardClick = async (id: number) => {
    if (!linking) {
      setSelectedId(id);
      setShowSummary(false); // make room for the card panel
      return;
    }
    if (!candidates?.has(id)) return;
    try {
      const res = await api.post<{ id: number }>(`/v1/cards/${selectedId}/links`, { cardId: id, relation: linking });
      tieStarted(res.id);
      setLinking(null); setLinkError(null);
    } catch (err) { setLinkError((err as Error).message); }
  };
  // The string is on the board at once, dashed and pulsing, until verification settles.
  const tieStarted = (edgeId: number) => {
    setNotice(null); setWatching((w) => [...w, edgeId]); setVersion((v) => v + 1);
    reload();
  };
  const onVote = async (cardId: number, value: 1 | -1 | 0) => {
    try { await api.put(`/v1/cards/${cardId}/vote`, { value }); reload(); } catch { /* the counts simply stay as they were */ }
  };
  const onConnectCards = (fromId: number, toId: number) => {
    const from = data?.cards.find((c) => c.id === fromId), to = data?.cards.find((c) => c.id === toId);
    if (from && to) { setAppeal(null); setLinking(null); setDraft({ from, to }); }
  };
  const startLinking = (r: LinkRelation | null) => {
    setLinking(r); setLinkError(null); setNotice(null);
    if (r) setShow((s) => ({ ...s, fact: true })); // facts must be on screen to be picked
  };

  return (
    <div className="stage">
      <Async data={data} error={error}>
        {({ topic, followers, following, summary, cards, edges }) => {
          const count = (k: Kind) => cards.filter((c) => c.kind === k).length;
          return (
            <>
              {!cards.length && <p className="stage-empty muted">No claims yet. Be the first to add one.</p>}
              {!!cards.length && (
                <div className="stage-layer" hidden={view !== "graph"}>
                  <Graph cards={visible} allCards={cards} edges={edges} selectedId={selectedId} candidates={candidates} onCardClick={onCardClick} appealId={appealId} onStringClick={openAppeal} voting={{ canVote: !!user, canTie: !!user, onVote }} onConnectCards={onConnectCards} />
                </div>
              )}
              {view === "timeline" && <div className="timeline-wrap"><Timeline cards={visible} /></div>}

              <section className="glass hud-title">
                <Link to="/" className="back">← Back home</Link>
                <div className="hud-title-row">
                  <div className="topic-img" aria-hidden="true" />
                  <div>
                    <h1>{topic.title}</h1>
                    <p className="muted">{plural(followers, "follower", "followers")}</p>
                  </div>
                </div>
                {topic.description && <p className="hud-desc">{topic.description}</p>}
                <div className="actions">
                  <Link className="btn btn-red" to={`/topics/${slug}/add`}>Add a claim</Link>
                  {user && <button className="btn" onClick={() => toggleFollow(following)}>{following ? "Following ✓" : "Follow"}</button>}
                  <button className="btn" onClick={share}>{copied ? "Link copied" : "Share"}</button>
                </div>
                <div className="filters">
                  <label><input type="checkbox" checked={show.fact} onChange={(e) => setShow({ ...show, fact: e.target.checked })} /> Show facts</label>
                  <label><input type="checkbox" checked={show.event} onChange={(e) => setShow({ ...show, event: e.target.checked })} /> Show events</label>
                </div>
              </section>

              <SearchBox className="hud-search glass" />

              <div className="hud-right">
                {summary && (
                  <aside className="glass hud-summary">
                    <button className="hud-collapse" onClick={() => setShowSummary(!showSummary)} aria-expanded={showSummary}>
                      <h2>Where the evidence stands</h2><span aria-hidden="true">{showSummary ? "−" : "+"}</span>
                    </button>
                    {showSummary && (
                      <>
                        {summary.text.split("\n\n").map((p) => <p key={p}>{p}</p>)}
                        <small className="muted">Built only from facts whose sources check out.{summary.placeholder && " Placeholder text: an AI summary will replace it and update as claims are added."}</small>
                      </>
                    )}
                  </aside>
                )}
                {selectedId && (
                  <CardPanel id={selectedId} version={version} linking={linking} onLinking={startLinking} linkError={linkError} ties={ties.filter((t) => t.fromId === selectedId || t.toId === selectedId)} appealId={appealId} onAppeal={openAppeal}
                    onChanged={reload} onClose={() => { setSelectedId(null); setLinking(null); }} />
                )}
                {draft && <TiePanel key={`${draft.from.id}-${draft.to.id}`} from={draft.from} to={draft.to} onClose={() => setDraft(null)}
                  onDone={(edgeId) => { setDraft(null); tieStarted(edgeId); }} />}
                {notice && <aside className="glass hud-card hud-appeal" role="status"><button className="hud-close" onClick={() => setNotice(null)} aria-label="Dismiss">×</button><p className="hud-desc">{notice}</p></aside>}
                {appeal && user && <AppealPanel key={appeal.edgeId} tie={appeal} onDone={reload} onClose={() => setAppeal(null)} />}
                {appeal && !user && <aside className="glass hud-card"><p className="muted"><Link to="/signin">Sign in</Link> to appeal a connection.</p></aside>}
              </div>

              <div className="glass hud-bar">
                <div className="toggle" role="group" aria-label="View">
                  <button className={view === "graph" ? "on" : ""} onClick={() => setView("graph")}>Graph</button>
                  <button className={view === "timeline" ? "on" : ""} onClick={() => setView("timeline")}>Timeline</button>
                </div>
                <span className="tag tag-fact">Facts {count("fact")}</span>
                <span className="tag tag-theory">Theories {count("theory")}</span>
                <span className="tag tag-event">Events {count("event")}</span>
              </div>
            </>
          );
        }}
      </Async>
    </div>
  );
}
