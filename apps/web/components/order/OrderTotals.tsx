import type { OrderView } from "../../lib/api";
import { formatRupees } from "../../lib/money";
import { displayOrderTotals } from "../../lib/order-screen";

export function OrderTotals({ totals }: { totals: OrderView["totals"] }) {
  const shown = displayOrderTotals(totals);
  return (
    <dl className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm text-ink">
      <div className="flex gap-1">
        <dt className="text-muted">Subtotal</dt>
        <dd>{formatRupees(shown.subtotalPaise)}</dd>
      </div>
      <div className="flex gap-1">
        <dt className="text-muted">Tax</dt>
        <dd>{formatRupees(shown.taxPaise)}</dd>
      </div>
      <div className="flex gap-1 font-semibold">
        <dt>Total</dt>
        <dd>{formatRupees(shown.totalPaise)}</dd>
      </div>
    </dl>
  );
}
