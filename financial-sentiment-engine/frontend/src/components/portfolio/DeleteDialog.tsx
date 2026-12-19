"use client";
import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { FormAlert } from "./FormAlert";
import { lotError } from "./lotErrors";
import type { LotTarget } from "./SellDialog";

/** DELETE /api/portfolio/{id}, after confirmation. */
export function DeleteDialog({ target, onClose, onDone }: { target: LotTarget | null; onClose: () => void; onDone: (r: { ticker: string; date: string } | { gone: true }) => void }) {
  const single = target?.holding.lots.length === 1;
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={!!target} onClose={onClose} sheetOnMobile size="sm" initialFocus={cancel}
      title={target ? (single ? `Delete ${target.holding.ticker}?` : `Delete this ${target.holding.ticker} lot?`) : "Delete"}>
      {target && <Confirm {...target} single={single} cancel={cancel} onClose={onClose} onDone={onDone} />}
    </Dialog>
  );
}

function Confirm({ holding, lot, single, cancel, onClose, onDone }: LotTarget & { single: boolean; cancel: React.RefObject<HTMLButtonElement | null>; onClose: () => void; onDone: Parameters<typeof DeleteDialog>[0]["onDone"] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deletePosition(lot.id);
      onDone({ ticker: holding.ticker, date: lot.purchase_date });
      onClose();
    } catch (err) {
      setBusy(false);
      const r = lotError(err, `delete the ${holding.ticker} lot`);
      if (!r) return;
      setError(r.message);
      if (r.gone) onDone({ gone: true });
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <FormAlert>{error}</FormAlert>
      <p className="text-sm text-muted">
        {formatNumber(lot.shares)} shares bought {formatDate(lot.purchase_date)} at <span className="num">{formatMoney(lot.purchase_price, lot.currency)}</span>
        {single ? `. ${holding.ticker} leaves your portfolio.` : `. Your other ${holding.lots.length - 1 === 1 ? "lot stays" : "lots stay"}.`} This can&apos;t be undone.
      </p>
      <div className="-mx-5 -mb-4 mt-1 flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
        <Button ref={cancel} variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant="danger" loading={busy} onClick={run}>{!busy && <Trash2 className="size-4" aria-hidden />}{busy ? "Deleting…" : single ? "Delete holding" : "Delete lot"}</Button>
      </div>
    </div>
  );
}
