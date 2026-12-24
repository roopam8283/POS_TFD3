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
import { rupeesToPaise } from "../../lib/money";
import { clearSessionToken, getSessionToken } from "../../lib/session";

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
      } catch {
        clearSessionToken();
        router.replace("/");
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
      !customerPhone.trim() ||
      !tableId ||
      !startsAt ||
      !endsAt ||
      !Number.isInteger(guests) ||
      packagePerPlatePaise === null
    ) {
      setError("Fill customer, hall, times, guests, and package price.");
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
      <main className="min-h-screen bg-stone-100 p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Banquet bookings</h1>
        <div className="flex gap-3">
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
            className="min-h-14 rounded-lg bg-stone-900 px-6 text-lg text-white"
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
              view === item ? "bg-stone-900 text-white" : "bg-white shadow"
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
          <input className="min-h-14 rounded-lg border px-4" placeholder="Customer name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          <input className="min-h-14 rounded-lg border px-4" placeholder="Phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
          <input className="min-h-14 rounded-lg border px-4" placeholder="Event type" value={eventType} onChange={(e) => setEventType(e.target.value)} />
          <select className="min-h-14 rounded-lg border px-4" value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {halls.map((hall) => (
              <option key={hall.id} value={hall.id}>{hall.name}</option>
            ))}
          </select>
          <input type="datetime-local" className="min-h-14 rounded-lg border px-4" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          <input type="datetime-local" className="min-h-14 rounded-lg border px-4" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          <input className="min-h-14 rounded-lg border px-4" placeholder="Guests" value={guestCount} onChange={(e) => setGuestCount(e.target.value)} />
          <input className="min-h-14 rounded-lg border px-4" placeholder="Package rupees" value={packageRupees} onChange={(e) => setPackageRupees(e.target.value)} />
          <input className="min-h-14 rounded-lg border px-4" placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <button type="button" className="mt-4 min-h-14 rounded-lg bg-stone-900 px-6 text-white" onClick={() => { void handleCreate(); }}>
          Save enquiry
        </button>
      </section>

      {view === "list"
        ? bookings.map((booking) => (
            <button
              key={booking.id}
              type="button"
              className="mb-3 block w-full rounded-lg bg-white p-4 text-left shadow"
              onClick={() => router.push(`/bookings/${booking.id}`)}
            >
              <p className="text-lg">
                {booking.customerName} · {booking.hallName} · {booking.status}
              </p>
              <p className="text-stone-600">{booking.startsAt.replace("T", " ").slice(0, 16)}</p>
            </button>
          ))
        : grouped.map(([date, rows]) => (
            <section key={date} className="mb-4">
              <h2 className="mb-2 text-xl font-semibold">{date}</h2>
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
