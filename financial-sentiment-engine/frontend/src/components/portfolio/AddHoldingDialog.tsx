"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog, TextField } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Suggestion } from "@/lib/types";
import { FormAlert, parseAmount } from "./FormAlert";
import { localToday } from "./model";
import { TickerField } from "./TickerField";

type Errors = { ticker?: string; shares?: string; date?: string; price?: string; form?: string };
type Phase = "idle" | "checking" | "adding";

/** Turns the price check's message (same text from /validate and from POST /api/portfolio) into a field error. */
function fromValidation(message: string, ticker: string, date: string): Errors {
  if (/^Price must be between/i.test(message)) return { price: `${message.replace(/ for this date\.?$/i, "")} on ${formatDate(date)}.` };
  if (/^(Couldn't find|That isn't a valid ticker)/i.test(message)) return { ticker: message };
  if (/No trading data/i.test(message)) return { date: `No trading data for ${ticker} on ${formatDate(date)}. Pick a day the market was open, or check the symbol.` };
  return { form: message || "The price couldn't be checked. Try again." };
}

export interface AddHoldingDialogProps {
  open: boolean;
  onClose: () => void;
  /** Pre-filled symbol for "Add another lot". */
  initialTicker?: string;
  /** The currency of a symbol already held (to say what currency the price is in). */
  currencyFor: (ticker: string) => string | null;
  onAdded: (summary: { ticker: string; shares: number }) => void;
}

/**
 * Add a lot: POST /api/portfolio/validate first (inline errors on the right field), then POST /api/portfolio, which
 * repeats the same check on the server.
 */
export function AddHoldingDialog({ open, onClose, initialTicker, currencyFor, onAdded }: AddHoldingDialogProps) {
  const tickerRef = useRef<HTMLInputElement>(null);
  const sharesRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog open={open} onClose={onClose} initialFocus={initialTicker ? sharesRef : tickerRef} title={initialTicker ? `Add a lot of ${initialTicker}` : "Add holding"} sheetOnMobile
      description="Shares you own, the day you bought them and the price you paid per share.">
      {open && <AddForm tickerRef={tickerRef} sharesRef={sharesRef} onClose={onClose} initialTicker={initialTicker} currencyFor={currencyFor} onAdded={onAdded} />}
    </Dialog>
  );
}

type InputRef = React.RefObject<HTMLInputElement | null>;
function AddForm({ tickerRef, sharesRef, onClose, initialTicker = "", currencyFor, onAdded }: Omit<AddHoldingDialogProps, "open"> & { tickerRef: InputRef; sharesRef: InputRef }) {
  const [ticker, setTicker] = useState(initialTicker);
  const [picked, setPicked] = useState<Suggestion | null>(null);
  const [shares, setShares] = useState("");
  const [date, setDate] = useState("");
  const [price, setPrice] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const dateRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  // Errors that came back from the server: focused once the fields are enabled again (a disabled input ignores focus()).
  const pendingFocus = useRef<Errors | null>(null);
  const today = localToday();
  const symbol = ticker.trim().toUpperCase();
  const cur = symbol ? currencyFor(symbol) ?? (/\.(NS|BO)$/.test(symbol) ? "INR" : null) : null;
  const busy = phase !== "idle";

  const focusFirst = (e: Errors) => {
    const k = (["ticker", "shares", "date", "price"] as const).find((f) => e[f]);
    if (k) ({ ticker: tickerRef, shares: sharesRef, date: dateRef, price: priceRef })[k].current?.focus();
    else if (e.form) submitRef.current?.focus(); // the alert above announces the message; Enter retries
  };
  useEffect(() => {
    if (busy || !pendingFocus.current) return;
    focusFirst(pendingFocus.current);
    pendingFocus.current = null;
  });
  const set = (k: keyof Errors) => setErrors((e) => (e[k] || e.form ? { ...e, [k]: undefined, form: undefined } : e));

  const validate = (): Errors => {
    const e: Errors = {};
    const n = parseAmount(shares), p = parseAmount(price);
    if (!symbol) e.ticker = "Enter a ticker symbol, for example AAPL or RELIANCE.NS.";
    else if (!/^[A-Z0-9.^=&-]{1,20}$/.test(symbol)) e.ticker = "Use letters, numbers, dots or dashes only, for example BRK-B or RELIANCE.NS.";
    if (!shares.trim()) e.shares = "Enter how many shares you bought.";
    else if (!(n > 0)) e.shares = "Enter a number of shares above 0, for example 10 or 2.5.";
    if (!date) e.date = "Pick the day you bought them.";
    else if (date > today) e.date = "The purchase date can't be in the future.";
    if (!price.trim()) e.price = "Enter the price you paid per share.";
    else if (!(p > 0)) e.price = "Enter a price above 0, for example 150.25.";
    return e;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return focusFirst(e);
    const payload = { ticker: symbol, purchase_date: date, purchase_price: parseAmount(price) };
    try {
      setPhase("checking");
      const check = await api.validatePosition(payload);
      if (!check?.valid) {
        const fe = fromValidation(check?.message ?? "", symbol, date);
        setErrors(fe);
        setPhase("idle");
        pendingFocus.current = fe;
        return;
      }
      setPhase("adding");
      await api.addPosition({ ...payload, shares: parseAmount(shares) });
      onAdded({ ticker: symbol, shares: parseAmount(shares) });
      onClose();
    } catch (err) {
      setPhase("idle");
      if (err instanceof ApiError && err.kind === "http" && err.status === 400) {
        const fe = fromValidation(err.message, symbol, date);
        setErrors(fe);
        pendingFocus.current = fe;
        return;
      }
      if (err instanceof ApiError && err.kind === "auth") return; // signed out: the page sends you to sign in
      const fe = { form: err instanceof ApiError && err.kind === "network" ? err.message : `Couldn't add ${symbol}. ${err instanceof Error ? err.message : ""}`.trim() };
      setErrors(fe);
      pendingFocus.current = fe;
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormAlert>{errors.form}</FormAlert>
      <TickerField
        ref={tickerRef} value={ticker} picked={picked?.symbol === symbol ? picked : null} error={errors.ticker} disabled={busy}
        onChange={(v) => { setTicker(v); set("ticker"); }}
        onPick={(s) => { setTicker(s.symbol); setPicked(s); set("ticker"); sharesRef.current?.focus(); }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField ref={sharesRef} label="Shares" inputMode="decimal" autoComplete="off" placeholder="10" value={shares} error={errors.shares} disabled={busy}
          onChange={(e) => { setShares(e.target.value); set("shares"); }} />
        <TextField ref={dateRef} label="Purchase date" type="date" max={today} value={date} error={errors.date} disabled={busy}
          onChange={(e) => { setDate(e.target.value); set("date"); }} />
      </div>
      <TextField ref={priceRef} label={`Price per share${cur ? ` (${cur})` : ""}`} inputMode="decimal" autoComplete="off" placeholder="150.00" value={price} error={errors.price} disabled={busy}
        hint={`${cur ? `In ${cur}. ` : "In the stock's own trading currency. "}It's checked against that day's low and high.`}
        onChange={(e) => { setPrice(e.target.value); set("price"); }} />
      <div className="-mx-5 -mb-4 mt-1 flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button ref={submitRef} type="submit" loading={busy}>{phase === "checking" ? "Checking price…" : phase === "adding" ? "Adding…" : "Add holding"}</Button>
      </div>
    </form>
  );
}
