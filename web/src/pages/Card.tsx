import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth";
import { AddEvidence } from "../components/AddEvidence";
import { Async } from "../components/Async";
import { KindTag, VerdictBadge, VerdictText } from "../components/Tags";
import { useApi } from "../hooks";
import { VERDICT_NOTE, formatEventDate, plural } from "../labels";
import type { CardDetail } from "../types";

const RELATION_LABEL = { supports: "Supports the claim", contradicts: "Contradicts the claim", context: "Context" } as const;

export function CardPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, reload } = useApi<CardDetail>(`/v1/cards/${id}`);

  return (
    <Async data={data} error={error}>
      {({ card, claim, sources, linked, topic }) => {
        const evidenceFor = (rel: string) => linked.filter((l) => l.relation === rel);
        return (
          <>
            <p className="crumbs">
              <Link to="/">Topics</Link> / {topic && <><Link to={`/topics/${topic.slug}`}>{topic.title}</Link> / </>}{card.kind[0].toUpperCase() + card.kind.slice(1)}
            </p>
            <div className="card-layout">
              <article>
                <div className="tags"><KindTag kind={card.kind} extra={card.eventAt ? formatEventDate(card.eventAt) : undefined} /><VerdictBadge verdict={card.verdict} /></div>
                <h1>{card.title}</h1>
                <p className="muted">
                  {card.author ? `Added by @${card.author}` : "Seed content"}
                  {claim.lastVerifiedAt && ` · Last checked ${new Date(claim.lastVerifiedAt + "Z").toLocaleDateString()}`}
                </p>
                {card.summary && <><h2>The claim</h2><p className="lede-dark">{card.summary}</p></>}

                {(["contradicts", "supports"] as const).map((rel) => evidenceFor(rel).length > 0 && (
                  <section key={rel}>
                    <h2>{rel === "contradicts" ? "Evidence against" : "Evidence for"}</h2>
                    <div className="list">
                      {evidenceFor(rel).map((l) => (
                        <Link key={l.id} to={`/cards/${l.id}`} className="row">
                          <KindTag kind={l.kind} /><span className="row-title">{l.title}</span><VerdictText verdict={l.verdict} sources={l.sourceCount} />
                        </Link>
                      ))}
                    </div>
                  </section>
                ))}

                {!!card.arguments?.length && (
                  <section>
                    <h2>Arguments made for it</h2>
                    <div className="list">
                      {card.arguments.map((a) => (
                        <div key={a.quote} className="row"><span className="row-title">“{a.quote}”</span><span className="verdict verdict-contradicted">Explained: {a.rebuttal}</span></div>
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <div className="section-head"><h2>Sources</h2><span className="muted">Each source is checked to confirm it says what the claim says</span></div>
                  <div className="list">
                    {sources.length === 0 && <p className="row muted">No sources cited yet.</p>}
                    {sources.map((s) => (
                      <div key={s.url} className={`source ${s.result === "fail" ? "source-weak" : ""}`}>
                        <div>
                          <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.title || s.url}</a>
                          <div className="muted">{s.domain}{s.quote && ` · “${s.quote}”`}</div>
                          {s.documentId && <div className="muted">📄 <a href={`/api/v1/documents/${s.documentId}`} download>Uploaded PDF{s.documentName ? `: ${s.documentName}` : ""}</a>, downloaded from the link above</div>}
                          {s.result === "fail" && <div className="weak-note">Flagged by check: {s.rationale}</div>}
                        </div>
                        <span className={`badge ${s.result === "fail" ? "badge-weak" : s.relation === "contradicts" ? "badge-contradicted" : "badge-supported"}`}>
                          {s.result === "fail" ? "Weak source" : RELATION_LABEL[s.relation]}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
                {user ? <AddEvidence cardId={card.id} onAdded={reload} /> : <p className="muted"><Link to="/signin">Sign in</Link> to add evidence.</p>}
              </article>

              <aside className="side">
                <div className="panel verdict-panel">
                  <h3>Verdict</h3>
                  <VerdictBadge verdict={card.verdict} />
                  <p>{plural(sources.length, "cited source", "cited sources")}.</p>
                  <p className="muted">{VERDICT_NOTE}</p>
                </div>
                {linked.length > 0 && (
                  <div className="panel">
                    <h3>Tied to this card</h3>
                    <ul className="dots">{linked.map((l) => <li key={l.id}><Link to={`/cards/${l.id}`}>{l.title}</Link></li>)}</ul>
                    {topic && <Link to={`/topics/${topic.slug}`}>Open on the board</Link>}
                  </div>
                )}
              </aside>
            </div>
          </>
        );
      }}
    </Async>
  );
}
