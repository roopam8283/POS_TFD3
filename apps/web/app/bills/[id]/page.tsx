"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BillCheckout } from "../../../components/bill/BillCheckout";
import {
  canTakeOrders,
  fetchBill,
  fetchMe,
  type BillView,
} from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import { getSessionToken } from "../../../lib/session";

export default function BillPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [bill, setBill] = useState<BillView | null>(null);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");

  async function reload(): Promise<void> {
    const result = await fetchBill(params.id);
    setBill(result.bill);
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
        setRole(me.user.role);
        await reload();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }

    void boot();
  }, [params.id, router]);

  if (!bill) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas">
        <p className="text-xl">{error || "Loading…"}</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-4">
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          className="min-h-11 rounded-card border border-line bg-surface px-4 text-sm"
          onClick={() => router.push(`/orders/${bill.orderId}`)}
        >
          Back to order
        </button>
      </div>
      <BillCheckout
        bill={bill}
        role={role}
        onBill={setBill}
        onReload={reload}
      />
    </main>
  );
}
