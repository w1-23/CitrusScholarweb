import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api, setToken, token } from "./api";
import type { Quota, User } from "./types";

interface AuthValue {
  user: User | null;
  quota: Quota | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signIn: (value: string, user: User, quota?: Quota | null) => void;
  signOut: () => void;
  setQuota: (quota: Quota) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [quota, setQuotaState] = useState<Quota | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!token()) {
      setUser(null);
      setQuotaState(null);
      setLoading(false);
      return;
    }
    try {
      const out = await api.me();
      setUser(out.user);
      setQuotaState(out.quota);
    } catch {
      setToken("");
      setUser(null);
      setQuotaState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback((value: string, nextUser: User, nextQuota?: Quota | null) => {
    setToken(value);
    setUser(nextUser);
    if (nextQuota) setQuotaState(nextQuota);
  }, []);

  const signOut = useCallback(() => {
    setToken("");
    setUser(null);
    setQuotaState(null);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user, quota, loading, refresh, signIn, signOut, setQuota: setQuotaState }),
    [user, quota, loading, refresh, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth 必须在 AuthProvider 内使用");
  return value;
}
