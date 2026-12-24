"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ApprovalPinPopup } from "../../../components/ApprovalPinPopup";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { StatusBadge } from "../../../components/StatusBadge";
import { useToast } from "../../../components/Toast";
import {
  addOrderItem,
  cancelOrder,
  canTakeOrders,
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
  type MenuCategoryView,
  type OrderView,
  type FloorTable,
} from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import { errorMessage } from "../../../lib/errors";
import { formatRupees } from "../../../lib/money";
import { getSessionToken } from "../../../lib/session";

export default function OrderPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const { showToast } = useToast();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [categories, setCategories] = useState<MenuCategoryView[]>([]);
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [splitIds, setSplitIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [pendingItem, setPendingItem] = useState<{
    id: string;
    quantity: number;
  } | null>(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmVoid, setConfirmVoid] = useState(false);

  async function reload(orderId: string): Promise<OrderView> {
    const result = await fetchOrder(orderId);
    setOrder(result.order);
    setGuestName(result.order.guestName ?? "");
    const menu = await fetchMenu(result.order.zoneId);
    setCategories(menu.categories);
    setCategoryId((current) => current || menu.categories[0]?.id || "");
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

  const visibleCategories = useMemo(() => {
    const query = search.trim().toLowerCase();
    return categories
      .filter((category) => !categoryId || category.id === categoryId || query)
      .map((category) => ({
        ...category,
        items: category.items.filter((item) =>
          query ? item.name.toLowerCase().includes(query) : true,
        ),
      }))
      .filter((category) => category.items.length > 0);
  }, [categories, categoryId, search]);

  if (!order) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-100">
        <p className="text-xl">{error || "Loading…"}</p>
      </main>
    );
  }

  const canCancel =
    order.status === "open" && order.items.every((item) => !item.sentToKitchen);
  const freeTables = tables.filter(
    (table) => table.status === "free" && table.id !== order.tableId,
  );
  const mergeTables = tables.filter(
    (table) => table.orderId && table.orderId !== order.id,
  );

  return (
    <main className="min-h-screen bg-stone-100 p-4 pb-36">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Order {order.orderNumber}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-lg text-stone-600">
            <StatusBadge status={order.status} />
            {order.roomNumber ? <span>Room {order.roomNumber}</span> : null}
          </div>
        </div>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push(order.tableId ? "/tables" : "/stall")}
        >
          Back
        </button>
      </div>

      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      {order.tableId ? (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <label className="flex-1 text-lg">
            Guest name
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={guestName}
              onChange={(event) => setGuestName(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="min-h-12 rounded-lg bg-white px-4 text-lg shadow disabled:opacity-60"
            disabled={busy}
            onClick={() => {
              void run(async () => {
                const result = await updateOrderGuestName(order.id, guestName);
                setOrder(result.order);
                showToast("Guest name saved");
              });
            }}
          >
            Save guest
          </button>
        </div>
      ) : null}

      <label className="mb-3 block text-lg">
        Search items
        <input
          className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-2">
        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            className={`min-h-12 shrink-0 rounded-lg px-4 text-lg ${
              category.id === categoryId && !search
                ? "bg-stone-900 text-white"
                : "bg-white shadow"
            }`}
            onClick={() => {
              setCategoryId(category.id);
              setSearch("");
            }}
          >
            {category.name}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section>
          {visibleCategories.length === 0 ? (
            <p className="text-lg text-stone-600">No items match this search.</p>
          ) : (
            visibleCategories.map((category) => (
              <div key={category.id} className="mb-4">
                <h2 className="mb-2 text-xl font-semibold">{category.name}</h2>
                <div className="grid grid-cols-2 gap-2">
                  {category.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={item.isSoldOut || busy}
                      className="min-h-20 rounded-lg bg-white p-3 text-left shadow disabled:bg-stone-300"
                      onClick={() => {
                        void run(async () => {
                          const result = await addOrderItem(order.id, {
                            menuItemId: item.id,
                            quantity: 1,
                            note: note || undefined,
                          });
                          setOrder(result.order);
                          setNote("");
                        });
                      }}
                    >
                      <span className="block text-lg font-medium">{item.name}</span>
                      <span>{formatRupees(item.pricePaise)}</span>
                      {item.isSoldOut ? (
                        <span className="block text-red-700">Sold out</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </section>

        <section className="rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Current order</h2>
          <label className="mb-3 block text-lg">
            Note for next item
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <label className="mb-3 block text-lg">
            Reason if reducing a sent item
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {order.items.length === 0 ? (
            <p className="text-lg text-stone-600">No items on this order yet.</p>
          ) : (
            <div className="space-y-3">
              {order.items.map((item) => (
                <div key={item.id} className="rounded-lg bg-stone-100 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex min-h-12 items-center gap-3 text-lg">
                      <input
                        type="checkbox"
                        className="h-6 w-6"
                        checked={splitIds.includes(item.id)}
                        onChange={() =>
                          setSplitIds((current) =>
                            current.includes(item.id)
                              ? current.filter((id) => id !== item.id)
                              : [...current, item.id],
                          )
                        }
                      />
                      {item.quantity} × {item.itemName}
                    </label>
                    <span>{formatRupees(item.quantity * item.unitPricePaise)}</span>
                  </div>
                  {item.note ? <p className="text-stone-600">{item.note}</p> : null}
                  {item.sentToKitchen ? (
                    <p className="text-sm uppercase text-stone-500">Sent</p>
                  ) : null}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      className="min-h-12 min-w-12 rounded-lg bg-white text-xl shadow"
                      disabled={busy}
                      onClick={() => {
                        void run(async () => {
                          const result = await updateOrderItem(order.id, item.id, {
                            quantity: item.quantity + 1,
                          });
                          setOrder(result.order);
                        });
                      }}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="min-h-12 min-w-12 rounded-lg bg-white text-xl shadow"
                      disabled={busy}
                      onClick={() => {
                        if (item.sentToKitchen) {
                          setPendingItem({
                            id: item.id,
                            quantity: item.quantity - 1,
                          });
                          return;
                        }
                        void run(async () => {
                          const result = await updateOrderItem(order.id, item.id, {
                            quantity: item.quantity - 1,
                            reason: reason || undefined,
                          });
                          setOrder(result.order);
                        });
                      }}
                    >
                      −
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              className="min-h-14 rounded-lg bg-stone-700 text-lg text-white disabled:bg-stone-400"
              disabled={busy}
              onClick={() => {
                void run(async () => {
                  const result = await serveOrder(order.id);
                  setOrder(result.order);
                  showToast("Order marked served");
                });
              }}
            >
              Mark served
            </button>
            {canCancel ? (
              <button
                type="button"
                className="min-h-14 rounded-lg bg-red-700 text-lg text-white"
                disabled={busy}
                onClick={() => setConfirmCancel(true)}
              >
                Cancel
              </button>
            ) : null}
            {order.items.some((item) => item.sentToKitchen) &&
            order.status !== "paid" &&
            order.status !== "void" ? (
              <button
                type="button"
                className="min-h-14 rounded-lg bg-red-700 text-lg text-white"
                disabled={busy}
                onClick={() => setConfirmVoid(true)}
              >
                Void order
              </button>
            ) : null}
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white text-lg shadow"
              disabled={busy}
              onClick={() => {
                void run(async () => {
                  if (splitIds.length === 0) {
                    throw new Error("Select items to split");
                  }
                  const result = await splitOrder(order.id, splitIds);
                  setSplitIds([]);
                  setOrder(result.order);
                });
              }}
            >
              Split selected
            </button>
          </div>

          {order.tableId ? (
            <div className="mt-4">
              <p className="mb-2 text-lg">Transfer to</p>
              <div className="flex flex-wrap gap-2">
                {freeTables.map((table) => (
                  <button
                    key={table.id}
                    type="button"
                    className="min-h-12 rounded-lg bg-stone-200 px-4"
                    disabled={busy}
                    onClick={() => {
                      void run(async () => {
                        const result = await transferOrder(order.id, table.id);
                        setOrder(result.order);
                        const tableList = await fetchTables(result.order.zoneId);
                        setTables(tableList.tables);
                      });
                    }}
                  >
                    {table.name}
                  </button>
                ))}
              </div>
              <p className="mb-2 mt-4 text-lg">Merge from</p>
              <div className="flex flex-wrap gap-2">
                {mergeTables.map((table) => (
                  <button
                    key={table.id}
                    type="button"
                    className="min-h-12 rounded-lg bg-stone-200 px-4"
                    disabled={busy}
                    onClick={() => {
                      void run(async () => {
                        if (!table.orderId) {
                          return;
                        }
                        const result = await mergeOrder(order.id, table.orderId);
                        setOrder(result.order);
                        const tableList = await fetchTables(result.order.zoneId);
                        setTables(tableList.tables);
                      });
                    }}
                  >
                    {table.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white p-3 shadow">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center">
          <p className="text-2xl font-semibold">
            Total {formatRupees(order.totals.totalPaise)}
          </p>
          <div className="flex flex-1 gap-2">
            <button
              type="button"
              className="min-h-14 flex-1 rounded-lg bg-stone-900 text-lg text-white disabled:bg-stone-400"
              disabled={busy}
              onClick={() => {
                void run(async () => {
                  const result = await sendOrder(order.id);
                  setOrder(result.order);
                  showToast("Sent to kitchen");
                });
              }}
            >
              Send
            </button>
            {order.stayId ? (
              <p className="flex-1 self-center text-stone-600">
                Room service posts to the stay folio when served.
              </p>
            ) : (
              <button
                type="button"
                className="min-h-14 flex-1 rounded-lg bg-emerald-800 text-lg text-white disabled:bg-stone-400"
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    const result = await generateBill(order.id);
                    router.push(`/bills/${result.bill.id}`);
                  });
                }}
              >
                Bill
              </button>
            )}
          </div>
        </div>
      </div>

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
        message="A manager PIN is required after this confirmation."
        confirmLabel="Continue"
        onCancel={() => setConfirmVoid(false)}
        onConfirm={() => {
          setConfirmVoid(false);
          setVoidOpen(true);
        }}
      />
      <ApprovalPinPopup
        open={pendingItem !== null || voidOpen}
        title="Manager approval"
        onCancel={() => {
          setPendingItem(null);
          setVoidOpen(false);
        }}
        onApprove={(approved) => {
          const item = pendingItem;
          const shouldVoid = voidOpen;
          setPendingItem(null);
          setVoidOpen(false);
          void run(async () => {
            if (item) {
              if (!reason) {
                throw new Error("Enter a reason");
              }
              const result = await updateOrderItem(order.id, item.id, {
                quantity: item.quantity,
                reason,
                ...approved,
              });
              setOrder(result.order);
            }
            if (shouldVoid) {
              if (!reason) {
                throw new Error("Enter a reason");
              }
              await voidOrder(order.id, { reason, ...approved });
              router.push(order.tableId ? "/tables" : "/stall");
            }
          });
        }}
      />
    </main>
  );
}
