import { Link, Outlet } from "react-router-dom";
import { useAuth } from "../auth";
import { Logo } from "./Logo";
import { SearchBox } from "./SearchBox";

export function Layout() {
  const { user } = useAuth();
  return (
    <>
      <header className="nav">
        <div className="container nav-inner">
          <Link to="/" className="brand"><Logo />Redstring</Link>
          <SearchBox />
          <Link to="/" className="nav-link">Topics</Link>
          <Link to="/topics/new" className="btn btn-red">New topic</Link>
          {user ? (
            <Link to="/me" className="avatar" aria-label="Your profile">{user.username.slice(0, 2).toUpperCase()}</Link>
          ) : (
            <Link to="/signin" className="btn">Sign in</Link>
          )}
        </div>
      </header>
      <main className="container page"><Outlet /></main>
    </>
  );
}
