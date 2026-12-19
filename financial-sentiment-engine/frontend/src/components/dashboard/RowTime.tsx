import { formatDateTime, parseDate, relativeTime } from "@/lib/format";
import type { PulseRow } from "./model";

/** "Published 2 h ago" when the publisher's time is known, otherwise "Graded 3 min ago" (when the worker saved it). */
export function RowTime({ row, now, graded = false }: { row: PulseRow; now: number; graded?: boolean }) {
  const usePublished = !graded && row.publishedAt && parseDate(row.publishedAt);
  const value = usePublished ? row.publishedAt! : row.gradedAt;
  const verb = usePublished ? "Published" : row.status === "no-news" ? "Checked" : row.status === "offline" ? "Saved" : "Graded";
  return (
    <time dateTime={parseDate(value)?.toISOString()} title={`${verb} ${formatDateTime(value)}`}>
      {verb} {relativeTime(value, now)}
    </time>
  );
}
