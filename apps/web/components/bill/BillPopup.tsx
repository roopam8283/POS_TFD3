"use client";

import type { BillView } from "../../lib/api";
import { BillCheckout } from "./BillCheckout";

type BillPopupProps = {
  open: boolean;
  bill: BillView | null;
  role: string;
  onBill: (bill: BillView) => void;
  onReload: () => Promise<void>;
  onClose: () => void;
};

export function BillPopup({
  open,
  bill,
  role,
  onBill,
  onReload,
  onClose,
}: BillPopupProps) {
  if (!open || !bill) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center bg-black/40 p-2 sm:items-center sm:p-4 no-print">
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden rounded-card bg-surface shadow-card sm:max-h-[calc(100dvh-2rem)]">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-lg font-semibold text-ink">Bill {bill.billNumber}</h2>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-card border border-line bg-surface px-4 text-sm text-ink"
            onClick={onClose}
          >
            Back
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <BillCheckout
            bill={bill}
            role={role}
            onBill={onBill}
            onReload={onReload}
            hideHeader
          />
        </div>
      </div>
    </div>
  );
}
