"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchBookingReport,
  fetchMe,
  isManagerRole,
  type BookingView,
} from "../../../lib/api";
import { formatRupees } from "../../../lib/money";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

export default function BookingReportPage() {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [bookings, setBookings] = useState<BookingView[]>([]);
  const [advance, setAdvance] = useState(0);
  const [balance, setBalance] = useState(0);
  const [error, setError] = useState("");

  async function load(): Promise<void> {
    const result = await fetchBookingReport(from, to);
    setBookings(result.bookings);
    setAdvance(result.advanceReceivedPaise);
    setBalance(result.balanceOutstandingPaise);
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!isManagerRole(me.user.role)) {
          router.replace("/bookings");
          return;
        }
        await load();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Booking report</h1>
        <button type="button" className="min-h-14 rounded-lg bg-white px-6 shadow" onClick={() => router.push("/manager/menu")}>
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <div className="mb-6 flex flex-wrap gap-3">
        <input type="date" className="min-h-12 rounded-lg border px-3" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className="min-h-12 rounded-lg border px-3" value={to} onChange={(e) => setTo(e.target.value)} />
        <button type="button" className="min-h-12 rounded-lg bg-stone-900 px-4 text-white" onClick={() => { void load().catch((loadError: unknown) => { setError(loadError instanceof Error ? loadError.message : "Could not load report"); }); }}>
          Run report
        </button>
      </div>
      <p className="mb-2 text-lg">Advance received {formatRupees(advance)}</p>
      <p className="mb-6 text-lg">Balance outstanding {formatRupees(balance)}</p>
      {bookings.map((booking) => (
        <p key={booking.id} className="mb-2 rounded-lg bg-white p-4 shadow">
          {booking.customerName} · {booking.status} · advance {formatRupees(booking.advancePaise)} · balance {formatRupees(booking.balancePaise)}
        </p>
      ))}
    </main>
  );
}
