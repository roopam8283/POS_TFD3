"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  canManageBookings,
  createBooking,
  fetchBookingCalendar,
  fetchBookings,
  fetchMe,
  fetchTables,
  fetchZones,
  isManagerRole,
  logout,
  type BookingView,
  type FloorTable,
} from "../../lib/api";
import { formatDisplayDate, formatDisplayDateTime } from "../../lib/dates";
import { integerInput, isPhoneNumber, moneyInput, phoneInput } from "../../lib/input";
import { rupeesToPaise } from "../../lib/money";
import { StatusBadge } from "../../components/StatusBadge";
import { clearSessionToken, getSessionToken } from "../../lib/session";
import { handleBootFailure } from "../../lib/boot";

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function monthRange(base: Date): { from: string; to: string } {
  const from = new Date(Date.UTC(base.getFullYear(), base.getMonth(), 1));
  const to = new Date(Date.UTC(base.getFullYear(), base.getMonth() + 1, 0));
  return { from: isoDate(from), to: isoDate(to) };
}

export default function BookingsPage() {
  const router = useRouter();
  const [bookings, setBookings] = useState<BookingView[]>([]);
  const [halls, setHalls] = useState<FloorTable[]>([]);
  const [view, setView] = useState<"list" | "day" | "month">("list");
  const [day, setDay] = useState(isoDate(new Date()));
  const [month, setMonth] = useState(isoDate(new Date()).slice(0, 7));
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [isManager, setIsManager] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [eventType, setEventType] = useState("Wedding");
  const [tableId, setTableId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [guestCount, setGuestCount] = useState("100");
  const [packageRupees, setPackageRupees] = useState("800");
  const [notes, setNotes] = useState("");

  async function loadList(): Promise<void> {
    if (view === "list") {
      const result = await fetchBookings();
      setBookings(result.bookings);
      return;
    }
    if (view === "day") {
      const result = await fetchBookingCalendar(day, day);
      setBookings(result.bookings);
      return;
    }
    const [year, monthNumber] = month.split("-").map(Number);
    const range = monthRange(new Date(year, monthNumber - 1, 1));
    const result = await fetchBookingCalendar(range.from, range.to);
    setBookings(result.bookings);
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
        setIsManager(isManagerRole(me.user.role));
        const zones = await fetchZones();
        const banquet = zones.zones.find((zone) => zone.code === "banquet");
        if (banquet) {
          const tables = await fetchTables(banquet.id);
          setHalls(tables.tables);
          setTableId(tables.tables[0]?.id ?? "");
        }
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    void loadList().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Could not load bookings");
    });
  }, [ready, view, day, month]);

  const grouped = useMemo(() => {
    const map = new Map<string, BookingView[]>();
    for (const booking of bookings) {
      const key = booking.startsAt.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), booking]);
    }
    return [...map.entries()];
  }, [bookings]);

  async function handleCreate(): Promise<void> {
    const guests = Number(guestCount);
    const packagePerPlatePaise = rupeesToPaise(packageRupees);
    if (
      !customerName.trim() ||
      !isPhoneNumber(customerPhone) ||
      !tableId ||
      !startsAt ||
      !endsAt ||
      !Number.isInteger(guests) ||
      packagePerPlatePaise === null
    ) {
      setError("Fill customer, a 10-digit phone, hall, times, guests, and package price.");
      return;
    }
    try {
      const created = await createBooking({
        tableId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        eventType: eventType.trim(),
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        guestCount: guests,
        packagePerPlatePaise,
        notes: notes.trim() || undefined,
      });
      router.push(`/bookings/${created.booking.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Save failed");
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

  if (!ready) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-semibold">Banquet bookings</h1>
        <div className="flex flex-wrap gap-3">
          {isManager ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/manager/menu")}
            >
              Menu
            </button>
          ) : null}
          <button
            type="button"
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
            onClick={() => {
              void handleLogout();
            }}
          >
            Logout
          </button>
        </div>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <div className="mb-6 flex flex-wrap gap-3">
        {(["list", "day", "month"] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={`min-h-12 rounded-lg px-4 text-lg ${
              view === item ? "bg-accent text-on-accent" : "bg-white shadow"
            }`}
            onClick={() => setView(item)}
          >
            {item}
          </button>
        ))}
        {view === "day" ? (
          <input
            type="date"
            className="min-h-12 rounded-lg border px-3"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        ) : null}
        {view === "month" ? (
          <input
            type="month"
            className="min-h-12 rounded-lg border px-3"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          />
        ) : null}
      </div>

      <section className="mb-8 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">New enquiry</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-lg">Customer name<input className="mt-1 min-h-14 w-full rounded-lg border px-4" value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></label>
          <label className="text-lg">Phone<input className="mt-1 min-h-14 w-full rounded-lg border px-4" inputMode="numeric" maxLength={10} pattern="[0-9]*" value={customerPhone} onChange={(e) => setCustomerPhone(phoneInput(e.target.value))} /></label>
          <label className="text-lg">Event type<input className="mt-1 min-h-14 w-full rounded-lg border px-4" value={eventType} onChange={(e) => setEventType(e.target.value)} /></label>
          <label className="text-lg">Hall<select className="mt-1 min-h-14 w-full rounded-lg border px-4" value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {halls.map((hall) => (
              <option key={hall.id} value={hall.id}>{hall.name}</option>
            ))}
          </select></label>
          <label className="text-lg">Starts<input type="datetime-local" className="mt-1 min-h-14 w-full rounded-lg border px-4" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
          <label className="text-lg">Ends<input type="datetime-local" className="mt-1 min-h-14 w-full rounded-lg border px-4" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
          <label className="text-lg">Guests<input className="mt-1 min-h-14 w-full rounded-lg border px-4" inputMode="numeric" value={guestCount} onChange={(e) => setGuestCount(integerInput(e.target.value, 4))} /></label>
          <label className="text-lg">Package rupees<input className="mt-1 min-h-14 w-full rounded-lg border px-4" inputMode="decimal" value={packageRupees} onChange={(e) => setPackageRupees(moneyInput(e.target.value))} /></label>
          <label className="text-lg">Notes<input className="mt-1 min-h-14 w-full rounded-lg border px-4" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </div>
        <button type="button" className="mt-4 min-h-14 rounded-lg bg-accent px-6 text-on-accent" onClick={() => { void handleCreate(); }}>
          Save enquiry
        </button>
      </section>

      {bookings.length === 0 ? (
        <p className="text-lg text-stone-600">No bookings in this view.</p>
      ) : null}
      {view === "list"
        ? bookings.map((booking) => (
            <button
              key={booking.id}
              type="button"
              className="mb-3 block w-full rounded-lg bg-white p-4 text-left shadow"
              onClick={() => router.push(`/bookings/${booking.id}`)}
            >
              <p className="flex flex-wrap items-center gap-2 text-lg">
                {booking.customerName} · {booking.hallName}
                <StatusBadge status={booking.status} />
              </p>
              <p className="text-stone-600">{formatDisplayDateTime(booking.startsAt)}</p>
            </button>
          ))
        : grouped.map(([date, rows]) => (
            <section key={date} className="mb-4">
              <h2 className="mb-2 text-xl font-semibold">{formatDisplayDate(date)}</h2>
              {rows.map((booking) => (
                <button
                  key={booking.id}
                  type="button"
                  className="mb-2 block w-full rounded-lg bg-white p-4 text-left shadow"
                  onClick={() => router.push(`/bookings/${booking.id}`)}
                >
                  {booking.customerName} · {booking.eventType} · {booking.status}
                </button>
              ))}
            </section>
          ))}
    </main>
  );
}
