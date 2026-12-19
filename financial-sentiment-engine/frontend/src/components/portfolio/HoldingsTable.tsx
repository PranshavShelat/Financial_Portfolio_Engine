"use client";
import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronRight, MinusCircle, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { Delta, IconButton, Menu, Price, Table, THead, Td, Th, compareBy, cn, type MenuItem, type SortDir } from "@/components/ui";
import { stockHref } from "@/components/shell";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import type { CurrencyGroup, Holding, Lot } from "./model";

export type SortKey = "symbol" | "shares" | "avgCost" | "price" | "value" | "pl" | "plPct";
export type Sort = { key: SortKey; dir: SortDir };

const GET: Record<SortKey, (h: Holding) => number | string | null> = {
  symbol: (h) => h.ticker, shares: (h) => h.shares, avgCost: (h) => h.avgCost, price: (h) => h.price,
  value: (h) => h.value, pl: (h) => h.pl, plPct: (h) => h.plPct,
};
const COLUMNS: { key: SortKey; label: string; align?: "right"; className?: string }[] = [
  { key: "symbol", label: "Symbol" },
  { key: "shares", label: "Qty", align: "right", className: "lg:w-20" },
  { key: "avgCost", label: "Avg cost", align: "right", className: "lg:w-28" },
  { key: "price", label: "Price", align: "right", className: "lg:w-28" },
  { key: "value", label: "Value", align: "right", className: "lg:w-32 sm:max-lg:hidden" },
  { key: "pl", label: "P/L", align: "right", className: "lg:w-28" },
  { key: "plPct", label: "P/L %", align: "right", className: "lg:w-24" },
];

export interface HoldingActions {
  onAddLot: (h: Holding) => void;
  onSell: (h: Holding, lot: Lot) => void;
  onDelete: (h: Holding, lot: Lot) => void;
}

const Unavailable = ({ what }: { what: string }) => (
  <span className="whitespace-nowrap text-xs text-subtle">Unavailable<span className="sr-only"> ({what})</span></span>
);

function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  return (
    <Menu
      items={items}
      trigger={(p) => <IconButton {...p} label={label} size="sm"><MoreHorizontal className="size-4" aria-hidden /></IconButton>}
    />
  );
}

