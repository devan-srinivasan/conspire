import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { Async } from "../components/Async";
import { useApi } from "../hooks";
import { KIND_LABEL } from "../labels";
import type { Profile } from "../types";

const STATUS = { accepted: "Accepted", in_review: "In community review", rejected: "Source didn't match" } as const;

function EmailPanel({ email }: { email: string | null }) {
  return (
    <section className="panel">
      <h3>Email</h3>
      <p className="muted">Verified, used only for account recovery. {email}</p>
    </section>
  );
}

export function ProfilePage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { data, error } = useApi<Profile>("/v1/me");

  return (
    <Async data={data} error={error}>
      {({ user, submissions, follows }) => (
        <>
          <div className="panel profile-head">
            <div className="avatar avatar-lg">{user.username.slice(0, 2).toUpperCase()}</div>
            <div>
              <h1>@{user.username}</h1>
              <p className="muted">Joined {new Date(user.createdAt + "Z").toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>
            </div>
            <button className="btn" onClick={async () => { await signOut(); navigate("/"); }}>Sign out</button>
          </div>
          <div className="card-layout">
            <div>
              <h2>Your contributions</h2>
              {submissions.length === 0 && <p className="muted">Nothing yet. Add a claim to a topic to get started.</p>}
              <div className="list">
                {submissions.map((s) => (
                  <div key={s.id} className="row row-block">
                    <div>
                      {s.cardId ? <Link to={`/cards/${s.cardId}`} className="row-title">{s.title}</Link> : <span className="row-title">{s.title}</span>}
                      <div className="muted">{s.topic ?? "Removed topic"} · {KIND_LABEL[s.kind]} · {new Date(s.createdAt + "Z").toLocaleDateString()}</div>
                      {s.reason && <div className="weak-note">Not accepted: {s.reason}</div>}
                    </div>
                    <span className={`badge badge-${s.status}`}>{STATUS[s.status]}</span>
                  </div>
                ))}
              </div>
              <h2>Following</h2>
              <div className="pills">
                {follows.length === 0 && <p className="muted">You aren't following any topics.</p>}
                {follows.map((f) => <Link key={f.slug} to={`/topics/${f.slug}`} className="pill">{f.title}</Link>)}
              </div>
            </div>
            <aside className="side"><EmailPanel email={user.email} /></aside>
          </div>
        </>
      )}
    </Async>
  );
}
