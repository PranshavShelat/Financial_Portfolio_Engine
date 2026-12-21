"use client";
// Sign-in state. The token and username stay in localStorage under the original keys (fse_token, fse_username).
import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { TOKEN_KEY, USER_KEY, api, setUnauthorizedHandler } from "./api";

export type AuthStatus = "loading" | "signed-in" | "signed-out";
const EXPIRED_KEY = "fse_session_expired";
const EVENT = "fse-auth";
// The page this tab chose Sign out on, so that page sends you home instead of to /login?next=….
let signedOutOn: string | null = null;

interface AuthValue {
  status: AuthStatus;
  token: string | null;
  username: string | null;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

function read(): string {
  try { return JSON.stringify([localStorage.getItem(TOKEN_KEY), localStorage.getItem(USER_KEY)]); } catch { return "[null,null]"; }
}
function subscribe(cb: () => void) {
  addEventListener("storage", cb);
  addEventListener(EVENT, cb);
  return () => { removeEventListener("storage", cb); removeEventListener(EVENT, cb); };
}
function write(token: string | null, username: string | null) {
  try {
    if (token && username) { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(USER_KEY, username); }
    else { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }
  } catch { /* storage blocked */ }
  dispatchEvent(new Event(EVENT));
}

function readExpired() {
  try { return sessionStorage.getItem(EXPIRED_KEY) === "1"; } catch { return false; }
}
function clearExpired() {
  try { sessionStorage.removeItem(EXPIRED_KEY); } catch { /* ignore */ }
}

/** True after a 401 signed the user out, until they sign in again: the sign-in page shows "Your session expired". */
export function useSessionExpired() {
  return useSyncExternalStore(subscribe, readExpired, () => false);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Server render and hydration see "loading"; the stored session is read right after.
  const raw = useSyncExternalStore(subscribe, read, () => "loading");
  const [token, username] = raw === "loading" ? [null, null] : (JSON.parse(raw) as [string | null, string | null]);
  const status: AuthStatus = raw === "loading" ? "loading" : token ? "signed-in" : "signed-out";

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (localStorage.getItem(TOKEN_KEY)) { try { sessionStorage.setItem(EXPIRED_KEY, "1"); } catch { /* ignore */ } }
      write(null, null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const signIn = useCallback(async (u: string, p: string) => {
    const res = await api.login(u, p);
    clearExpired();
    signedOutOn = null;
    write(res.access_token, res.username);
  }, []);
  const signUp = useCallback(async (u: string, p: string) => {
    await api.register(u, p);
    const res = await api.login(u, p);
    clearExpired();
    signedOutOn = null;
    write(res.access_token, res.username);
  }, []);
  const signOut = useCallback(() => { signedOutOn = location.pathname; write(null, null); }, []);

  const value = useMemo(() => ({ status, token, username, signIn, signUp, signOut }), [status, token, username, signIn, signUp, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}

/**
 * For pages that need an account: sends signed-out visitors to /login and back here afterwards. After choosing
 * Sign out on this page it goes to the home page instead (an expired session or another tab still goes to /login).
 */
export function useRequireAuth() {
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (auth.status !== "signed-out") return;
    const onPurpose = signedOutOn === location.pathname;
    signedOutOn = null;
    if (onPurpose) router.replace("/");
    else router.replace(`/login?next=${encodeURIComponent(pathname || "/")}`);
  }, [auth.status, pathname, router]);
  return auth;
}

/** Only allow same-site paths as a redirect target. */
export function safeNext(next: string | null | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}
