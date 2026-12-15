import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api } from "./api";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string, email: string) => Promise<void>;
  verifyEmail: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>(null!);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<{ user: User | null }>("/auth/session").then((r) => setUser(r.user)).finally(() => setLoading(false));
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    setUser((await api.post<{ user: User }>("/auth/login", { username, password })).user);
  }, []);
  // Signing up does not sign you in: the emailed link does (see verifyEmail).
  const signUp = useCallback(async (username: string, password: string, email: string) => {
    await api.post("/auth/signup", { username, password, email });
  }, []);
  const verifyEmail = useCallback(async (token: string) => {
    setUser((await api.post<{ user: User }>("/auth/verify", { token })).user);
  }, []);
  const signOut = useCallback(async () => {
    await api.post("/auth/logout");
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, signIn, signUp, verifyEmail, signOut }}>{children}</AuthContext.Provider>;
}

/** Wrap pages that need an account; anonymous visitors are sent to sign in and back. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return null;
  return user ? <>{children}</> : <Navigate to="/signin" state={{ from: location.pathname }} replace />;
}
