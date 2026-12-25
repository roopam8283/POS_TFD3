"use client";

import { useState } from "react";
import type { AuthUser, FloorTable, OrderItemView, OrderView } from "../../lib/api";
import { orderPlaceLabel, waiterLabel } from "../../lib/order-screen";
import { Button } from "../Button";
import { EmptyState } from "../EmptyState";
import { Field } from "../Field";
import { StatusBadge } from "../StatusBadge";
import { OrderActions } from "./OrderActions";
import { OrderLine } from "./OrderLine";
import { OrderTotals } from "./OrderTotals";

type OrderPanelProps = {
  order: OrderView;
  user: AuthUser;
  tableName: string | null;
  guestName: string;
  note: string;
  splitIds: string[];
  busy: boolean;
  canCancel: boolean;
  freeTables: FloorTable[];
  mergeTables: FloorTable[];
  onGuestName: (value: string) => void;
  onSaveGuest: () => Promise<boolean>;
  onNote: (value: string) => void;
  onToggleSplit: (itemId: string) => void;
  onIncreaseLine: (item: OrderItemView) => void;
  onDecreaseLine: (item: OrderItemView) => void;
  onServe: () => void;
  onCancel: () => void;
  onVoid: () => void;
  onSplit: () => void;
  onTransfer: (tableId: string) => void;
  onMerge: (orderId: string) => void;
  onSend: () => void;
  onBill: () => void;
  onClose?: () => void;
  fieldIdPrefix?: string;
};

export function OrderPanel({
  order,
  user,
  tableName,
  guestName,
  note,
  splitIds,
  busy,
  canCancel,
  freeTables,
  mergeTables,
  onGuestName,
  onSaveGuest,
  onNote,
  onToggleSplit,
  onIncreaseLine,
  onDecreaseLine,
  onServe,
  onCancel,
  onVoid,
  onSplit,
  onTransfer,
  onMerge,
  onSend,
  onBill,
  onClose,
  fieldIdPrefix = "order",
}: OrderPanelProps) {
  const [guestOpen, setGuestOpen] = useState(false);
  const savedGuest = order.guestName?.trim() ?? "";

  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-auto bg-surface p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-ink">
            {orderPlaceLabel(order, tableName)}
            {" · "}
            Order {order.orderNumber}
            {" · "}
            {waiterLabel(order.openedByUserId, user.id, user.name)}
          </h2>
          <StatusBadge status={order.status} />
        </div>
        {onClose ? (
          <Button variant="secondary" className="min-h-11 px-3 text-sm" onClick={onClose}>
            Close
          </Button>
        ) : null}
      </div>

      {order.tableId ? (
        <div className="mb-2">
          {guestOpen ? (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field
                  id={`${fieldIdPrefix}-guest-name`}
                  label="Guest name"
                  className="min-h-11 text-sm"
                  value={guestName}
                  onChange={(event) => onGuestName(event.target.value)}
                />
              </div>
              <Button
                variant="secondary"
                className="min-h-11 px-3 text-sm"
                disabled={busy}
                onClick={() => {
                  void onSaveGuest().then((saved) => {
                    if (saved) {
                      setGuestOpen(false);
                    }
                  });
                }}
              >
                Save
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              className="min-h-11 px-3 text-sm"
              onClick={() => setGuestOpen(true)}
            >
              {savedGuest ? `Guest: ${savedGuest}` : "Add Guest Name"}
            </Button>
          )}
        </div>
      ) : null}

      <div className="mb-2 min-h-40 flex-1 space-y-1.5 overflow-y-auto">
        <h3 className="text-sm font-semibold text-ink">Added items</h3>
        {order.items.length === 0 ? (
          <EmptyState message="No items on this order yet." />
        ) : (
          order.items.map((item) => (
            <OrderLine
              key={item.id}
              item={item}
              selected={splitIds.includes(item.id)}
              busy={busy}
              onToggleSplit={() => onToggleSplit(item.id)}
              onIncrease={() => onIncreaseLine(item)}
              onDecrease={() => onDecreaseLine(item)}
            />
          ))
        )}
      </div>

      <label
        className="mb-2 flex items-center gap-2 text-sm text-ink"
        htmlFor={`${fieldIdPrefix}-note`}
      >
        Note
        <input
          id={`${fieldIdPrefix}-note`}
          className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3 text-sm"
          placeholder="Note"
          value={note}
          maxLength={200}
          onChange={(event) => onNote(event.target.value)}
        />
      </label>

      <div className="border-t border-line pt-2">
        <OrderTotals totals={order.totals} />
        <OrderActions
          order={order}
          busy={busy}
          canCancel={canCancel}
          freeTables={freeTables}
          mergeTables={mergeTables}
          onServe={onServe}
          onCancel={onCancel}
          onVoid={onVoid}
          onSplit={onSplit}
          onTransfer={onTransfer}
          onMerge={onMerge}
          onSend={onSend}
          onBill={onBill}
        />
      </div>
    </section>
  );
}
