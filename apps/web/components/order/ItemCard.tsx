"use client";

import type { MenuItemView } from "../../lib/api";
import { formatRupees } from "../../lib/money";
import { QuantityStepper } from "./QuantityStepper";

type ItemCardProps = {
  item: MenuItemView;
  quantity: number;
  busy: boolean;
  layout: "grid" | "list";
  onIncrease: () => void;
  onDecrease: () => void;
};

export function ItemCard({
  item,
  quantity,
  busy,
  layout,
  onIncrease,
  onDecrease,
}: ItemCardProps) {
  const soldOut = item.isSoldOut;
  return (
    <article
      className={`rounded-card bg-surface p-3 shadow-card ${
        soldOut ? "opacity-60" : ""
      } ${layout === "list" ? "flex items-center justify-between gap-3" : ""}`}
    >
      <div className={layout === "list" ? "min-w-0 flex-1" : ""}>
        <h3 className="text-lg font-medium text-ink">{item.name}</h3>
        <p className="text-base text-muted">{formatRupees(item.pricePaise)}</p>
        {soldOut ? <p className="text-base text-red-700">Sold out</p> : null}
      </div>
      <div className={layout === "grid" ? "mt-3" : "shrink-0"}>
        <QuantityStepper
          name={item.name}
          quantity={quantity}
          disabled={busy || soldOut}
          onDecrease={onDecrease}
          onIncrease={onIncrease}
        />
      </div>
    </article>
  );
}
