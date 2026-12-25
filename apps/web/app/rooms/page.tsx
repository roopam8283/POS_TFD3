"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StatusBadge } from "../../components/StatusBadge";
import {
  canShowRooms,
  checkInStay,
  fetchMe,
  fetchRooms,
  isManagerRole,
  logout,
  setRoomStatus,
  type RoomView,
} from "../../lib/api";
import { handleBootFailure } from "../../lib/boot";
import { formatDisplayDate } from "../../lib/dates";
import { errorMessage } from "../../lib/errors";
import {
  gstinInput,
  idLastFourInput,
  integerInput,
  isGstin,
  isPhoneNumber,
  moneyInput,
  phoneInput,
} from "../../lib/input";
import { paiseToRupees, rupeesToPaise } from "../../lib/money";
import { clearSessionToken, getSessionToken } from "../../lib/session";

function tomorrowLabel(): string {
  const now = new Date();
  const kolkata = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const start = new Date(`${kolkata}T00:00:00+05:30`);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(start.getTime() + 24 * 60 * 60 * 1000));
}

export default function FrontDeskRoomsPage() {
  const router = useRouter();
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [isManager, setIsManager] = useState(false);
  const [showRooms, setShowRooms] = useState(false);
  const [checkInRoom, setCheckInRoom] = useState<RoomView | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [idType, setIdType] = useState("aadhaar");
  const [idLastFour, setIdLastFour] = useState("");
  const [guestCount, setGuestCount] = useState("1");
  const [expectedCheckOutDate, setExpectedCheckOutDate] = useState(tomorrowLabel());
  const [tariffRupees, setTariffRupees] = useState("");
  const [guestGstin, setGuestGstin] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadRooms(): Promise<void> {
    const result = await fetchRooms();
    setRooms(result.rooms);
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (me.user.role !== "front_desk" && !isManagerRole(me.user.role) && me.user.role !== "cashier") {
          router.replace("/menu");
          return;
        }
        setIsManager(isManagerRole(me.user.role));
        setShowRooms(canShowRooms(me.user.role));
        await loadRooms();
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
        setReady(true);
      }
    }

    void boot();
  }, [router]);

  async function handleLogout(): Promise<void> {
    try {
      await logout();
    } catch {
      // Local logout still proceeds if the server session is already gone.
    }
    clearSessionToken();
    router.replace("/");
  }

  async function changeStatus(
    room: RoomView,
    status: RoomView["status"],
  ): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await setRoomStatus(room.id, status);
      await loadRooms();
      setError("");
    } catch (statusError) {
      setError(errorMessage(statusError, "Status change failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-semibold">Room board</h1>
        <div className="flex flex-wrap gap-3">
          {showRooms ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/guest-rooms")}
            >
              Show rooms
            </button>
          ) : null}
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/shift")}
          >
            Shift
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/bookings")}
          >
            Bookings
          </button>
          {isManager ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/manager/rooms")}
            >
              Room setup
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
      <div className="mb-4 flex flex-wrap gap-3">
        <StatusBadge status="vacant" />
        <StatusBadge status="occupied" />
        <StatusBadge status="cleaning" />
      </div>
      {rooms.length === 0 ? (
        <p className="text-lg text-stone-600">No rooms on the board.</p>
      ) : (
        rooms.map((room) => (
          <div
            key={room.id}
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow"
          >
            <div>
              <p className="flex flex-wrap items-center gap-2 text-lg">
                {room.number} · {room.roomTypeName}
                <StatusBadge status={room.status} />
              </p>
              {room.guestName ? (
                <p className="text-stone-600">
                  {room.guestName} · checkout{" "}
                  {room.expectedCheckOutDate
                    ? formatDisplayDate(room.expectedCheckOutDate)
                    : ""}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {room.status === "vacant" ? (
                <>
                  <button
                    type="button"
                    className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                    onClick={() => {
                      setCheckInRoom(room);
                      setTariffRupees(paiseToRupees(room.tariffPaise));
                      setExpectedCheckOutDate(tomorrowLabel());
                    }}
                  >
                    Check in
                  </button>
                  <button
                    type="button"
                    className="min-h-12 rounded-lg bg-white px-4 shadow"
                    disabled={busy}
                    onClick={() => {
                      void changeStatus(room, "cleaning");
                    }}
                  >
                    Mark cleaning
                  </button>
                </>
              ) : null}
              {room.status === "occupied" && room.stayId ? (
                <button
                  type="button"
                  className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                  onClick={() => router.push(`/stays/${room.stayId}`)}
                >
                  Open folio
                </button>
              ) : null}
              {room.status === "cleaning" ? (
                <button
                  type="button"
                  className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                  disabled={busy}
                  onClick={() => {
                    void changeStatus(room, "vacant");
                  }}
                >
                  Mark vacant
                </button>
              ) : null}
            </div>
          </div>
        ))
      )}

      {checkInRoom ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center">
          <div className="my-4 w-full max-w-lg rounded-lg bg-white p-5 shadow">
            <h2 className="mb-4 text-2xl font-semibold">
              Check in room {checkInRoom.number}
            </h2>
            <label className="mb-2 block">
              Guest name
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            </label>
            <label className="mb-2 block">
              Phone
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" inputMode="numeric" maxLength={10} pattern="[0-9]*" value={guestPhone} onChange={(e) => setGuestPhone(phoneInput(e.target.value))} />
            </label>
            <label className="mb-2 block">
              ID type
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" value={idType} onChange={(e) => setIdType(e.target.value)} />
            </label>
            <label className="mb-2 block">
              Last four ID digits
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" inputMode="numeric" maxLength={4} pattern="[0-9]*" value={idLastFour} onChange={(e) => setIdLastFour(idLastFourInput(e.target.value))} />
            </label>
            <label className="mb-2 block">
              Guests
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" inputMode="numeric" value={guestCount} onChange={(e) => setGuestCount(integerInput(e.target.value, 3))} />
            </label>
            <label className="mb-2 block">
              Expected checkout
              <input type="date" className="mt-1 min-h-12 w-full rounded-lg border px-3" value={expectedCheckOutDate} onChange={(e) => setExpectedCheckOutDate(e.target.value)} />
            </label>
            <label className="mb-2 block">
              Tariff Rs
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" inputMode="decimal" value={tariffRupees} onChange={(e) => setTariffRupees(moneyInput(e.target.value))} />
            </label>
            <label className="mb-4 block">
              Company GSTIN (optional)
              <input className="mt-1 min-h-12 w-full rounded-lg border px-3" maxLength={15} value={guestGstin} onChange={(e) => setGuestGstin(gstinInput(e.target.value))} />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                className="min-h-12 flex-1 rounded-lg bg-accent text-on-accent disabled:bg-stone-400"
                disabled={busy}
                onClick={() => {
                  void (async () => {
                    if (busy) {
                      return;
                    }
                    setBusy(true);
                    try {
                      const tariffPaise = rupeesToPaise(tariffRupees);
                      if (tariffPaise === null) {
                        throw new Error("Enter a tariff");
                      }
                      if (!isPhoneNumber(guestPhone)) {
                        throw new Error("Enter a 10-digit phone number");
                      }
                      if (idLastFour.length !== 4) {
                        throw new Error("Enter the last four ID digits");
                      }
                      if (!isGstin(guestGstin)) {
                        throw new Error("Enter a 15-character GSTIN");
                      }
                      const result = await checkInStay({
                        roomId: checkInRoom.id,
                        guestName,
                        guestPhone,
                        idType,
                        idLastFour,
                        guestCount: Number(guestCount),
                        expectedCheckOutDate,
                        tariffPaise,
                        guestGstin: guestGstin.trim() || undefined,
                      });
                      setCheckInRoom(null);
                      router.push(`/stays/${result.stay.id}`);
                    } catch (checkInError) {
                      setError(errorMessage(checkInError, "Check-in failed"));
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                Save check-in
              </button>
              <button
                type="button"
                className="min-h-12 rounded-lg bg-white px-4 shadow"
                onClick={() => setCheckInRoom(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
