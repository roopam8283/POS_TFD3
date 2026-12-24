"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  canTakeStayPayment,
  closeShift,
  fetchCurrentShift,
  fetchMe,
  openShift,
  type ShiftView,
} from "../../lib/api";
import { paiseToRupees, rupeesToPaise } from "../../lib/money";
import { clearSessionToken, getSessionToken } from "../../lib/session";

export default function ShiftPage() {
  const router = useRouter();
  const [shift, setShift] = useState<ShiftView | null>(null);
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [error, setError] = useState("");

  async function reload(): Promise<void> {
    const result = await fetchCurrentShift();
    setShift(result.shift);
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!canTakeStayPayment(me.user.role)) {
          router.replace("/tables");
          return;
        }
        await reload();
      } catch {
        clearSessionToken();
        router.replace("/");
      }
    }
    void boot();
  }, [router]);

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Cashier shift</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/rooms")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      {!shift ? (
        <section className="rounded-lg bg-white p-4 shadow">
          <input
            className="mb-3 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Opening cash in rupees"
            value={opening}
            onChange={(event) => setOpening(event.target.value)}
          />
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-stone-900 text-lg text-white"
            onClick={() => {
              void (async () => {
                try {
                  const paise = rupeesToPaise(opening);
                  if (paise === null) {
                    throw new Error("Enter opening cash");
                  }
                  await openShift(paise);
                  await reload();
                  setError("");
                } catch (openError) {
                  setError(
                    openError instanceof Error ? openError.message : "Open failed",
                  );
                }
              })();
            }}
          >
            Open shift
          </button>
        </section>
      ) : (
        <section className="rounded-lg bg-white p-4 shadow">
          <p className="text-lg">
            Opening ₹{paiseToRupees(shift.openingCashPaise)}
          </p>
          <p className="text-lg">
            Expected ₹{paiseToRupees(shift.expectedCashPaise ?? 0)}
          </p>
          <input
            className="mb-3 mt-3 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Counted cash in rupees"
            value={counted}
            onChange={(event) => setCounted(event.target.value)}
          />
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-stone-900 text-lg text-white"
            onClick={() => {
              void (async () => {
                try {
                  const paise = rupeesToPaise(counted);
                  if (paise === null) {
                    throw new Error("Enter counted cash");
                  }
                  const result = await closeShift(shift.id, paise);
                  setShift(null);
                  setError(
                    `Shift closed. Difference ₹${paiseToRupees(result.shift.differencePaise ?? 0)}`,
                  );
                } catch (closeError) {
                  setError(
                    closeError instanceof Error
                      ? closeError.message
                      : "Close failed",
                  );
                }
              })();
            }}
          >
            Close shift
          </button>
        </section>
      )}
    </main>
  );
}
