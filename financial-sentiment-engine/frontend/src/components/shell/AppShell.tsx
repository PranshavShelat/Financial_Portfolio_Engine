"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ToastProvider } from "@/components/ui";
import { AuthProvider } from "@/lib/auth";
import { CommandMenu } from "./CommandMenu";
import { MobileTabBar } from "./MobileTabBar";
import { TopBar } from "./TopBar";

/** Providers, skip link, top bar, page area, phone tab bar and the ⌘K menu. */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ToastProvider>
        <ShellFrame>{children}</ShellFrame>
      </ToastProvider>
    </AuthProvider>
  );
}

function ShellFrame({ children }: { children: React.ReactNode }) {
  const [cmdOpen, setCmdOpen] = useState(false);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) { setLastPath(pathname); setCmdOpen(false); }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCmdOpen((o) => !o); }
      else if (e.key === "/" && !e.metaKey && !e.ctrlKey) {
        const t = e.target as HTMLElement | null;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        e.preventDefault();
        setCmdOpen(true);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <a href="#main" className="sr-only z-[70] rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <TopBar onOpenCommand={() => setCmdOpen(true)} />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 pb-[calc(var(--tabbar-h)+2rem)] pt-6 focus:outline-none sm:px-6 md:pb-16 md:pt-8">
        {children}
      </main>
      <MobileTabBar onSearch={() => setCmdOpen(true)} />
      <CommandMenu open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </>
  );
}
