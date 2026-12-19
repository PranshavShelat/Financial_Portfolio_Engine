"use client";
// Add this stock to the portfolio: POST /api/portfolio { ticker, shares, purchase_date, purchase_price }.
// The API checks the price against that day's low–high and answers 400 with the allowed range when it's outside.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button, ButtonLink, Dialog, TextField, useToast } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatNumber } from "@/lib/format";
import { stockHref } from "@/components/shell";

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function AddPositionButton({ symbol, currency, price, session }: { symbol: string; currency: string; price: number | null; session: string | null }) {
  const { status } = useAuth();
  const [open, setOpen] = useState(false);
  if (status !== "signed-in") {
    return (
      <ButtonLink href={`/login?next=${encodeURIComponent(stockHref(symbol))}`} aria-disabled={status === "loading" || undefined}>
        <Plus className="size-4" aria-hidden />Add to portfolio
      </ButtonLink>
    );
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden />Add to portfolio</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Add ${symbol} to your portfolio`} description="Enter what you bought. The price must be within that day's trading range." sheetOnMobile>
        {open && <AddForm symbol={symbol} currency={currency} price={price} session={session} onDone={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

function AddForm({ symbol, currency, price, session, onDone }: { symbol: string; currency: string; price: number | null; session: string | null; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const today = localToday();
  const [shares, setShares] = useState("");
  const [date, setDate] = useState(session && session <= today ? session : today);
  const [cost, setCost] = useState(price != null ? price.toFixed(2) : "");
  const [errors, setErrors] = useState<{ shares?: string; date?: string; cost?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const sharesRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const costRef = useRef<HTMLInputElement>(null);
  // The submit button is disabled while saving, so focus would drop to the page: put it on the field to fix.
  const focusFirst = (e: typeof errors) => {
    const el = e.shares ? sharesRef : e.date ? dateRef : e.cost ? costRef : null;
    if (el) requestAnimationFrame(() => el.current?.focus());
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(shares), p = Number(cost);
    const next: typeof errors = {};
    if (!shares.trim() || !Number.isFinite(n) || n <= 0) next.shares = "Enter how many shares, more than 0.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = "Choose the purchase date.";
    else if (date > today) next.date = "The purchase date can't be in the future.";
    if (!cost.trim() || !Number.isFinite(p) || p <= 0) next.cost = "Enter the price you paid per share.";
    setErrors(next);
    if (Object.keys(next).length) { focusFirst(next); return; }
    setBusy(true);
    try {
      await api.addPosition({ ticker: symbol, shares: n, purchase_date: date, purchase_price: p });
      onDone();
      toast({ tone: "success", title: `Added ${formatNumber(n)} ${symbol} to your portfolio`, action: { label: "View", onClick: () => router.push("/portfolio") } });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Couldn't add the position.";
      // 400s from the API are about the date or price ("No trading data found for this date.", "Price must be between …").
      const e2 = err instanceof ApiError && err.status === 400 ? (/date/i.test(msg) && !/price/i.test(msg) ? { date: msg } : { cost: msg }) : { form: msg };
      setErrors(e2);
      focusFirst(e2);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField ref={sharesRef} label="Shares" inputMode="decimal" autoComplete="off" value={shares} onChange={(e) => { setShares(e.target.value); setErrors((x) => ({ ...x, shares: undefined })); }} error={errors.shares} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField ref={dateRef} label="Purchase date" type="date" max={today} value={date} onChange={(e) => { setDate(e.target.value); setErrors((x) => ({ ...x, date: undefined })); }} error={errors.date} />
        <TextField ref={costRef} label={`Price per share (${currency})`} inputMode="decimal" autoComplete="off" value={cost} onChange={(e) => { setCost(e.target.value); setErrors((x) => ({ ...x, cost: undefined })); }} error={errors.cost} />
      </div>
      {errors.form && <p role="alert" className="text-sm font-medium text-loss">{errors.form}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="secondary" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={busy}>Add position</Button>
      </div>
    </form>
  );
}
