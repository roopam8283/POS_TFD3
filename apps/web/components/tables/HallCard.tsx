"use client";

import type { FloorTable } from "../../lib/api";

type HallCardProps = {
  table: FloorTable;
  busy: boolean;
  onOpen: () => void;
};

export function HallCard({ table, busy, onOpen }: HallCardProps) {
  const occupied = table.status === "occupied";
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onOpen}
      className={`flex min-h-36 w-full flex-col items-center justify-center rounded-card border-2 px-4 py-5 text-center shadow-card disabled:opacity-60 ${
        occupied
          ? "border-amber-700 bg-amber-100"
          : "border-line bg-surface"
      }`}
      aria-label={`${table.name}, ${table.status}`}
    >
      <span className="text-4xl leading-none" aria-hidden="true">
        🏛️
      </span>
      <span className="mt-2 text-2xl font-semibold text-ink">{table.name}</span>
      <span className="text-sm text-muted">{occupied ? "Occupied" : "Free"}</span>
    </button>
  );
}
