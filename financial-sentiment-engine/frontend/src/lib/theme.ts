"use client";
// Dark/light theme. The inline script in layout.tsx (THEME_SCRIPT) sets <html data-theme> before the first paint.
import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";
export const THEME_KEY = "fse_theme";

/** Runs before paint: the saved choice, else the system setting. Kept tiny and dependency-free. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="dark"}})()`;

function current(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}
function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch { /* storage blocked */ }
}

export function toggleTheme() {
  setTheme(current() === "dark" ? "light" : "dark");
}

/** Current theme; "dark" during server render. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, current, () => "dark");
}
