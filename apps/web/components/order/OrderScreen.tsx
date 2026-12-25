"use client";

import { useEffect, useState } from "react";
import type {
  AuthUser,
  FloorTable,
  MenuCategoryView,
  OrderItemView,
  OrderView,
} from "../../lib/api";
import { ALL_CATEGORY_ID, orderItemCount } from "../../lib/order-screen";
import { Button } from "../Button";
import { CategoryPanel } from "./CategoryPanel";
import { ItemPanel } from "./ItemPanel";
import { OrderPanel } from "./OrderPanel";
import { PhoneOrderBar } from "./PhoneOrderBar";

type OrderScreenProps = {
  order: OrderView;
  user: AuthUser;
  categories: MenuCategoryView[];
  tables: FloorTable[];
  search: string;
  categoryId: string;
  guestName: string;
  note: string;
  splitIds: string[];
  error: string;
  busy: boolean;
  onBack: () => void;
  onSearch: (value: string) => void;
  onCategory: (categoryId: string) => void;
  onGuestName: (value: string) => void;
  onSaveGuest: () => Promise<boolean>;
  onNote: (value: string) => void;
  onToggleSplit: (itemId: string) => void;
  onIncreaseItem: (menuItemId: string) => void;
  onDecreaseItem: (menuItemId: string) => void;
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
};

export function OrderScreen({
  order,
  user,
  categories,
  tables,
  search,
  categoryId,
  guestName,
  note,
  splitIds,
  error,
  busy,
  onBack,
  onSearch,
  onCategory,
  onGuestName,
  onSaveGuest,
  onNote,
  onToggleSplit,
  onIncreaseItem,
  onDecreaseItem,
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
}: OrderScreenProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [layout, setLayout] = useState<"phone" | "tablet" | "desktop">(
    "desktop",
  );

  useEffect(() => {
    function updateLayout(): void {
      const width = window.innerWidth;
      if (width < 768) {
        setLayout("phone");
        return;
      }
      if (width < 1024) {
        setLayout("tablet");
        return;
      }
      setLayout("desktop");
    }
    updateLayout();
    window.addEventListener("resize", updateLayout);
    return () => window.removeEventListener("resize", updateLayout);
  }, []);
  const tableName =
    tables.find((table) => table.id === order.tableId)?.name ?? null;
  const canCancel =
    order.status === "open" && order.items.every((item) => !item.sentToKitchen);
  const freeTables = tables.filter(
    (table) => table.status === "free" && table.id !== order.tableId,
  );
  const mergeTables = tables.filter(
    (table) => table.orderId && table.orderId !== order.id,
  );

  const panelProps = {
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
  };

  return (
    <main className="flex h-[calc(100dvh-4.75rem)] flex-col overflow-hidden bg-canvas">
      <div className="flex items-center justify-between gap-3 px-3 py-3 md:px-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink md:text-3xl">
            Order {order.orderNumber}
          </h1>
          <p className="text-base text-muted">Add items to this order</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="hidden md:inline-flex lg:hidden"
            onClick={() => setDrawerOpen(true)}
          >
            Order
          </Button>
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
        </div>
      </div>

      {error ? (
        <p className="px-3 pb-2 text-lg text-red-700 md:px-4" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-3 pb-24 md:flex-row md:px-4 md:pb-4">
        <CategoryPanel
          categories={categories}
          categoryId={categoryId || ALL_CATEGORY_ID}
          searchActive={search.trim().length > 0}
          onSelect={onCategory}
        />
        <ItemPanel
          categories={categories}
          categoryId={categoryId || ALL_CATEGORY_ID}
          search={search}
          items={order.items}
          busy={busy}
          onSearch={onSearch}
          onIncrease={onIncreaseItem}
          onDecrease={onDecreaseItem}
        />
        {layout === "desktop" ? (
          <aside className="min-h-0 w-80 shrink-0 overflow-hidden rounded-card border-l border-line shadow-card xl:w-96">
            <OrderPanel {...panelProps} fieldIdPrefix="desktop-order" />
          </aside>
        ) : null}
      </div>

      {layout === "tablet" && drawerOpen ? (
        <div className="fixed inset-0 z-40">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close order drawer"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-line bg-surface shadow-card">
            <OrderPanel
              {...panelProps}
              fieldIdPrefix="tablet-order"
              onClose={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {layout === "phone" && sheetOpen ? (
        <div className="fixed inset-0 z-40">
          <div className="flex h-full flex-col bg-surface">
            <OrderPanel
              {...panelProps}
              fieldIdPrefix="phone-order"
              onClose={() => setSheetOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <PhoneOrderBar
        itemCount={orderItemCount(order.items)}
        totalPaise={order.totals.totalPaise}
        onOpen={() => setSheetOpen(true)}
      />
    </main>
  );
}
