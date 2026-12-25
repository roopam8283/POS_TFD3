"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  addBookingNote,
  addBookingPayment,
  addOrderItem,
  cancelBooking,
  canManageBookings,
  canTakePayment,
  confirmBooking,
  fetchBooking,
  fetchMe,
  fetchMenu,
  fetchZones,
  generateBill,
  openBookingEventOrder,
  printBookingReceipt,
  printBookingSheet,
  refundBookingAdvance,
  updateBooking,
  updateBookingGuests,
  type BookingView,
  type MenuItemView,
} from "../../../lib/api";
import { integerInput, moneyInput } from "../../../lib/input";
import { formatRupees, paiseToRupees, rupeesToPaise } from "../../../lib/money";
import { ApprovalPinPopup } from "../../../components/ApprovalPinPopup";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { StatusBadge } from "../../../components/StatusBadge";
import { formatDisplayDateTime } from "../../../lib/dates";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

export default function BookingDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [note, setNote] = useState("");
  const [payRupees, setPayRupees] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "card">("cash");
  const [guests, setGuests] = useState("");
  const [priceRupees, setPriceRupees] = useState("");
  const [extras, setExtras] = useState<MenuItemView[]>([]);
  const [error, setError] = useState("");
  const [canPay, setCanPay] = useState(false);
  const [approval, setApproval] = useState<"price" | "guests" | "refund" | null>(null);
  const [refundPaymentId, setRefundPaymentId] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRefund, setConfirmRefund] = useState(false);

  async function load(): Promise<void> {
    const result = await fetchBooking(params.id);
    setBooking(result.booking);
    setGuests(String(result.booking.guestCount));
    setPriceRupees(paiseToRupees(result.booking.packagePerPlatePaise));
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!canManageBookings(me.user.role)) {
          router.replace("/menu");
          return;
        }
        setCanPay(canTakePayment(me.user.role));
        await load();
        const zones = await fetchZones();
        const banquet = zones.zones.find((zone) => zone.code === "banquet");
        if (banquet) {
          const menu = await fetchMenu(banquet.id);
          setExtras(menu.categories.flatMap((category) => category.items));
        }
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [params.id, router]);

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      await load();
      setError("");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Request failed");
    }
  }

  if (!booking) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">{booking.customerName}</h1>
        <button type="button" className="min-h-14 rounded-lg bg-white px-6 shadow" onClick={() => router.push("/bookings")}>
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <section className="mb-6 rounded-lg bg-white p-4 shadow">
        <p className="flex flex-wrap items-center gap-2 text-lg">{booking.eventType} · {booking.hallName} <StatusBadge status={booking.status} /></p>
        <p>{booking.customerPhone}</p>
        <p>{formatDisplayDateTime(booking.startsAt)} to {formatDisplayDateTime(booking.endsAt)}</p>
        <p>Guests {booking.guestCount} · package {formatRupees(booking.packagePerPlatePaise)}</p>
        <p>Advance {formatRupees(booking.advancePaise)} · balance {formatRupees(booking.balancePaise)}</p>
        {booking.specialRequests ? <p>Special: {booking.specialRequests}</p> : null}
      </section>

      <div className="mb-6 flex flex-wrap gap-3">
        {booking.status === "enquiry" ? (
          <button type="button" className="min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => { void run(() => confirmBooking(booking.id)); }}>
            Confirm
          </button>
        ) : null}
        {booking.status !== "cancelled" && booking.status !== "completed" ? (
          <button type="button" className="min-h-12 rounded-lg bg-red-700 px-4 text-white" onClick={() => setConfirmCancel(true)}>
            Cancel
          </button>
        ) : null}
        <button type="button" className="min-h-12 rounded-lg bg-white px-4 shadow" onClick={() => { void run(() => printBookingSheet(booking.id)); }}>
          Print event sheet
        </button>
        <button type="button" className="min-h-12 rounded-lg bg-white px-4 shadow" onClick={() => { void run(() => printBookingReceipt(booking.id)); }}>
          Print receipt
        </button>
      </div>

      <section className="mb-6 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-3 text-2xl font-semibold">Notes</h2>
        {booking.noteHistory.map((row) => (
          <p key={row.id} className="mb-2">{row.author.name} · {formatDisplayDateTime(row.createdAt)}: {row.body}</p>
        ))}
        <div className="mt-3 flex gap-3">
          <input className="min-h-12 flex-1 rounded-lg border px-3" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => { void run(async () => { await addBookingNote(booking.id, note); setNote(""); }); }}>
            Add note
          </button>
        </div>
      </section>

      {canPay && booking.status !== "cancelled" ? (
        <section className="mb-6 rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-2xl font-semibold">Advance / part payment</h2>
          {booking.payments.map((payment) => (
            <div key={payment.id} className="mb-2 flex justify-between">
              <p>{payment.method} {formatRupees(payment.amountPaise)}</p>
              {booking.status === "cancelled" ? null : (
                <button type="button" className="min-h-12 rounded-lg bg-red-700 px-4 text-white" onClick={() => { setRefundPaymentId(payment.id); setConfirmRefund(true); }}>
                  Refund
                </button>
              )}
            </div>
          ))}
          <div className="mt-3 flex flex-wrap gap-3">
            <input className="min-h-12 rounded-lg border px-3" inputMode="decimal" placeholder="Amount rupees" value={payRupees} onChange={(e) => setPayRupees(moneyInput(e.target.value))} />
            <select className="min-h-12 rounded-lg border px-3" value={payMethod} onChange={(e) => setPayMethod(e.target.value as "cash" | "upi" | "card")}>
              <option value="cash">cash</option>
              <option value="upi">upi</option>
              <option value="card">card</option>
            </select>
            <button type="button" className="min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => {
              const amountPaise = rupeesToPaise(payRupees);
              if (amountPaise === null) { setError("Enter a payment amount."); return; }
              void run(() => addBookingPayment(booking.id, { amountPaise, method: payMethod }));
            }}>
              Record payment
            </button>
          </div>
        </section>
      ) : null}

      {booking.status === "cancelled" && canPay
        ? booking.payments.map((payment) => (
            <button key={payment.id} type="button" className="mb-2 mr-2 min-h-12 rounded-lg bg-red-700 px-4 text-white" onClick={() => { setRefundPaymentId(payment.id); setConfirmRefund(true); }}>
              Refund {payment.method} {formatRupees(payment.amountPaise)}
            </button>
          ))
        : null}

      <section className="mb-6 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-3 text-2xl font-semibold">Confirmed edits</h2>
        <div className="flex flex-wrap gap-3">
          <input className="min-h-12 rounded-lg border px-3" inputMode="decimal" value={priceRupees} onChange={(e) => setPriceRupees(moneyInput(e.target.value))} />
          <button type="button" className="min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => {
            if (booking.status === "confirmed") { setApproval("price"); return; }
            const packagePerPlatePaise = rupeesToPaise(priceRupees);
            if (packagePerPlatePaise === null) { setError("Enter a package price."); return; }
            void run(() => updateBooking(booking.id, { packagePerPlatePaise }));
          }}>
            Save price
          </button>
          <input className="min-h-12 rounded-lg border px-3" inputMode="numeric" value={guests} onChange={(e) => setGuests(integerInput(e.target.value, 4))} />
          <button type="button" className="min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => {
            if (booking.status === "confirmed") { setApproval("guests"); return; }
            void run(() => updateBookingGuests(booking.id, { guestCount: Number(guests) }));
          }}>
            Save guests
          </button>
        </div>
      </section>

      {booking.status === "confirmed" && canPay ? (
        <section className="rounded-lg bg-white p-4 shadow">
          <h2 className="mb-3 text-2xl font-semibold">Event day</h2>
          <button type="button" className="mb-3 min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => { void run(() => openBookingEventOrder(booking.id)); }}>
            Open event order
          </button>
          {booking.orderId
            ? extras.filter((item) => item.name !== "Banquet package").map((item) => (
                <button key={item.id} type="button" className="mb-2 mr-2 min-h-12 rounded-lg bg-stone-200 px-4" onClick={() => { void run(() => addOrderItem(booking.orderId!, { menuItemId: item.id, quantity: 1 })); }}>
                  Add {item.name}
                </button>
              ))
            : null}
          {booking.orderId ? (
            <button type="button" className="mt-3 min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => {
              void run(async () => {
                const billed = await generateBill(booking.orderId!);
                router.push(`/bills/${billed.bill.id}`);
              });
            }}>
              Generate bill
            </button>
          ) : null}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this booking?"
        message="The booking will be marked cancelled."
        confirmLabel="Cancel booking"
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void run(() => cancelBooking(booking.id, "Cancelled from booking screen"));
        }}
      />
      <ConfirmDialog
        open={confirmRefund}
        title="Refund this payment?"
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
          const current = approval;
          setApproval(null);
          if (current === "price") {
            const packagePerPlatePaise = rupeesToPaise(priceRupees);
            if (packagePerPlatePaise === null) { setError("Enter a package price."); return; }
            void run(() => updateBooking(booking.id, { packagePerPlatePaise, reason: "Price change", ...approved }));
          }
          if (current === "guests") {
            void run(() => updateBookingGuests(booking.id, { guestCount: Number(guests), reason: "Guest count change", ...approved }));
          }
          if (current === "refund") {
            const payment = booking.payments.find((row) => row.id === refundPaymentId);
            if (!payment) return;
            void run(() => refundBookingAdvance(booking.id, { bookingPaymentId: payment.id, amountPaise: payment.amountPaise, reason: "Cancelled booking", ...approved }));
          }
        }}
      />
    </main>
  );
}
