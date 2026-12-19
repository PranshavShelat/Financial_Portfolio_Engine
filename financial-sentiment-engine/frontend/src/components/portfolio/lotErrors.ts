import { ApiError } from "@/lib/api";

/** Message for a failed sell or delete. `gone` means the lot no longer exists (refresh the list). */
export function lotError(err: unknown, verb: string): { message: string; gone: boolean } | null {
  if (err instanceof ApiError && err.kind === "auth") return null; // signed out: the page sends you to sign in
  if (err instanceof ApiError && err.status === 404) return { message: "This lot no longer exists. It may have been changed in another tab, so the list has been refreshed.", gone: true };
  if (err instanceof ApiError && err.kind === "network") return { message: err.message, gone: false };
  return { message: `Couldn't ${verb}. ${err instanceof Error ? err.message : ""}`.trim(), gone: false };
}