/** One table per currency (amounts in different currencies are never sorted or summed together). */
export function HoldingsTable({ group, title, sort, onSort, actions }: {
  group: CurrencyGroup; title: string; sort: Sort; onSort: (k: SortKey) => void; actions: HoldingActions;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const reduce = useReducedMotion();
  const rows = [...group.holdings].sort(compareBy(GET[sort.key], sort.dir));
  const cur = group.currency;
  const anim = reduce ? {} : { initial: { opacity: 0, y: -4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, transition: { duration: 0.15 } }, transition: { duration: 0.2 } };
  const rowCls = "border-b border-border last:border-b-0";

  const holdingMenu = (h: Holding): MenuItem[] => h.lots.length === 1
    ? [
        { label: "Add another lot", icon: <Plus />, onSelect: () => actions.onAddLot(h) },
        { label: "Sell shares", icon: <MinusCircle />, onSelect: () => actions.onSell(h, h.lots[0]) },
        { label: "Delete holding", icon: <Trash2 />, danger: true, onSelect: () => actions.onDelete(h, h.lots[0]) },
      ]
    : [{ label: "Add another lot", icon: <Plus />, onSelect: () => actions.onAddLot(h) }];
  const lotMenu = (h: Holding, l: Lot): MenuItem[] => [
    { label: "Sell shares", icon: <MinusCircle />, onSelect: () => actions.onSell(h, l) },
    { label: "Delete lot", icon: <Trash2 />, danger: true, onSelect: () => actions.onDelete(h, l) },
  ];

  return (
    <Table stack aria-label={title} className="sm:max-md:[&_td]:px-2 sm:max-md:[&_th]:px-2">
      <THead>
        <tr>
          {COLUMNS.map((c) => (
            <Th key={c.key} align={c.align} className={c.className} sort={sort.key === c.key ? sort.dir : null} onSort={() => onSort(c.key)}>{c.label}</Th>
          ))}
          <Th align="right" className="lg:w-14"><span className="sr-only">Actions</span></Th>
        </tr>
      </THead>
      <tbody>
        <AnimatePresence initial={false}>
          {rows.flatMap((h) => {
            const multi = h.lots.length > 1;
            const expanded = multi && !!open[h.key];
            const lotId = (l: Lot) => `lot-${l.id}`;
            const label = `Actions for ${h.ticker}`;
            return [
                <motion.tr key={h.key} {...anim} className={cn(rowCls, "transition-colors hover:bg-surface-2/60")}>
                  <Td primary>
                    <div className="flex items-start gap-2">
                      {multi ? (
                        <IconButton
                          size="sm" className="-ml-2 -my-1"
                          label={`${expanded ? "Hide" : "Show"} ${h.lots.length} lots of ${h.ticker}`}
                          aria-expanded={expanded} aria-controls={h.lots.map(lotId).join(" ")}
                          onClick={() => setOpen((o) => ({ ...o, [h.key]: !o[h.key] }))}
                        >
                          <ChevronRight className={cn("size-4 transition-transform", expanded && "rotate-90")} aria-hidden />
                        </IconButton>
                      ) : <span className="hidden w-6 sm:block" aria-hidden />}
                      <div className="min-w-0 flex-1">
                        <Link href={stockHref(h.ticker)} className="font-semibold text-text hover:underline">{h.ticker}</Link>
                        <p className="line-clamp-2 text-xs text-muted lg:line-clamp-none lg:max-w-[18rem] lg:truncate">
                          {h.name}{multi ? ` · ${h.lots.length} lots` : ` · bought ${formatDate(h.lots[0].purchase_date)}`}
                        </p>
                      </div>
                      <div className="sm:hidden"><RowMenu items={holdingMenu(h)} label={label} /></div>
                    </div>
                  </Td>
                  <Td align="right" label="Qty">{formatNumber(h.shares)}</Td>
                  <Td align="right" label="Avg cost">{formatMoney(h.avgCost, cur)}</Td>
                  <Td align="right" label="Price">{h.price != null ? <Price value={h.price} currency={cur} /> : <Unavailable what="price" />}</Td>
                  <Td align="right" label="Value" className="sm:max-lg:hidden">{h.value != null ? formatMoney(h.value, cur) : <Unavailable what="value" />}</Td>
                  <Td align="right" label="P/L">{h.pl != null ? <Delta value={h.pl} kind="money" currency={cur} icon={false} /> : <Unavailable what="profit or loss" />}</Td>
                  <Td align="right" label="P/L %">{h.plPct != null ? <Delta value={h.plPct} /> : <Unavailable what="profit or loss percent" />}</Td>
                  <Td align="right" className="w-12"><div className="max-sm:hidden"><RowMenu items={holdingMenu(h)} label={label} /></div></Td>
                </motion.tr>,
                ...(expanded ? h.lots : []).map((l) => {
                  const value = h.price != null ? h.price * l.shares : null;
                  const pl = value != null ? value - l.shares * l.purchase_price : null;
                  const pct = pl != null && l.purchase_price > 0 ? ((h.price! - l.purchase_price) / l.purchase_price) * 100 : null;
                  const lotLabel = `Lot bought ${formatDate(l.purchase_date)}`;
                  const menuLabel = `Actions for ${h.ticker} lot bought ${formatDate(l.purchase_date)}`;
                  return (
                    <motion.tr key={`lot-${l.id}`} id={lotId(l)} {...anim} className={cn(rowCls, "bg-surface-2/40 text-muted")}>
                      <Td primary>
                        <div className="flex items-center gap-2 sm:pl-8">
                          <span className="min-w-0 flex-1 text-sm">{lotLabel}</span>
                          <div className="sm:hidden"><RowMenu items={lotMenu(h, l)} label={menuLabel} /></div>
                        </div>
                      </Td>
                      <Td align="right" label="Qty">{formatNumber(l.shares)}</Td>
                      <Td align="right" label="Cost">{formatMoney(l.purchase_price, cur)}</Td>
                      <Td align="right" label="Price">{h.price != null ? formatMoney(h.price, cur) : <Unavailable what="price" />}</Td>
                      <Td align="right" label="Value" className="sm:max-lg:hidden">{value != null ? formatMoney(value, cur) : <Unavailable what="value" />}</Td>
                      <Td align="right" label="P/L">{pl != null ? <Delta value={pl} kind="money" currency={cur} icon={false} /> : <Unavailable what="profit or loss" />}</Td>
                      <Td align="right" label="P/L %">{pct != null ? <Delta value={pct} /> : <Unavailable what="profit or loss percent" />}</Td>
                      <Td align="right" className="w-12"><div className="max-sm:hidden"><RowMenu items={lotMenu(h, l)} label={menuLabel} /></div></Td>
                    </motion.tr>
                  );
                }),
            ];
          })}
        </AnimatePresence>
      </tbody>
    </Table>
  );
}
