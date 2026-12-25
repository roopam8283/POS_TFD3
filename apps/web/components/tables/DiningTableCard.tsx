"use client";

import type { FloorTable } from "../../lib/api";
import { formatRupees } from "../../lib/money";
import { formatElapsed } from "./elapsed";

type DiningTableCardProps = {
  table: FloorTable;
  busy: boolean;
  nowMs: number;
  onOpen: () => void;
};

export function DiningTableCard({
  table,
  busy,
  nowMs,
  onOpen,
}: DiningTableCardProps) {
  const occupied = table.status === "occupied";
  const elapsed = occupied ? formatElapsed(table.openedAt, nowMs) : null;
  const amountLabel =
    occupied && table.totalPaise != null ? formatRupees(table.totalPaise) : null;

  return (
    <button
      type="button"
      disabled={busy}
      onClick={onOpen}
      aria-label={`${table.name}, ${table.status}${
        elapsed ? `, ${elapsed}` : ""
      }${amountLabel ? `, ${amountLabel}` : ""}`}
      className={`flex min-h-40 flex-col items-center justify-center rounded-2xl px-4 py-5 text-center shadow-card disabled:opacity-60 ${
        occupied
          ? "bg-amber-200 text-amber-950"
          : "bg-emerald-50 text-emerald-950"
      }`}
    >
      {elapsed ? (
        <span className="text-base font-medium">{elapsed}</span>
      ) : (
        <span className="text-base font-medium">Free</span>
      )}
      <span className="mt-2 text-3xl font-semibold leading-none">{table.name}</span>
      {amountLabel ? (
        <span className="mt-2 text-lg font-semibold">{amountLabel}</span>
      ) : (
        <span className="mt-2 text-lg text-emerald-800"> </span>
      )}
    </button>
  );
}
