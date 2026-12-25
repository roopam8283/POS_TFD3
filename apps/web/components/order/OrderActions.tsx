"use client";

import type { FloorTable, OrderView } from "../../lib/api";
import { formatRupees } from "../../lib/money";
import { primaryOrderAction } from "../../lib/order-screen";
import { Button } from "../Button";

type OrderActionsProps = {
  order: OrderView;
  busy: boolean;
  canCancel: boolean;
  freeTables: FloorTable[];
  mergeTables: FloorTable[];
  onServe: () => void;
  onCancel: () => void;
  onVoid: () => void;
  onSplit: () => void;
  onTransfer: (tableId: string) => void;
  onMerge: (orderId: string) => void;
  onSend: () => void;
  onBill: () => void;
};

export function OrderActions({
  order,
  busy,
  canCancel,
  freeTables,
  mergeTables,
  onServe,
  onCancel,
  onVoid,
  onSplit,
  onTransfer,
  onMerge,
  onSend,
  onBill,
}: OrderActionsProps) {
  const primary = primaryOrderAction(order.items, order.stayId);
  const totalLabel = formatRupees(order.totals.totalPaise);
  const showVoid =
    order.items.some((item) => item.sentToKitchen) &&
    order.status !== "paid" &&
    order.status !== "void";

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          className="min-h-11 px-3 text-sm"
          disabled={busy}
          onClick={onServe}
        >
          Mark served
        </Button>
        {canCancel ? (
          <Button
            variant="danger"
            className="min-h-11 px-3 text-sm"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
        {showVoid ? (
          <Button
            variant="danger"
            className="min-h-11 px-3 text-sm"
            disabled={busy}
            onClick={onVoid}
          >
            Void
          </Button>
        ) : null}
        <Button
          variant="secondary"
          className="min-h-11 px-3 text-sm"
          disabled={busy}
          onClick={onSplit}
        >
          Split
        </Button>
      </div>

      {order.tableId ? (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-muted">Transfer</span>
            {freeTables.map((table) => (
              <Button
                key={table.id}
                variant="ghost"
                className="min-h-11 px-2 text-sm"
                disabled={busy}
                onClick={() => onTransfer(table.id)}
              >
                {table.name}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-muted">Merge</span>
            {mergeTables.map((table) => (
              <Button
                key={table.id}
                variant="ghost"
                className="min-h-11 px-2 text-sm"
                disabled={busy}
                onClick={() => {
                  if (table.orderId) {
                    onMerge(table.orderId);
                  }
                }}
              >
                {table.name}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex gap-2">
        <Button
          variant={primary === "send" ? "primary" : "secondary"}
          className="min-h-12 flex-1 px-3 text-sm"
          disabled={busy}
          onClick={onSend}
        >
          {primary === "send" ? `Send KOT · ${totalLabel}` : "Send KOT"}
        </Button>
        {order.stayId ? (
          <p className="flex-1 self-center text-xs text-muted">
            Room service posts to the stay folio when served.
          </p>
        ) : (
          <Button
            variant={primary === "bill" ? "primary" : "secondary"}
            className="min-h-12 flex-1 px-3 text-sm"
            disabled={busy}
            onClick={onBill}
          >
            {primary === "bill" ? `Bill · ${totalLabel}` : "Bill"}
          </Button>
        )}
      </div>
    </div>
  );
}
