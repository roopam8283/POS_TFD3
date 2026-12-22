"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  addPayment,
  applyDiscount,
  canTakeOrders,
  canTakePayment,
  closeBill,
  fetchBill,
  fetchFailedPrintCount,
  fetchMe,
  openCashDrawer,
  printBill,
  refundBill,
  reprintBill,
  type BillView,
} from "../../../lib/api";
import { ApprovalPinPopup } from "../../../components/ApprovalPinPopup";
import { paiseToRupees, rupeesToPaise } from "../../../lib/money";
import { clearSessionToken, getSessionToken } from "../../../lib/session";

export default function BillPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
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
  const [failedPrints, setFailedPrints] = useState(0);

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
        const failed = await fetchFailedPrintCount();
        setFailedPrints(failed.failedCount);
      } catch {
        clearSessionToken();
        router.replace("/");
      }
    }

    void boot();
  }, [params.id, router]);

  async function run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
      setError("");
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : "Action failed",
      );
    }
  }

  if (!bill) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-100">
        <p className="text-xl">Loading…</p>
      </main>
    );
  }

  const paid = bill.status === "paid";
  const cashier = canTakePayment(role);

  return (
    <main className="min-h-screen bg-stone-100 p-4">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold">Bill {bill.billNumber}</h1>
          <p className="text-lg text-stone-600">{bill.status}</p>
        </div>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push(`/orders/${bill.orderId}`)}
        >
          Back
        </button>
      </div>

      {failedPrints > 0 ? (
        <p className="mb-4 rounded-lg bg-red-700 p-4 text-lg text-white">
          {failedPrints} print job{failedPrints === 1 ? "" : "s"} failed
        </p>
      ) : null}
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <section className="mb-4 rounded-lg bg-white p-4 shadow">
        {bill.items.map((item) => (
          <div key={item.id} className="flex justify-between py-2 text-lg">
            <span>
              {item.quantity} × {item.itemName}
            </span>
            <span>₹{paiseToRupees(item.quantity * item.unitPricePaise)}</span>
          </div>
        ))}
        <p className="mt-3 text-lg">Subtotal ₹{paiseToRupees(bill.subtotalPaise)}</p>
        {bill.taxBreakup.map((line) => (
          <div key={line.taxRateBps} className="text-lg">
            <p>
              {line.partAName} ₹{paiseToRupees(line.partAPaise)}
            </p>
            <p>
              {line.partBName} ₹{paiseToRupees(line.partBPaise)}
            </p>
          </div>
        ))}
        <p className="text-lg">Discount ₹{paiseToRupees(bill.discountPaise)}</p>
        <p className="text-lg">Rounding ₹{paiseToRupees(bill.roundingPaise)}</p>
        <p className="mt-2 text-2xl font-semibold">
          Total ₹{paiseToRupees(bill.totalPaise)}
        </p>
        <p className="text-lg">
          Remaining ₹{paiseToRupees(bill.remainingPaise)}
        </p>
      </section>

      {!paid ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Discount</h2>
          <div className="mb-3 flex gap-2">
            <button
              type="button"
              className={`min-h-12 rounded-lg px-4 ${
                discountType === "flat" ? "bg-stone-900 text-white" : "bg-stone-200"
              }`}
              onClick={() => setDiscountType("flat")}
            >
              Flat ₹
            </button>
            <button
              type="button"
              className={`min-h-12 rounded-lg px-4 ${
                discountType === "percent"
                  ? "bg-stone-900 text-white"
                  : "bg-stone-200"
              }`}
              onClick={() => setDiscountType("percent")}
            >
              Percent
            </button>
          </div>
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder={discountType === "flat" ? "Amount in rupees" : "Percent"}
            value={discountValue}
            onChange={(event) => setDiscountValue(event.target.value)}
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Reason"
            value={discountReason}
            onChange={(event) => setDiscountReason(event.target.value)}
          />
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-stone-900 text-lg text-white"
            onClick={() => setApproval("discount")}
          >
            Apply discount
          </button>
        </section>
      ) : null}

      {!paid && cashier ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Payment</h2>
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Amount in rupees"
            value={payAmount}
            onChange={(event) => setPayAmount(event.target.value)}
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Cash tendered in rupees"
            value={tendered}
            onChange={(event) => setTendered(event.target.value)}
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="UPI or card reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
          <div className="grid grid-cols-3 gap-2">
            {(["cash", "upi", "card"] as const).map((method) => (
              <button
                key={method}
                type="button"
                className="min-h-14 rounded-lg bg-stone-900 text-lg uppercase text-white"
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
                  });
                }}
              >
                {method}
              </button>
            ))}
          </div>
          {changePaise !== null ? (
            <p className="mt-3 text-xl">Change ₹{paiseToRupees(changePaise)}</p>
          ) : null}
          <button
            type="button"
            className="mt-3 min-h-14 w-full rounded-lg bg-emerald-800 text-lg text-white"
            onClick={() => {
              void run(async () => {
                const result = await closeBill(bill.id);
                setBill(result.bill);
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
              {payment.method} ₹{paiseToRupees(payment.amountPaise)}
              {payment.changePaise
                ? ` · change ₹${paiseToRupees(payment.changePaise)}`
                : ""}
            </p>
          ))}
        </section>
      ) : null}

      {paid ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-xl font-semibold">Refund</h2>
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Amount in rupees"
            value={refundAmount}
            onChange={(event) => setRefundAmount(event.target.value)}
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
            placeholder="Reason"
            value={refundReason}
            onChange={(event) => setRefundReason(event.target.value)}
          />
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-stone-900 text-lg text-white"
            onClick={() => setApproval("refund")}
          >
            Record refund
          </button>
        </section>
      ) : null}

      <button
        type="button"
        className="mb-2 min-h-14 w-full rounded-lg bg-white text-lg shadow"
        onClick={() => {
          void run(async () => {
            await printBill(bill.id);
          });
        }}
      >
        Print bill
      </button>
      {paid ? (
        <button
          type="button"
          className="mb-2 min-h-14 w-full rounded-lg bg-white text-lg shadow"
          onClick={() => setApproval("reprint")}
        >
          Reprint paid bill
        </button>
      ) : null}
      {cashier ? (
        <button
          type="button"
          className="min-h-14 w-full rounded-lg bg-white text-lg shadow"
          onClick={() => setApproval("drawer")}
        >
          Open cash drawer
        </button>
      ) : null}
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
            }
            if (action === "reprint") {
              await reprintBill(bill.id, {
                reason: "Paid bill reprint",
                ...approved,
              });
            }
            if (action === "drawer") {
              await openCashDrawer({
                reason: "Manual cash drawer open",
                ...approved,
              });
            }
          });
        }}
      />
    </main>
  );
}
