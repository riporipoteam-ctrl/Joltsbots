import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, getToken, setToken, type Me, type PublicConfig } from "./lib/api";

export interface ToastMsg {
  id: number;
  text: string;
  tone: "good" | "bad" | "info";
}

interface AppContextValue {
  user: Me | null;
  setUser: (u: Me | null) => void;
  config: PublicConfig | null;
  reloadConfig: () => Promise<void>;
  authLoading: boolean;
  refreshMe: () => Promise<Me | null>;
  toast: (text: string, tone?: ToastMsg["tone"]) => void;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<Me | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const toastId = useRef(0);

  const setUser = useCallback((u: Me | null) => setUserState(u), []);

  const toast = useCallback((text: string, tone: ToastMsg["tone"] = "info") => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  const reloadConfig = useCallback(async () => {
    try {
      const c = await api.config();
      setConfig(c);
    } catch {
      /* keep previous config; the app shows an error where it matters */
    }
  }, []);

  const refreshMe = useCallback(async (): Promise<Me | null> => {
    if (!getToken()) {
      // A cookie session may still exist from an earlier visit.
      try {
        const me = await api.me();
        setUserState(me.user);
        return me.user;
      } catch {
        setUserState(null);
        return null;
      }
    }
    try {
      const me = await api.me();
      setUserState(me.user);
      return me.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setToken("");
        setUserState(null);
      }
      return null;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* clear locally regardless */
    }
    setToken("");
    setUserState(null);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      await Promise.all([reloadConfig(), refreshMe()]);
      if (mounted) setAuthLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [reloadConfig, refreshMe]);

  useEffect(() => {
    const root = document.documentElement;
    const theme = user?.settings.theme === "light" ? "light" : "dark";
    root.dataset.theme = theme;
    const reduceMotion =
      user?.settings.motion === "reduce" ||
      (user?.settings.motion !== "system" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (reduceMotion) root.dataset.motion = "reduce";
    else delete root.dataset.motion;
    const reduceTransparency =
      user?.settings.transparency === "reduce" ||
      (user?.settings.transparency !== "system" && window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches);
    if (reduceTransparency) root.dataset.transparency = "reduce";
    else delete root.dataset.transparency;
  }, [user?.settings.theme, user?.settings.motion, user?.settings.transparency]);

  const value = useMemo<AppContextValue>(
    () => ({ user, setUser, config, reloadConfig, authLoading, refreshMe, toast, logout }),
    [user, setUser, config, reloadConfig, authLoading, refreshMe, toast, logout],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone === "bad" ? "bad" : t.tone === "good" ? "good" : ""}`}>
            {t.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
