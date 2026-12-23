"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Info } from "lucide-react";
import { Button, TextField } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { safeNext, useAuth, useSessionExpired } from "@/lib/auth";

type Mode = "login" | "signup";
type Errors = { username?: string; password?: string; confirm?: string; form?: string };

/** Sign-in and sign-up form. Same API calls as before: form-urlencoded /api/login, JSON /api/register then sign in. */
export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { status, signIn, signUp } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const expired = useSessionExpired() && mode === "login";
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  // Already signed in (e.g. opened /login in a second tab): go on.
  useEffect(() => { if (status === "signed-in" && !busy) router.replace(next); }, [status, busy, next, router]);

  const validate = (): Errors => {
    const e: Errors = {};
    const u = username.trim();
    if (!u) e.username = "Enter a username.";
    else if (mode === "signup" && /\s/.test(u)) e.username = "Usernames can't contain spaces.";
    if (!password) e.password = "Enter a password.";
    else if (mode === "signup" && password.length < 8) e.password = "Use at least 8 characters.";
    if (mode === "signup" && !e.password && confirm !== password) e.confirm = "The passwords don't match.";
    return e;
  };

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (e.username) return userRef.current?.focus();
    if (e.password) return passRef.current?.focus();
    if (e.confirm) return confirmRef.current?.focus();
    setBusy(true);
    try {
      if (mode === "login") await signIn(username.trim(), password);
      else await signUp(username.trim(), password);
      router.replace(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong.";
      if (err instanceof ApiError && err.kind === "http" && /already registered/i.test(msg)) {
        setErrors({ username: "That username is taken. Pick another one or sign in." });
        userRef.current?.focus();
      } else if (err instanceof ApiError && err.kind === "http" && err.status === 400 && /^(Username|Password)/.test(msg)) {
        const onUser = msg.startsWith("Username");
        setErrors(onUser ? { username: msg } : { password: msg });
        (onUser ? userRef : passRef).current?.focus();
      } else if (err instanceof ApiError && err.kind === "http" && err.status === 401) {
        setErrors({ form: "Incorrect username or password." });
        passRef.current?.focus();
        passRef.current?.select();
      } else {
        setErrors({ form: err instanceof ApiError && err.kind === "network" ? "Can't reach the server. Check that the API is running and try again." : msg });
      }
      setBusy(false);
    }
  };

  const isLogin = mode === "login";
  const otherHref = `${isLogin ? "/signup" : "/login"}${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--topbar-h)-8rem)] max-w-sm flex-col justify-center py-6">
      <h1 className="text-2xl font-semibold tracking-tight">{isLogin ? "Sign in" : "Create an account"}</h1>
      <p className="mt-1.5 text-sm text-muted">
        {isLogin ? "Your watchlist and portfolio, with what the news is saying about them." : "Save a watchlist, track your holdings and see how the news grades them."}
      </p>

      {expired && !errors.form && (
        <p className="mt-5 flex items-start gap-2 rounded-md border border-border bg-accent-soft px-3 py-2.5 text-sm text-text" role="status">
          <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />Your session expired. Sign in again to continue.
        </p>
      )}
      {errors.form && (
        <p className="mt-5 flex items-start gap-2 rounded-md border border-loss/40 bg-loss-soft px-3 py-2.5 text-sm text-text" role="alert">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />{errors.form}
        </p>
      )}

      <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-4 rounded-lg border border-border bg-surface p-5">
        <TextField ref={userRef} label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
          value={username} onChange={(e) => { setUsername(e.target.value); if (errors.username) setErrors((x) => ({ ...x, username: undefined })); }}
          error={errors.username} required />
        <TextField ref={passRef} label="Password" name="password" type="password" autoComplete={isLogin ? "current-password" : "new-password"}
          value={password} onChange={(e) => { setPassword(e.target.value); if (errors.password || errors.form) setErrors((x) => ({ ...x, password: undefined, form: undefined })); }}
          error={errors.password} hint={isLogin ? undefined : "At least 8 characters."} required />
        {!isLogin && (
          <TextField ref={confirmRef} label="Confirm password" name="confirm" type="password" autoComplete="new-password"
            value={confirm} onChange={(e) => { setConfirm(e.target.value); if (errors.confirm) setErrors((x) => ({ ...x, confirm: undefined })); }}
            error={errors.confirm} required />
        )}
        <Button type="submit" size="lg" loading={busy} className="mt-1 w-full">{isLogin ? "Sign in" : "Create account"}</Button>
      </form>

      <p className="mt-5 text-center text-sm text-muted">
        {isLogin ? "New here? " : "Already have an account? "}
        <Link href={otherHref} className="font-medium text-accent underline-offset-4 hover:underline">{isLogin ? "Create an account" : "Sign in"}</Link>
      </p>
    </div>
  );
}
