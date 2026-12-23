"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Star, User, Wallet } from "lucide-react";
import { ButtonLink, Menu, Skeleton, useToast } from "@/components/ui";
import { useAuth } from "@/lib/auth";

/** Username menu when signed in; a Sign in button otherwise. */
export function AccountMenu() {
  const { status, username, signOut } = useAuth();
  const router = useRouter();
  const toast = useToast();
  // Signing out (here or from ⌘K) removes the focused control: put focus on "Sign in" instead of <body>.
  const signInRef = useRef<HTMLAnchorElement>(null);
  const prev = useRef(status);
  useEffect(() => {
    const was = prev.current;
    prev.current = status;
    if (was !== "signed-in" || status !== "signed-out") return;
    const id = requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!a || a === document.body || !a.isConnected) signInRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [status]);
  if (status === "loading") return <Skeleton className="h-8 w-20" />;
  if (status === "signed-out") return <ButtonLink ref={signInRef} href="/login" size="sm" variant="secondary">Sign in</ButtonLink>;
  const initial = (username ?? "?").slice(0, 1).toUpperCase();
  return (
    <Menu
      items={[
        { kind: "label", label: `Signed in as ${username}` },
        { kind: "link", label: "Watchlist", href: "/watchlist", icon: <Star aria-hidden /> },
        { kind: "link", label: "Portfolio", href: "/portfolio", icon: <Wallet aria-hidden /> },
        { label: "Sign out", icon: <LogOut aria-hidden />, onSelect: () => { signOut(); toast({ title: "Signed out", tone: "info" }); router.push("/"); } },
      ]}
      trigger={(p) => (
        <button {...p} type="button" className="flex h-9 items-center gap-2 rounded-md pl-1 pr-2 text-sm text-muted hover:bg-surface-2 hover:text-text" aria-label={`Account: ${username}`}>
          <span className="flex size-7 items-center justify-center rounded-full border border-border bg-surface-2 text-xs font-semibold text-text" aria-hidden>{initial || <User className="size-4" />}</span>
          <span className="hidden max-w-28 truncate md:inline">{username}</span>
        </button>
      )}
    />
  );
}
