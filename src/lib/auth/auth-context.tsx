"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import * as authClient from "./auth-client";
import type { AuthUser } from "./auth-client";
import { isCognitoConfigured } from "./cognito-config";
import {
  forceRefresh,
  refreshIfNeeded,
  REFRESH_CHECK_INTERVAL_MS,
  SESSION_COOKIE_NAME,
} from "./session";

interface AuthContextValue {
  user: AuthUser | null;
  /** True until the initial session check finishes. */
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  signup: (email: string, password: string) => Promise<void>;
  confirmSignup: (email: string, code: string) => Promise<void>;
  resendCode: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Sets/clears the marker cookie `proxy.ts` reads. Written from the client
 * because that's where the Cognito session lives.
 *
 * Not httpOnly — it can't be, since client code has to maintain it — which is
 * exactly why it holds no token and no PII. See the note in session.ts.
 * `SameSite=Lax` keeps it off cross-site requests; `Secure` is set outside
 * local dev, where there's no https to attach it to.
 */
function setSessionCookie(present: boolean) {
  if (typeof document === "undefined") return;

  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = present
    ? `${SESSION_COOKIE_NAME}=1; path=/; SameSite=Lax; max-age=${60 * 60 * 24 * 30}${secure}`
    : `${SESSION_COOKIE_NAME}=; path=/; SameSite=Lax; max-age=0${secure}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  // Only "loading" if there's actually a session to go and check. With Cognito
  // unconfigured there is nothing to wait for, so start settled rather than
  // flipping the flag from inside an effect (which costs a render and trips
  // react-hooks/set-state-in-effect). Env vars are inlined at build time, so
  // this evaluates identically on server and client — no hydration mismatch.
  const [isLoading, setIsLoading] = useState(() => isCognitoConfigured());

  // Initial session check. Cognito keeps tokens in localStorage, so a
  // returning visitor is already logged in — we just have to notice, and
  // refresh if the stored tokens went stale while the tab was closed.
  useEffect(() => {
    if (!isCognitoConfigured()) return;

    let cancelled = false;

    void (async () => {
      await refreshIfNeeded();
      const current = await authClient.getCurrentUser();
      if (cancelled) return;
      setUser(current);
      setSessionCookie(current !== null);
      setIsLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the session alive while the tab is open.
  //
  // Two triggers, because they catch different failures: the interval handles
  // a tab left open past the one-hour expiry, and the focus/visibility
  // listener handles a laptop that was asleep — where timers don't fire on
  // schedule and the token is certainly stale on return.
  useEffect(() => {
    if (!isCognitoConfigured()) return;

    const interval = setInterval(() => {
      void (async () => {
        const stillValid = await refreshIfNeeded();
        if (!stillValid) {
          setUser(null);
          setSessionCookie(false);
        }
      })();
    }, REFRESH_CHECK_INTERVAL_MS);

    const onFocus = () => {
      if (document.visibilityState === "hidden") return;
      void (async () => {
        const stillValid = await forceRefresh();
        if (!stillValid) {
          setUser(null);
          setSessionCookie(false);
        }
      })();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const loggedIn = await authClient.signIn(email, password);
      setUser(loggedIn);
      setSessionCookie(true);
      return loggedIn;
    },
    [],
  );

  const signup = useCallback(async (email: string, password: string) => {
    await authClient.signUp(email, password);
  }, []);

  const confirmSignup = useCallback(async (email: string, code: string) => {
    await authClient.confirmSignUp(email, code);
  }, []);

  const resendCode = useCallback(async (email: string) => {
    await authClient.resendConfirmationCode(email);
  }, []);

  const logout = useCallback(async () => {
    await authClient.signOut();
    setUser(null);
    setSessionCookie(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: user !== null,
      login,
      signup,
      confirmSignup,
      resendCode,
      logout,
    }),
    [user, isLoading, login, signup, confirmSignup, resendCode, logout],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const context = use(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
