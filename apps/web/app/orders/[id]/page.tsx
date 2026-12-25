"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BillPopup } from "../../../components/bill/BillPopup";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { OrderScreen } from "../../../components/order/OrderScreen";
import { useToast } from "../../../components/Toast";
import {
  addOrderItem,
  cancelOrder,
  canTakeOrders,
  fetchBill,
  fetchMe,
  fetchMenu,
  fetchOrder,
  fetchTables,
  generateBill,
  mergeOrder,
  sendOrder,
  serveOrder,
  splitOrder,
  transferOrder,
  updateOrderGuestName,
  updateOrderItem,
  voidOrder,
  type AuthUser,
  type BillView,
  type FloorTable,
  type MenuCategoryView,
  type OrderItemView,
  type OrderView,
} from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import { errorMessage } from "../../../lib/errors";
import {
  ALL_CATEGORY_ID,
  lineForCardDecrease,
} from "../../../lib/order-screen";
import { getSessionToken } from "../../../lib/session";

export default function OrderPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const { showToast } = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [categories, setCategories] = useState<MenuCategoryView[]>([]);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState(ALL_CATEGORY_ID);
  const [splitIds, setSplitIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [guestName, setGuestName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [bill, setBill] = useState<BillView | null>(null);
  const [billOpen, setBillOpen] = useState(false);

  async function reload(orderId: string): Promise<OrderView> {
    const result = await fetchOrder(orderId);
    setOrder(result.order);
    setGuestName(result.order.guestName ?? "");
    const menu = await fetchMenu(result.order.zoneId);
    setCategories(menu.categories);
    const tableList = await fetchTables(result.order.zoneId);
    setTables(tableList.tables);
    return result.order;
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!canTakeOrders(me.user.role)) {
          router.replace("/menu");
          return;
        }
        setUser(me.user);
        await reload(params.id);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }

    void boot();
  }, [params.id, router]);

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await action();
      setError("");
    } catch (actionError) {
      setError(errorMessage(actionError, "Action failed"));
    } finally {
      setBusy(false);
    }
  }

  async function refreshOpenBill(): Promise<void> {
    if (!billOpen || !bill) {
      return;
    }
    const result = await fetchBill(bill.id);
    setBill(result.bill);
  }

  function decreaseLine(item: OrderItemView): void {
    if (!order) {
      return;
    }
    void run(async () => {
      const result = await updateOrderItem(order.id, item.id, {
        quantity: item.quantity - 1,
      });
      setOrder(result.order);
      await refreshOpenBill();
    });
  }

  if (!order || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas">
        <p className="text-xl">{error || "Loading…"}</p>
      </main>
    );
  }

  return (
    <>
      <OrderScreen
        order={order}
        user={user}
        categories={categories}
        tables={tables}
        search={search}
        categoryId={categoryId}
        guestName={guestName}
        note={note}
        splitIds={splitIds}
        error={error}
        busy={busy}
        onBack={() => router.push(order.tableId ? "/tables" : "/stall")}
        onSearch={setSearch}
        onCategory={(nextCategoryId) => {
          setCategoryId(nextCategoryId);
          setSearch("");
        }}
        onGuestName={setGuestName}
        onSaveGuest={async () => {
          let saved = false;
          await run(async () => {
            const result = await updateOrderGuestName(order.id, guestName);
            setOrder(result.order);
            showToast("Guest name saved");
            saved = true;
          });
          return saved;
        }}
        onNote={setNote}
        onToggleSplit={(itemId) =>
          setSplitIds((current) =>
            current.includes(itemId)
              ? current.filter((id) => id !== itemId)
              : [...current, itemId],
          )
        }
        onIncreaseItem={(menuItemId) => {
          void run(async () => {
            const result = await addOrderItem(order.id, {
              menuItemId,
              quantity: 1,
              note: note.trim() ? note.trim() : undefined,
            });
            setOrder(result.order);
            setNote("");
            await refreshOpenBill();
          });
        }}
        onDecreaseItem={(menuItemId) => {
          const line = lineForCardDecrease(order.items, menuItemId);
          if (!line) {
            return;
          }
          decreaseLine(line);
        }}
        onIncreaseLine={(item) => {
          void run(async () => {
            const result = await updateOrderItem(order.id, item.id, {
              quantity: item.quantity + 1,
            });
            setOrder(result.order);
            await refreshOpenBill();
          });
        }}
        onDecreaseLine={decreaseLine}
        onServe={() => {
          void run(async () => {
            const result = await serveOrder(order.id);
            setOrder(result.order);
            showToast("Order marked served");
          });
        }}
        onCancel={() => setConfirmCancel(true)}
        onVoid={() => setConfirmVoid(true)}
        onSplit={() => {
          void run(async () => {
            if (splitIds.length === 0) {
              throw new Error("Select items to split");
            }
            const result = await splitOrder(order.id, splitIds);
            setSplitIds([]);
            setOrder(result.order);
          });
        }}
        onTransfer={(tableId) => {
          void run(async () => {
            const result = await transferOrder(order.id, tableId);
            setOrder(result.order);
            const tableList = await fetchTables(result.order.zoneId);
            setTables(tableList.tables);
          });
        }}
        onMerge={(sourceOrderId) => {
          void run(async () => {
            const result = await mergeOrder(order.id, sourceOrderId);
            setOrder(result.order);
            const tableList = await fetchTables(result.order.zoneId);
            setTables(tableList.tables);
          });
        }}
        onSend={() => {
          void run(async () => {
            const result = await sendOrder(order.id);
            setOrder(result.order);
            showToast("Sent to kitchen");
          });
        }}
        onBill={() => {
          void run(async () => {
            const result = await generateBill(order.id);
            setBill(result.bill);
            setBillOpen(true);
            const refreshed = await fetchOrder(order.id);
            setOrder(refreshed.order);
          });
        }}
      />

      <BillPopup
        open={billOpen}
        bill={bill}
        role={user.role}
        onBill={setBill}
        onReload={async () => {
          if (!bill) {
            return;
          }
          const result = await fetchBill(bill.id);
          setBill(result.bill);
        }}
        onClose={() => {
          setBillOpen(false);
          void reload(order.id);
        }}
      />

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this order?"
        message="The order will be cancelled and the table will be freed."
        confirmLabel="Cancel order"
        busy={busy}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void run(async () => {
            await cancelOrder(order.id);
            router.push(order.tableId ? "/tables" : "/stall");
          });
        }}
      />
      <ConfirmDialog
        open={confirmVoid}
        title="Void this order?"
        message="The order will be voided."
        confirmLabel="Void order"
        busy={busy}
        onCancel={() => setConfirmVoid(false)}
        onConfirm={() => {
          setConfirmVoid(false);
          void run(async () => {
            await voidOrder(order.id);
            router.push(order.tableId ? "/tables" : "/stall");
          });
        }}
      />
    </>
  );
}
