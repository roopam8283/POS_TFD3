"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createRoom,
  createRoomType,
  deactivateRoom,
  fetchManagerRooms,
  fetchMe,
  fetchRoomTypes,
  isManagerRole,
  logout,
  reactivateRoom,
  updateRoom,
  updateRoomType,
  type RoomTypeView,
  type RoomView,
} from "../../../lib/api";
import { hsnInput, integerInput, moneyInput, percentInput } from "../../../lib/input";
import { formatRupees, bpsToPercent, paiseToRupees, percentToBps, rupeesToPaise } from "../../../lib/money";
import { clearSessionToken, getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

type RoomForm = {
  id: string | null;
  number: string;
  floor: string;
  roomTypeId: string;
  bedCount: string;
  tariffRupees: string;
};

const EMPTY_ROOM: RoomForm = {
  id: null,
  number: "",
  floor: "",
  roomTypeId: "",
  bedCount: "2",
  tariffRupees: "",
};

export default function ManagerRoomsPage() {
  const router = useRouter();
  const [roomTypes, setRoomTypes] = useState<RoomTypeView[]>([]);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [typeName, setTypeName] = useState("");
  const [typeTax, setTypeTax] = useState("12");
  const [typeHsn, setTypeHsn] = useState("");
  const [taxDrafts, setTaxDrafts] = useState<Record<string, string>>({});
  const [hsnDrafts, setHsnDrafts] = useState<Record<string, string>>({});
  const [form, setForm] = useState<RoomForm>(EMPTY_ROOM);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  async function load(): Promise<void> {
    const [types, roomList] = await Promise.all([
      fetchRoomTypes(),
      fetchManagerRooms(),
    ]);
    setRoomTypes(types.roomTypes);
    setRooms(roomList.rooms);
    setTaxDrafts(
      Object.fromEntries(
        types.roomTypes.map((roomType) => [
          roomType.id,
          bpsToPercent(roomType.taxRateBps),
        ]),
      ),
    );
    setHsnDrafts(
      Object.fromEntries(
        types.roomTypes.map((roomType) => [roomType.id, roomType.hsnSac ?? ""]),
      ),
    );
    setForm((current) => ({
      ...current,
      roomTypeId: current.roomTypeId || types.roomTypes[0]?.id || "",
    }));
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
          router.replace("/tables");
          return;
        }
        await load();
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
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

  async function handleCreateType(): Promise<void> {
    const taxRateBps = percentToBps(typeTax);
    if (!typeName.trim() || taxRateBps === null) {
      setError("Enter a room type name and tax percent.");
      return;
    }
    try {
      await createRoomType({
        name: typeName.trim(),
        taxRateBps,
        hsnSac: typeHsn.trim(),
      });
      setTypeName("");
      setTypeHsn("");
      await load();
      setError("");
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : "Save failed",
      );
    }
  }

  async function handleSaveTypeTax(roomType: RoomTypeView): Promise<void> {
    const taxRateBps = percentToBps(taxDrafts[roomType.id] ?? "");
    if (taxRateBps === null) {
      setError("Enter tax as a percent.");
      return;
    }
    try {
      await updateRoomType(roomType.id, { taxRateBps });
      await load();
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Save failed");
    }
  }

  async function handleSaveRoom(): Promise<void> {
    const bedCount = Number(form.bedCount);
    const tariffPaise = rupeesToPaise(form.tariffRupees);
    if (
      !form.number.trim() ||
      !form.floor.trim() ||
      !form.roomTypeId ||
      !Number.isInteger(bedCount) ||
      bedCount < 1 ||
      tariffPaise === null
    ) {
      setError("Enter room number, floor, type, beds, and tariff.");
      return;
    }
    try {
      if (form.id) {
        await updateRoom(form.id, {
          number: form.number.trim(),
          floor: form.floor.trim(),
          roomTypeId: form.roomTypeId,
          bedCount,
          tariffPaise,
        });
      } else {
        await createRoom({
          number: form.number.trim(),
          floor: form.floor.trim(),
          roomTypeId: form.roomTypeId,
          bedCount,
          tariffPaise,
        });
      }
      setForm({ ...EMPTY_ROOM, roomTypeId: form.roomTypeId });
      await load();
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Save failed");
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
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Rooms</h1>
        <div className="flex gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/menu")}
          >
            Back
          </button>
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

      <section className="mb-8 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">Room types</h2>
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Type name"
            value={typeName}
            onChange={(event) => setTypeName(event.target.value)}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Tax percent"
            inputMode="decimal"
            value={typeTax}
            onChange={(event) => setTypeTax(percentInput(event.target.value))}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="HSN/SAC (optional)"
            inputMode="numeric"
            maxLength={8}
            value={typeHsn}
            onChange={(event) => setTypeHsn(hsnInput(event.target.value))}
          />
          <button
            type="button"
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
            onClick={() => {
              void handleCreateType();
            }}
          >
            Add type
          </button>
        </div>
        {roomTypes.map((roomType) => (
          <div
            key={roomType.id}
            className="mb-3 flex flex-wrap items-center gap-3"
          >
            <p className="min-w-32 text-lg">{roomType.name}</p>
            <input
              className="min-h-12 rounded-lg border px-4 text-lg"
              inputMode="decimal"
              value={taxDrafts[roomType.id] ?? ""}
              onChange={(event) =>
                setTaxDrafts({
                  ...taxDrafts,
                  [roomType.id]: percentInput(event.target.value),
                })
              }
            />
            <input
              className="min-h-12 rounded-lg border px-4 text-lg"
              placeholder="HSN/SAC"
              inputMode="numeric"
              maxLength={8}
              value={hsnDrafts[roomType.id] ?? ""}
              onChange={(event) =>
                setHsnDrafts({
                  ...hsnDrafts,
                  [roomType.id]: hsnInput(event.target.value),
                })
              }
            />
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void updateRoomType(roomType.id, {
                  hsnSac: hsnDrafts[roomType.id] ?? "",
                })
                  .then(() => load())
                  .catch((saveError: unknown) => {
                    setError(
                      saveError instanceof Error
                        ? saveError.message
                        : "Save failed",
                    );
                  });
              }}
            >
              Save HSN
            </button>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void handleSaveTypeTax(roomType);
              }}
            >
              Save tax
            </button>
          </div>
        ))}
      </section>

      <section className="mb-8 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">
          {form.id ? "Edit room" : "Add room"}
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Number"
            value={form.number}
            inputMode="numeric"
            onChange={(event) => setForm({ ...form, number: integerInput(event.target.value, 6) })}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Floor"
            value={form.floor}
            inputMode="numeric"
            onChange={(event) => setForm({ ...form, floor: integerInput(event.target.value, 3) })}
          />
          <select
            className="min-h-14 rounded-lg border px-4 text-lg"
            value={form.roomTypeId}
            onChange={(event) =>
              setForm({ ...form, roomTypeId: event.target.value })
            }
          >
            {roomTypes.map((roomType) => (
              <option key={roomType.id} value={roomType.id}>
                {roomType.name}
              </option>
            ))}
          </select>
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Beds"
            inputMode="numeric"
            value={form.bedCount}
            onChange={(event) =>
              setForm({ ...form, bedCount: integerInput(event.target.value, 2) })
            }
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Tariff rupees"
            inputMode="decimal"
            value={form.tariffRupees}
            onChange={(event) =>
              setForm({ ...form, tariffRupees: moneyInput(event.target.value) })
            }
          />
        </div>
        <button
          type="button"
          className="mt-4 min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
          onClick={() => {
            void handleSaveRoom();
          }}
        >
          Save room
        </button>
      </section>

      <section>
        {rooms.map((room) => (
          <div
            key={room.id}
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow"
          >
            <p className="text-lg">
              {room.number} · floor {room.floor} · {room.roomTypeName} ·{" "}
              {room.bedCount} beds · {formatRupees(room.tariffPaise)} · tax{" "}
              {bpsToPercent(room.taxRateBps)}% · {room.status.replace("_", " ")}
              {room.isActive ? "" : " · inactive"}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="min-h-12 rounded-lg bg-stone-200 px-4"
                onClick={() =>
                  setForm({
                    id: room.id,
                    number: room.number,
                    floor: room.floor,
                    roomTypeId: room.roomTypeId,
                    bedCount: String(room.bedCount),
                    tariffRupees: paiseToRupees(room.tariffPaise),
                  })
                }
              >
                Edit
              </button>
              {room.isActive ? (
                <button
                  type="button"
                  className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                  onClick={() => {
                    void deactivateRoom(room.id)
                      .then(() => load())
                      .catch((deactivateError: unknown) => {
                        setError(
                          deactivateError instanceof Error
                            ? deactivateError.message
                            : "Deactivate failed",
                        );
                      });
                  }}
                >
                  Deactivate
                </button>
              ) : (
                <button
                  type="button"
                  className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                  onClick={() => {
                    void reactivateRoom(room.id)
                      .then(() => load())
                      .catch((reactivateError: unknown) => {
                        setError(
                          reactivateError instanceof Error
                            ? reactivateError.message
                            : "Reactivate failed",
                        );
                      });
                  }}
                >
                  Reactivate
                </button>
              )}
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
