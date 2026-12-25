"use client";

import { useState } from "react";
import { ApprovalPinPopup } from "../ApprovalPinPopup";
import { ConfirmDialog } from "../ConfirmDialog";
import { StatusBadge } from "../StatusBadge";
import { useToast } from "../Toast";
import {
  addPayment,
  applyDiscount,
  canTakePayment,
  closeBill,
  openCashDrawer,
  printBill,
  refundBill,
  reprintBill,
  type BillView,
} from "../../lib/api";
import { errorMessage } from "../../lib/errors";
import { moneyInput, percentInput } from "../../lib/input";
import { formatRupees, paiseToRupees, rupeesToPaise } from "../../lib/money";

type BillCheckoutProps = {
  bill: BillView;
  role: string;
  onBill: (bill: BillView) => void;
  onReload: () => Promise<void>;
  onClose?: () => void;
  hideHeader?: boolean;
};

export function BillCheckout({
  bill,
  role,
  onBill,
  onReload,
  onClose,
  hideHeader = false,
}: BillCheckoutProps) {
  const { showToast } = useToast();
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

  const paid = bill.status === "paid";
  const cashier = canTakePayment(role);

  return (
    <div>
      {hideHeader ? (
        <div className="mb-3">
          <StatusBadge status={bill.status} />
        </div>
      ) : (
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold text-ink">Bill {bill.billNumber}</h2>
            <StatusBadge status={bill.status} />
          </div>
          {onClose ? (
            <button
              type="button"
              className="min-h-11 rounded-card border border-line bg-surface px-3 text-sm text-ink"
              onClick={onClose}
            >
              Back
            </button>
          ) : null}
        </div>
      )}

      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}

      <section className="mb-3 rounded-card bg-canvas p-3">
        {bill.items.map((item) => (
          <div key={item.id} className="flex justify-between py-1 text-sm">
            <span>
              {item.quantity} × {item.itemName}
            </span>
            <span>{formatRupees(item.quantity * item.unitPricePaise)}</span>
          </div>
        ))}
        <p className="mt-2 text-sm">Subtotal {formatRupees(bill.subtotalPaise)}</p>
        {bill.taxBreakup.map((line) => (
          <div key={line.taxRateBps} className="text-sm">
            <p>
              {line.partAName} {formatRupees(line.partAPaise)}
            </p>
            <p>
              {line.partBName} {formatRupees(line.partBPaise)}
            </p>
          </div>
        ))}
        <p className="text-sm">Discount {formatRupees(bill.discountPaise)}</p>
        <p className="text-sm">Rounding {formatRupees(bill.roundingPaise)}</p>
        <p className="mt-2 text-2xl font-semibold">
          Total {formatRupees(bill.totalPaise)}
        </p>
        <p className="text-sm">Remaining {formatRupees(bill.remainingPaise)}</p>
      </section>

      {!paid ? (
        <section className="mb-3 rounded-card border border-line p-3">
          <h3 className="mb-2 text-base font-semibold">Discount</h3>
          <div className="mb-2 flex gap-2">
            <button
              type="button"
              className={`min-h-11 rounded-card px-3 text-sm ${
                discountType === "flat" ? "bg-accent text-on-accent" : "bg-surface-2"
              }`}
              onClick={() => setDiscountType("flat")}
            >
              Flat ₹
            </button>
            <button
              type="button"
              className={`min-h-11 rounded-card px-3 text-sm ${
                discountType === "percent"
                  ? "bg-accent text-on-accent"
                  : "bg-surface-2"
              }`}
              onClick={() => setDiscountType("percent")}
            >
              Percent
            </button>
          </div>
          <label className="mb-2 block text-sm">
            {discountType === "flat" ? "Amount in rupees" : "Percent"}
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              inputMode="decimal"
              value={discountValue}
              onChange={(event) =>
                setDiscountValue(
                  discountType === "percent"
                    ? percentInput(event.target.value)
                    : moneyInput(event.target.value),
                )
              }
            />
          </label>
          <label className="mb-2 block text-sm">
            Reason
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              value={discountReason}
              onChange={(event) => setDiscountReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="min-h-11 w-full rounded-card bg-accent text-sm text-on-accent disabled:opacity-50"
            disabled={busy}
            onClick={() => setApproval("discount")}
          >
            Apply discount
          </button>
        </section>
      ) : null}

      {!paid && cashier ? (
        <section className="mb-3 rounded-card border border-line p-3">
          <h3 className="mb-2 text-base font-semibold">Payment</h3>
          <label className="mb-2 block text-sm">
            Amount in rupees
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              inputMode="decimal"
              value={payAmount}
              onChange={(event) => setPayAmount(moneyInput(event.target.value))}
            />
          </label>
          <label className="mb-2 block text-sm">
            Cash tendered in rupees
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              inputMode="decimal"
              value={tendered}
              onChange={(event) => setTendered(moneyInput(event.target.value))}
            />
          </label>
          <label className="mb-2 block text-sm">
            UPI or card reference
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["cash", "upi", "card"] as const).map((method) => (
              <button
                key={method}
                type="button"
                className="min-h-11 rounded-card bg-stone-900 text-sm uppercase text-white disabled:opacity-50"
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
                    onBill(result.bill);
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
            <p className="mt-2 text-xl font-semibold">
              Change {formatRupees(changePaise)}
            </p>
          ) : null}
          <button
            type="button"
            className="mt-2 min-h-11 w-full rounded-card bg-emerald-800 text-sm text-white disabled:opacity-50"
            disabled={busy}
            onClick={() => {
              void run(async () => {
                const result = await closeBill(bill.id);
                onBill(result.bill);
                showToast("Bill closed");
              });
            }}
          >
            Close bill
          </button>
        </section>
      ) : null}

      {bill.payments.length > 0 ? (
        <section className="mb-3 rounded-card border border-line p-3">
          <h3 className="mb-2 text-base font-semibold">Payments</h3>
          {bill.payments.map((payment) => (
            <p key={payment.id} className="text-sm">
              {payment.method} {formatRupees(payment.amountPaise)}
              {payment.changePaise
                ? ` · change ${formatRupees(payment.changePaise)}`
                : ""}
            </p>
          ))}
        </section>
      ) : null}

      {paid ? (
        <section className="mb-3 rounded-card border border-line p-3">
          <h3 className="mb-2 text-base font-semibold">Refund</h3>
          <label className="mb-2 block text-sm">
            Amount in rupees
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              inputMode="decimal"
              value={refundAmount}
              onChange={(event) => setRefundAmount(moneyInput(event.target.value))}
            />
          </label>
          <label className="mb-2 block text-sm">
            Reason
            <input
              className="mt-1 min-h-11 w-full rounded-card border border-line px-3 text-sm"
              value={refundReason}
              onChange={(event) => setRefundReason(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="min-h-11 w-full rounded-card bg-red-700 text-sm text-white"
            disabled={busy}
            onClick={() => setConfirmRefund(true)}
          >
            Record refund
          </button>
        </section>
      ) : null}

      <button
        type="button"
        className="mb-2 min-h-11 w-full rounded-card border border-line bg-surface text-sm disabled:opacity-50"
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
          className="mb-2 min-h-11 w-full rounded-card border border-line bg-surface text-sm"
          disabled={busy}
          onClick={() => setApproval("reprint")}
        >
          Reprint paid bill
        </button>
      ) : null}
      {cashier ? (
        <button
          type="button"
          className="min-h-11 w-full rounded-card border border-line bg-surface text-sm"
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
                onBill(result.bill);
              } else {
                await onReload();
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
              onBill(result.bill);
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
    </div>
  );
}
