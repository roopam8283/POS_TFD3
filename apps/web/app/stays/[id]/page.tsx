"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  addStayAdvance,
  addStayExtra,
  applyStayDiscount,
  canManageStays,
  canTakeStayPayment,
  changeStayDates,
  checkoutStay,
  creditStay,
  fetchMe,
  fetchStay,
  printStay,
  refundStay,
  updateStayGstin,
  type StayView,
} from "../../../lib/api";
import { ApprovalPinPopup } from "../../../components/ApprovalPinPopup";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { formatDisplayDate } from "../../../lib/dates";
import { gstinInput, isGstin, moneyInput } from "../../../lib/input";
import { formatRupees, rupeesToPaise } from "../../../lib/money";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

export default function StayFolioPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [stay, setStay] = useState<StayView | null>(null);
  const [error, setError] = useState("");
  const [canPay, setCanPay] = useState(false);
  const [advanceRupees, setAdvanceRupees] = useState("");
  const [extraName, setExtraName] = useState("");
  const [extraRupees, setExtraRupees] = useState("");
  const [discountRupees, setDiscountRupees] = useState("");
  const [checkoutDate, setCheckoutDate] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "card">("cash");
  const [refundRupees, setRefundRupees] = useState("");
  const [creditRupees, setCreditRupees] = useState("");
  const [approval, setApproval] = useState<
    "discount" | "dates" | "refund" | "credit" | null
  >(null);
  const [confirmCheckout, setConfirmCheckout] = useState(false);

  async function load(): Promise<void> {
    const result = await fetchStay(params.id);
    setStay(result.stay);
    setCheckoutDate(result.stay.expectedCheckOutDate);
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!canManageStays(me.user.role)) {
          router.replace("/menu");
          return;
        }
        setCanPay(canTakeStayPayment(me.user.role));
        await load();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [params.id, router]);

  async function run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
      setError("");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Action failed");
    }
  }

  if (!stay) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">
            Room {stay.roomNumber} · {stay.guestName}
          </h1>
          <p className="text-lg text-stone-600">
            {stay.status} · ID {stay.idType} ****{stay.idLastFour} · checkout{" "}
            {formatDisplayDate(stay.expectedCheckOutDate)}
          </p>
        </div>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/rooms")}
        >
          Board
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      {!stay.folioLocked ? (
        <div className="mb-4 flex gap-2">
          <input
            className="min-h-12 flex-1 rounded-lg border px-3 text-lg"
            placeholder="Company GSTIN (optional)"
            defaultValue={stay.guestGstin ?? ""}
            id="guest-gstin"
            maxLength={15}
            onChange={(event) => {
              event.target.value = gstinInput(event.target.value);
            }}
          />
          <button
            type="button"
            className="min-h-12 rounded-lg bg-white px-4 text-lg shadow"
            onClick={() => {
              const input = document.getElementById(
                "guest-gstin",
              ) as HTMLInputElement | null;
              const gstin = gstinInput(input?.value ?? "");
              if (!isGstin(gstin)) {
                setError("Enter a 15-character GSTIN");
                return;
              }
              void updateStayGstin(stay.id, gstin)
                .then((result) => setStay(result.stay))
                .catch((gstinError: unknown) => {
                  setError(
                    gstinError instanceof Error
                      ? gstinError.message
                      : "GSTIN save failed",
                  );
                });
            }}
          >
            Save GSTIN
          </button>
        </div>
      ) : stay.guestGstin ? (
        <p className="mb-4 text-lg">GSTIN {stay.guestGstin}</p>
      ) : null}

      <section className="mb-4 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-3 text-xl font-semibold">Folio</h2>
        {stay.lines
          .filter((line) => !line.removed)
          .map((line) => (
            <p key={line.id} className="text-lg">
              {line.kind.replace("_", " ")} · {line.quantity} × {line.description} ·{" "}
              {formatRupees(line.quantity * line.unitPricePaise)}
            </p>
          ))}
        <p className="mt-3 text-lg">Advance {formatRupees(stay.advancePaise)}</p>
        <p className="text-lg">Total {formatRupees(stay.totalPaise)}</p>
        <p className="text-2xl font-semibold">
          Remaining {formatRupees(stay.remainingPaise)}
        </p>
      </section>

      {stay.unpostedOrders.length > 0 ? (
        <section className="mb-4 rounded-lg bg-amber-100 p-4">
          <h2 className="mb-2 text-xl font-semibold">Unposted room service</h2>
          {stay.unpostedOrders.map((order) => (
            <p key={order.id} className="text-lg">
              Order {order.orderNumber} · {order.status}
            </p>
          ))}
        </section>
      ) : null}

      {!stay.folioLocked ? (
        <section className="mb-4 grid gap-3 rounded-lg bg-white p-4 shadow md:grid-cols-2">
          {canPay ? (
            <div>
              <input className="mb-2 min-h-12 w-full rounded-lg border px-3" inputMode="decimal" placeholder="Advance Rs" value={advanceRupees} onChange={(e) => setAdvanceRupees(moneyInput(e.target.value))} />
              <button
                type="button"
                className="min-h-12 w-full rounded-lg bg-accent text-on-accent"
                onClick={() => {
                  void run(async () => {
                    const amountPaise = rupeesToPaise(advanceRupees);
                    if (amountPaise === null) {
                      throw new Error("Enter an advance");
                    }
                    const result = await addStayAdvance(stay.id, {
                      amountPaise,
                      method: payMethod,
                    });
                    setStay(result.stay);
                  });
                }}
              >
                Take advance
              </button>
            </div>
          ) : null}
          <div>
            <input className="mb-2 min-h-12 w-full rounded-lg border px-3" placeholder="Extra description" value={extraName} onChange={(e) => setExtraName(e.target.value)} />
            <input className="mb-2 min-h-12 w-full rounded-lg border px-3" inputMode="decimal" placeholder="Extra Rs" value={extraRupees} onChange={(e) => setExtraRupees(moneyInput(e.target.value))} />
            <button
              type="button"
              className="min-h-12 w-full rounded-lg bg-white shadow"
              onClick={() => {
                void run(async () => {
                  const amountPaise = rupeesToPaise(extraRupees);
                  if (amountPaise === null) {
                    throw new Error("Enter an extra amount");
                  }
                  const result = await addStayExtra(stay.id, {
                    description: extraName,
                    amountPaise,
                    taxRateBps: stay.taxRateBps,
                  });
                  setStay(result.stay);
                });
              }}
            >
              Add extra
            </button>
          </div>
          <div>
            <input className="mb-2 min-h-12 w-full rounded-lg border px-3" inputMode="decimal" placeholder="Discount Rs" value={discountRupees} onChange={(e) => setDiscountRupees(moneyInput(e.target.value))} />
            <button type="button" className="min-h-12 w-full rounded-lg bg-white shadow" onClick={() => setApproval("discount")}>
              Discount
            </button>
          </div>
          <div>
            <input type="date" className="mb-2 min-h-12 w-full rounded-lg border px-3" value={checkoutDate} onChange={(e) => setCheckoutDate(e.target.value)} />
            <button type="button" className="min-h-12 w-full rounded-lg bg-white shadow" onClick={() => setApproval("dates")}>
              Change dates
            </button>
          </div>
        </section>
      ) : null}

      {!stay.folioLocked && canPay ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <select className="mb-2 min-h-12 w-full rounded-lg border px-3" value={payMethod} onChange={(e) => setPayMethod(e.target.value as "cash" | "upi" | "card")}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
          </select>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-emerald-800 text-lg text-white"
            onClick={() => setConfirmCheckout(true)}
          >
            Check out and print
          </button>
        </section>
      ) : null}

      {stay.folioLocked ? (
        <section className="mb-4 grid gap-3 rounded-lg bg-white p-4 shadow md:grid-cols-2">
          <button
            type="button"
            className="min-h-12 rounded-lg bg-white shadow"
            onClick={() => {
              void run(async () => {
                await printStay(stay.id);
              });
            }}
          >
            Print bill
          </button>
          {canPay ? (
            <>
              <div>
                <input className="mb-2 min-h-12 w-full rounded-lg border px-3" inputMode="decimal" placeholder="Refund Rs" value={refundRupees} onChange={(e) => setRefundRupees(moneyInput(e.target.value))} />
                <button type="button" className="min-h-12 w-full rounded-lg bg-white shadow" onClick={() => setApproval("refund")}>
                  Refund
                </button>
              </div>
              <div>
                <input className="mb-2 min-h-12 w-full rounded-lg border px-3" inputMode="decimal" placeholder="Credit note Rs" value={creditRupees} onChange={(e) => setCreditRupees(moneyInput(e.target.value))} />
                <button type="button" className="min-h-12 w-full rounded-lg bg-white shadow" onClick={() => setApproval("credit")}>
                  Credit note
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmCheckout}
        title="Check out this stay?"
        message="The remaining balance will be collected and the folio will lock."
        confirmLabel="Check out"
        destructive={false}
        onCancel={() => setConfirmCheckout(false)}
        onConfirm={() => {
          setConfirmCheckout(false);
          void run(async () => {
            const result = await checkoutStay(stay.id, {
              method: payMethod,
              amountPaise: stay.remainingPaise,
              tenderedPaise: stay.remainingPaise,
            });
            setStay(result.stay);
          });
        }}
      />
      <ApprovalPinPopup
        open={approval !== null}
        title="Manager approval"
        onCancel={() => setApproval(null)}
        onApprove={(approved) => {
          const current = approval;
          setApproval(null);
          void run(async () => {
            if (current === "discount") {
              const value = rupeesToPaise(discountRupees);
              if (value === null) {
                throw new Error("Enter a discount");
              }
              const result = await applyStayDiscount(stay.id, {
                type: "flat",
                value,
                reason: "Stay discount",
                ...approved,
              });
              setStay(result.stay);
            }
            if (current === "dates") {
              const result = await changeStayDates(stay.id, {
                expectedCheckOutDate: checkoutDate,
                reason: "Date change",
                ...approved,
              });
              setStay(result.stay);
            }
            if (current === "refund") {
              const amountPaise = rupeesToPaise(refundRupees);
              if (amountPaise === null) {
                throw new Error("Enter a refund");
              }
              const result = await refundStay(stay.id, {
                amountPaise,
                method: payMethod,
                reason: "Stay refund",
                ...approved,
              });
              setStay(result.stay);
            }
            if (current === "credit") {
              const amountPaise = rupeesToPaise(creditRupees);
              if (amountPaise === null) {
                throw new Error("Enter a credit note");
              }
              const result = await creditStay(stay.id, {
                amountPaise,
                reason: "Stay credit note",
                ...approved,
              });
              setStay(result.stay);
            }
          });
        }}
      />
    </main>
  );
}
