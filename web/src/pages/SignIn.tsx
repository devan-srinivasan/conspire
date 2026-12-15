import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { FormError } from "../components/Async";
import { Logo } from "../components/Logo";

export function SignInPage() {
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false); // account exists but email isn't confirmed yet
  const [resent, setResent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signin") {
        await signIn(username, password);
        navigate(from, { replace: true });
      } else {
        await signUp(username, password, email);
        setPending(true);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setPending(true);
      else setError((err as Error).message);
    }
    setBusy(false);
  };

  const resend = async () => {
    await api.post("/auth/resend", { username }).catch(() => {});
    setResent(true);
  };

  if (pending) {
    return (
      <div className="signin">
        <section className="signin-hero"><div className="brand"><Logo />Redstring</div></section>
        <section className="signin-form">
          <div className="form">
            <h1>Check your email</h1>
            <p>We sent a confirmation link{email ? <> to <strong>{email}</strong></> : ""}. Open it to finish signing in. It expires in 24 hours.</p>
            {resent && <p className="notice">If that account is waiting on confirmation, a new link is on its way.</p>}
            <button type="button" className="btn" onClick={resend} disabled={resent}>Resend the link</button>
            <button type="button" className="link" onClick={() => { setPending(false); setResent(false); setMode("signin"); }}>Back to sign in</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="signin">
      <section className="signin-hero">
        <div className="brand"><Logo />Redstring</div>
        <div>
          <h1>Every claim cited. Every citation checked.</h1>
          <p>Explore any debate as a board of facts, theories and events, each tied to the sources behind it.</p>
        </div>
      </section>
      <section className="signin-form">
        <form className="form" onSubmit={submit}>
          <h1>{mode === "signin" ? "Sign in to Redstring" : "Create your account"}</h1>
          <p className="muted">{mode === "signin" ? "New here? Create an account in seconds." : "Pick a username and password. Your username is public; your email never is."}</p>
          <label>Username<input required autoComplete="username" maxLength={20} value={username} onChange={(e) => setUsername(e.target.value)} /></label>
          <label>Password<input required type="password" minLength={mode === "signup" ? 8 : 1} maxLength={128} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {mode === "signup" && (
            <label>Email
              <input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              <small className="muted">We'll send a confirmation link. One account per email, used only for verification and recovery.</small>
            </label>
          )}
          <FormError message={error} />
          <button className="btn btn-red btn-wide" disabled={busy}>{mode === "signin" ? "Sign in" : "Create account"}</button>
          <button type="button" className="link" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); }}>
            {mode === "signin" ? "Need an account? Sign up" : "Have an account? Sign in"}
          </button>
          <Link to="/" className="link">Browse without an account</Link>
        </form>
      </section>
    </div>
  );
}
