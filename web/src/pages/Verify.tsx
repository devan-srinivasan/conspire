import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { Logo } from "../components/Logo";

/** Landing page for the emailed link: confirms the address and signs you in. */
export function VerifyPage() {
  const token = useSearchParams()[0].get("token") ?? "";
  const { verifyEmail } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(token ? null : "This link is missing its token.");
  const started = useRef(false); // StrictMode runs effects twice; the token is single-use

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(token).then(() => navigate("/", { replace: true }), (e: Error) => setError(e.message));
  }, [token, verifyEmail, navigate]);

  return (
    <div className="center-page">
      <div className="form">
        <div className="brand"><Logo />Redstring</div>
        {error ? (
          <>
            <p className="notice notice-error" role="alert">{error}</p>
            <Link to="/signin" className="btn btn-red">Back to sign in</Link>
          </>
        ) : <p className="muted">Confirming your email…</p>}
      </div>
    </div>
  );
}
