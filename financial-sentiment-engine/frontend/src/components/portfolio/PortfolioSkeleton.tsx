import { LoadingText, Skeleton } from "@/components/ui";

/** Same shape as the loaded page: bento tiles, then table rows. */
export function PortfolioSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <LoadingText>Loading your portfolio…</LoadingText>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12" aria-hidden>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 sm:col-span-2 lg:col-span-7">
          <Skeleton className="h-4 w-24" /><Skeleton className="h-11 w-56" /><Skeleton className="h-4 w-40" />
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 sm:col-span-2 lg:col-span-5">
          <Skeleton className="h-4 w-28" /><Skeleton className="h-8 w-48" />
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 lg:col-span-4"><Skeleton className="h-4 w-24" /><Skeleton className="h-6 w-36" /></div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 lg:col-span-3"><Skeleton className="h-4 w-24" /><Skeleton className="h-6 w-28" /></div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 sm:col-span-2 lg:col-span-5"><Skeleton className="h-4 w-24" /><Skeleton className="h-2 w-full" /><Skeleton className="h-4 w-3/4" /></div>
      </div>
      <div className="rounded-lg border border-border bg-surface" aria-hidden>
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-24" /></div>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-4 last:border-b-0">
            <div className="flex flex-1 flex-col gap-1.5"><Skeleton className="h-4 w-16" /><Skeleton className="h-3 w-32" /></div>
            <Skeleton className="hidden h-4 w-12 sm:block" /><Skeleton className="hidden h-4 w-20 sm:block" /><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
