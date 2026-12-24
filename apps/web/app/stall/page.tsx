"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StatusBadge } from "../../components/StatusBadge";
import {
  canTakeOrders,
  createOrder,
  fetchMe,
  fetchOrders,
  fetchZones,
  logout,
  type OrderView,
} from "../../lib/api";
import { handleBootFailure } from "../../lib/boot";
import { errorMessage } from "../../lib/errors";
import { formatRupees } from "../../lib/money";
import { clearSessionToken, getSessionToken } from "../../lib/session";

export default function StallPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [zoneId, setZoneId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function loadOrders(stallZoneId: string): Promise<void> {
    const result = await fetchOrders(stallZoneId);
    setOrders(result.orders);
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
        const zones = await fetchZones();
        const stall = zones.zones.find((zone) => zone.code === "outdoor_stall");
        if (!stall) {
          setError("Stall zone is missing");
          return;
        }
        setZoneId(stall.id);
        await loadOrders(stall.id);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
      }
    }

    void boot();
  }, [router]);

  async function startOrder(): Promise<void> {
    if (busy || !zoneId) {
      return;
    }
    setBusy(true);
    try {
      const created = await createOrder({ zoneId });
      router.push(`/orders/${created.order.id}`);
    } catch (startError) {
      setError(errorMessage(startError, "Could not start order"));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await logout();
    } catch {
      // Local logout still proceeds if the server session is already gone.
    }
    clearSessionToken();
    router.replace("/");
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-stone-100 p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-100 p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-semibold">Stall counter</h1>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/tables")}
          >
            Tables
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-stone-900 px-6 text-lg text-white"
            onClick={() => {
              void handleLogout();
            }}
          >
            Logout
          </button>
        </div>
      </div>

      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <button
        type="button"
        className="mb-6 min-h-16 w-full rounded-lg bg-stone-900 text-xl text-white disabled:bg-stone-400"
        disabled={busy}
        onClick={() => {
          void startOrder();
        }}
      >
        {busy ? "Starting…" : "New stall order"}
      </button>

      {orders.length === 0 ? (
        <p className="text-lg text-stone-600">No open stall orders.</p>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <button
              key={order.id}
              type="button"
              className="flex min-h-20 w-full items-center justify-between gap-3 rounded-lg bg-white p-4 text-left shadow"
              onClick={() => router.push(`/orders/${order.id}`)}
            >
              <span className="text-xl">Order {order.orderNumber}</span>
              <span className="flex items-center gap-3 text-lg">
                <StatusBadge status={order.status} />
                {formatRupees(order.totals.totalPaise)}
              </span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
