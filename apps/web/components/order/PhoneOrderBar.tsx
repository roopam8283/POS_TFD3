"use client";

import { formatRupees } from "../../lib/money";

type PhoneOrderBarProps = {
  itemCount: number;
  totalPaise: number;
  onOpen: () => void;
};

export function PhoneOrderBar({
  itemCount,
  totalPaise,
  onOpen,
}: PhoneOrderBarProps) {
  return (
    <button
      type="button"
      className="no-print fixed inset-x-0 bottom-0 z-30 flex min-h-14 items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3 text-lg text-ink shadow-card md:hidden"
      onClick={onOpen}
      aria-label={`Open current order, ${itemCount} items, ${formatRupees(totalPaise)}`}
    >
      <span>
        {itemCount} {itemCount === 1 ? "item" : "items"}
      </span>
      <span className="font-semibold">{formatRupees(totalPaise)}</span>
      <span className="text-accent">Order</span>
    </button>
  );
}
