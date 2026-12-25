"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "../../components/Toast";
import {
  canTakeStayPayment,
  closeShift,
  fetchCurrentShift,
  fetchMe,
  openShift,
  type ShiftView,
} from "../../lib/api";
import { handleBootFailure } from "../../lib/boot";
import { errorMessage } from "../../lib/errors";
import { moneyInput } from "../../lib/input";
import { formatRupees, rupeesToPaise } from "../../lib/money";
import { getSessionToken } from "../../lib/session";

export default function ShiftPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [shift, setShift] = useState<ShiftView | null>(null);
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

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
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
      }
    }
    void boot();
  }, [router]);

  if (loading) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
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
          <label className="mb-3 block text-lg">
            Opening cash in rupees
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              inputMode="decimal"
              value={opening}
              onChange={(event) => setOpening(moneyInput(event.target.value))}
            />
          </label>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-accent text-lg text-on-accent disabled:bg-stone-400"
            disabled={busy}
            onClick={() => {
              void (async () => {
                if (busy) {
                  return;
                }
                setBusy(true);
                try {
                  const paise = rupeesToPaise(opening);
                  if (paise === null) {
                    throw new Error("Enter opening cash");
                  }
                  await openShift(paise);
                  await reload();
                  setError("");
                  showToast("Shift opened");
                } catch (openError) {
                  setError(errorMessage(openError, "Open failed"));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            Open shift
          </button>
        </section>
      ) : (
        <section className="rounded-lg bg-white p-4 shadow">
          <p className="text-lg">Opening {formatRupees(shift.openingCashPaise)}</p>
          <p className="text-lg">
            Expected {formatRupees(shift.expectedCashPaise ?? 0)}
          </p>
          <label className="mb-3 mt-3 block text-lg">
            Counted cash in rupees
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              inputMode="decimal"
              value={counted}
              onChange={(event) => setCounted(moneyInput(event.target.value))}
            />
          </label>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-accent text-lg text-on-accent disabled:bg-stone-400"
            disabled={busy}
            onClick={() => {
              void (async () => {
                if (busy) {
                  return;
                }
                setBusy(true);
                try {
                  const paise = rupeesToPaise(counted);
                  if (paise === null) {
                    throw new Error("Enter counted cash");
                  }
                  const result = await closeShift(shift.id, paise);
                  setShift(null);
                  setError("");
                  showToast(
                    `Shift closed. Difference ${formatRupees(result.shift.differencePaise ?? 0)}`,
                  );
                } catch (closeError) {
                  setError(errorMessage(closeError, "Close failed"));
                } finally {
                  setBusy(false);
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
