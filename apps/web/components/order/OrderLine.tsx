"use client";

import type { OrderItemView } from "../../lib/api";
import { formatRupees } from "../../lib/money";
import { QuantityStepper } from "./QuantityStepper";

type OrderLineProps = {
  item: OrderItemView;
  selected: boolean;
  busy: boolean;
  onToggleSplit: () => void;
  onIncrease: () => void;
  onDecrease: () => void;
};

export function OrderLine({
  item,
  selected,
  busy,
  onToggleSplit,
  onIncrease,
  onDecrease,
}: OrderLineProps) {
  return (
    <div className="rounded-card bg-canvas px-2 py-1.5">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0"
          checked={selected}
          onChange={onToggleSplit}
          aria-label={`Select ${item.itemName} to split`}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">
            {item.itemName}
            {item.sentToKitchen ? (
              <span className="ml-1 text-xs uppercase text-muted">Sent</span>
            ) : null}
          </p>
          {item.note ? (
            <p className="truncate text-xs text-muted">{item.note}</p>
          ) : null}
        </div>
        <span className="shrink-0 text-sm text-ink">
          {formatRupees(item.quantity * item.unitPricePaise)}
        </span>
        <QuantityStepper
          name={item.itemName}
          quantity={item.quantity}
          disabled={busy}
          compact
          onDecrease={onDecrease}
          onIncrease={onIncrease}
        />
      </div>
    </div>
  );
}
