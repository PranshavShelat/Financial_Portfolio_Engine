import Link from "next/link";

/** Plain wordmark: a small accent mark and the name. */
export function Wordmark() {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2 rounded-sm font-semibold tracking-tight text-text" aria-label="Financial Sentiment Engine, dashboard">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden>
        <rect x="1" y="1" width="18" height="18" rx="4" className="fill-accent" />
        <path d="M5 13.5 8.5 9.5l2.5 2.5L15 7" fill="none" className="stroke-accent-fg" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[15px]"><span className="hidden lg:inline">Financial Sentiment Engine</span><span className="lg:hidden">Sentiment Engine</span></span>
    </Link>
  );
}
