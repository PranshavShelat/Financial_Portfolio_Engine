"use client";
import { useRef, useState } from "react";
import { Button, Dialog, TextField } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { FormAlert, parseAmount } from "./FormAlert";
import { lotError } from "./lotErrors";
import { sameShares, type Holding, type Lot } from "./model";

export interface LotTarget { holding: Holding; lot: Lot }

/** POST /api/portfolio/{id}/sell: removes shares from one lot (all of them removes the lot). */
export function SellDialog({ target, onClose, onDone }: { target: LotTarget | null; onClose: () => void; onDone: (r: { ticker: string; shares: number; removed: boolean } | { gone: true }) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Dialog open={!!target} onClose={onClose} sheetOnMobile size="sm" initialFocus={input}
      title={target ? `Sell ${target.holding.ticker} shares` : "Sell shares"}
      description={target ? `Lot bought ${formatDate(target.lot.purchase_date)}: ${formatNumber(target.lot.shares)} shares at ${formatMoney(target.lot.purchase_price, target.lot.currency)}.` : undefined}>
      {target && <SellForm {...target} input={input} onClose={onClose} onDone={onDone} />}
    </Dialog>
  );
}

function SellForm({ holding, lot, input, onClose, onDone }: LotTarget & { input: React.RefObject<HTMLInputElement | null>; onClose: () => void; onDone: Parameters<typeof SellDialog>[0]["onDone"] }) {
  const [value, setValue] = useState(String(lot.shares));
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = parseAmount(value);
  const all = Number.isFinite(n) && sameShares(n, lot.shares);
  const ok = n > 0 && (n < lot.shares || all);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const msg = !value.trim() ? "Enter how many shares to sell."
      : !(n > 0) ? "Enter a number of shares above 0."
      : !ok ? `This lot has only ${formatNumber(lot.shares)} shares.` : null;
    setError(msg);
    if (msg) return input.current?.focus();
    setBusy(true);
    setFormError(null);
    try {
      // Send the stored amount when selling everything, so the server's equality check removes the lot.
      await api.sellShares(lot.id, all ? lot.shares : n);
      onDone({ ticker: holding.ticker, shares: all ? lot.shares : n, removed: all });
      onClose();
    } catch (err) {
      setBusy(false);
      const r = lotError(err, `sell ${holding.ticker} shares`);
      if (!r) return;
      setFormError(r.message);
      if (r.gone) onDone({ gone: true });
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormAlert>{formError}</FormAlert>
      <div className="flex flex-col gap-1.5">
        <TextField ref={input} label="Shares to sell" inputMode="decimal" autoComplete="off" value={value} error={error} disabled={busy}
          onChange={(e) => { setValue(e.target.value); setError(null); }} />
        <div className="flex items-center justify-between gap-3 text-xs text-subtle">
          <span>You hold <span className="num">{formatNumber(lot.shares)}</span> in this lot.</span>
          <button type="button" className="rounded-sm font-medium text-accent hover:underline disabled:text-subtle disabled:no-underline" disabled={busy || all}
            onClick={() => { setValue(String(lot.shares)); setError(null); input.current?.focus(); }}>Sell all</button>
        </div>
      </div>
      <p className="text-sm text-muted">
        {all ? "Selling every share removes this lot. " : ""}
        {holding.price != null && ok ? <>At the latest price that&apos;s about <span className="num text-text">{formatMoney(n * holding.price, lot.currency)}</span>. </> : null}
        The sale price isn&apos;t recorded.
      </p>
      <div className="-mx-5 -mb-4 mt-1 flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={busy}>{busy ? "Selling…" : all ? "Sell all and remove lot" : "Sell shares"}</Button>
      </div>
    </form>
  );
}
