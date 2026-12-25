"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApprovalPinPopup } from "../../../components/ApprovalPinPopup";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { StatusBadge } from "../../../components/StatusBadge";
import { useToast } from "../../../components/Toast";
import {
  addPayment,
  applyDiscount,
  canTakeOrders,
  canTakePayment,
  closeBill,
  fetchBill,
  fetchMe,
  openCashDrawer,
  printBill,
  refundBill,
  reprintBill,
  type BillView,
} from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import { errorMessage } from "../../../lib/errors";
import { formatRupees, paiseToRupees, rupeesToPaise } from "../../../lib/money";
import { getSessionToken } from "../../../lib/session";

export default function BillPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const { showToast } = useToast();
  const [bill, setBill] = useState<BillView | null>(null);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [tendered, setTendered] = useState("");
  const [reference, setReference] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [changePaise, setChangePaise] = useState<number | null>(null);
  const [approval, setApproval] = useState<
    "discount" | "refund" | "reprint" | "drawer" | null
  >(null);
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [busy, setBusy] = useState(false);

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

  if (!bill) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas">
        <p className="text-xl">{error || "Loading…"}</p>
      </main>
    );
  }

  const paid = bill.status === "paid";
  const cashier = canTakePayment(role);

  return (
    <main className="min-h-screen bg-canvas p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Bill {bill.billNumber}</h1>
          <StatusBadge status={bill.status} />
        </div>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push(`/orders/${bill.orderId}`)}
        >
          Back
        </button>
      </div>

      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <section className="mb-4 rounded-lg bg-white p-4 shadow">
        {bill.items.map((item) => (
          <div key={item.id} className="flex justify-between py-2 text-lg">
            <span>
              {item.quantity} × {item.itemName}
            </span>
            <span>{formatRupees(item.quantity * item.unitPricePaise)}</span>
          </div>
        ))}
        <p className="mt-3 text-lg">Subtotal {formatRupees(bill.subtotalPaise)}</p>
        {bill.taxBreakup.map((line) => (
          <div key={line.taxRateBps} className="text-lg">
            <p>
              {line.partAName} {formatRupees(line.partAPaise)}
            </p>
            <p>
              {line.partBName} {formatRupees(line.partBPaise)}
            </p>
          </div>
        ))}
        <p className="text-lg">Discount {formatRupees(bill.discountPaise)}</p>
        <p className="text-lg">Rounding {formatRupees(bill.roundingPaise)}</p>
        <p className="mt-2 text-4xl font-semibold">
          Total {formatRupees(bill.totalPaise)}
        </p>
        <p className="text-lg">Remaining {formatRupees(bill.remainingPaise)}</p>
      </section>

      {!paid ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Discount</h2>
          <div className="mb-3 flex gap-2">
            <button
              type="button"
              className={`min-h-12 rounded-lg px-4 ${
                discountType === "flat" ? "bg-accent text-on-accent" : "bg-stone-200"
              }`}
              onClick={() => setDiscountType("flat")}
            >
              Flat ₹
            </button>
            <button
              type="button"
              className={`min-h-12 rounded-lg px-4 ${
                discountType === "percent"
                  ? "bg-accent text-on-accent"
                  : "bg-stone-200"
              }`}
              onClick={() => setDiscountType("percent")}
            >
              Percent
            </button>
          </div>
          <label className="mb-2 block text-lg">
            {discountType === "flat" ? "Amount in rupees" : "Percent"}
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={discountValue}
              onChange={(event) => setDiscountValue(event.target.value)}
            />
          </label>
          <label className="mb-2 block text-lg">
            Reason
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={discountReason}
              onChange={(event) => setDiscountReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-accent text-lg text-on-accent disabled:bg-stone-400"
            disabled={busy}
            onClick={() => setApproval("discount")}
          >
            Apply discount
          </button>
        </section>
      ) : null}

      {!paid && cashier ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Payment</h2>
          <label className="mb-2 block text-lg">
            Amount in rupees
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={payAmount}
              onChange={(event) => setPayAmount(event.target.value)}
            />
          </label>
          <label className="mb-2 block text-lg">
            Cash tendered in rupees
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={tendered}
              onChange={(event) => setTendered(event.target.value)}
            />
          </label>
          <label className="mb-2 block text-lg">
            UPI or card reference
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["cash", "upi", "card"] as const).map((method) => (
              <button
                key={method}
                type="button"
                className="min-h-14 rounded-lg bg-stone-900 text-lg uppercase text-white disabled:bg-stone-400"
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    const amountPaise = rupeesToPaise(
                      payAmount || paiseToRupees(bill.remainingPaise),
                    );
                    if (amountPaise === null) {
                      throw new Error("Enter a valid amount");
                    }
                    const tenderedPaise =
                      method === "cash" && tendered
                        ? rupeesToPaise(tendered)
                        : undefined;
                    if (method === "cash" && tendered && tenderedPaise === null) {
                      throw new Error("Enter a valid tendered amount");
                    }
                    const result = await addPayment(bill.id, {
                      method,
                      amountPaise,
                      tenderedPaise: tenderedPaise ?? undefined,
                      reference: reference || undefined,
                    });
                    setBill(result.bill);
                    const last = result.bill.payments.at(-1);
                    setChangePaise(last?.changePaise ?? null);
                    setPayAmount("");
                    setTendered("");
                    setReference("");
                    showToast("Payment recorded");
                  });
                }}
              >
                {method}
              </button>
            ))}
          </div>
          {changePaise !== null ? (
            <p className="mt-3 text-4xl font-semibold">Change {formatRupees(changePaise)}</p>
          ) : null}
          <button
            type="button"
            className="mt-3 min-h-14 w-full rounded-lg bg-emerald-800 text-lg text-white disabled:bg-stone-400"
            disabled={busy}
            onClick={() => {
              void run(async () => {
                const result = await closeBill(bill.id);
                setBill(result.bill);
                showToast("Bill closed");
              });
            }}
          >
            Close bill
          </button>
        </section>
      ) : null}

      {bill.payments.length > 0 ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Payments</h2>
          {bill.payments.map((payment) => (
            <p key={payment.id} className="text-lg">
              {payment.method} {formatRupees(payment.amountPaise)}
              {payment.changePaise
                ? ` · change ${formatRupees(payment.changePaise)}`
                : ""}
            </p>
          ))}
        </section>
      ) : null}

      {paid ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Refund</h2>
          <label className="mb-2 block text-lg">
            Amount in rupees
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={refundAmount}
              onChange={(event) => setRefundAmount(event.target.value)}
            />
          </label>
          <label className="mb-2 block text-lg">
            Reason
            <input
              className="mt-1 min-h-12 w-full rounded-lg border px-3 text-lg"
              value={refundReason}
              onChange={(event) => setRefundReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-red-700 text-lg text-white"
            disabled={busy}
            onClick={() => setConfirmRefund(true)}
          >
            Record refund
          </button>
        </section>
      ) : null}

      <button
        type="button"
        className="mb-2 min-h-14 w-full rounded-lg bg-white text-lg shadow disabled:opacity-60"
        disabled={busy}
        onClick={() => {
          void run(async () => {
            await printBill(bill.id);
            showToast("Bill sent to printer");
          });
        }}
      >
        Print bill
      </button>
      {paid ? (
        <button
          type="button"
          className="mb-2 min-h-14 w-full rounded-lg bg-white text-lg shadow"
          disabled={busy}
          onClick={() => setApproval("reprint")}
        >
          Reprint paid bill
        </button>
      ) : null}
      {cashier ? (
        <button
          type="button"
          className="min-h-14 w-full rounded-lg bg-white text-lg shadow"
          disabled={busy}
          onClick={() => setApproval("drawer")}
        >
          Open cash drawer
        </button>
      ) : null}
      <ConfirmDialog
        open={confirmRefund}
        title="Record this refund?"
        message="A manager PIN is required after this confirmation."
        confirmLabel="Continue"
        onCancel={() => setConfirmRefund(false)}
        onConfirm={() => {
          setConfirmRefund(false);
          setApproval("refund");
        }}
      />
      <ApprovalPinPopup
        open={approval !== null}
        title="Manager approval"
        onCancel={() => setApproval(null)}
        onApprove={(approved) => {
          const action = approval;
          setApproval(null);
          void run(async () => {
            if (action === "discount") {
              const value =
                discountType === "flat"
                  ? rupeesToPaise(discountValue)
                  : Number(discountValue);
              if (value === null || Number.isNaN(value)) {
                throw new Error("Enter a valid discount");
              }
              const result = await applyDiscount(bill.orderId, {
                type: discountType,
                value,
                reason: discountReason,
                ...approved,
              });
              if (result.bill) {
                setBill(result.bill);
              } else {
                await reload();
              }
              showToast("Discount applied");
            }
            if (action === "refund") {
              const amountPaise = rupeesToPaise(refundAmount);
              if (amountPaise === null) {
                throw new Error("Enter a valid refund amount");
              }
              const result = await refundBill(bill.id, {
                amountPaise,
                method: "cash",
                reason: refundReason,
                ...approved,
              });
              setBill(result.bill);
              showToast("Refund recorded");
            }
            if (action === "reprint") {
              await reprintBill(bill.id, {
                reason: "Paid bill reprint",
                ...approved,
              });
              showToast("Reprint queued");
            }
            if (action === "drawer") {
              await openCashDrawer({
                reason: "Manual cash drawer open",
                ...approved,
              });
              showToast("Cash drawer opened");
            }
          });
        }}
      />
    </main>
  );
}
