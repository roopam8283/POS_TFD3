"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  canShowRooms,
  canTakeOrders,
  canTakePayment,
  createOrder,
  fetchMe,
  fetchRooms,
  fetchTables,
  fetchFailedPrintCount,
  fetchZones,
  isManagerRole,
  logout,
  type AuthUser,
  type FloorTable,
  type RoomView,
  type Zone,
} from "../../lib/api";
import { clearSessionToken, getSessionToken } from "../../lib/session";

export default function TablesPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState("");
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [error, setError] = useState("");
  const [failedPrints, setFailedPrints] = useState(0);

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
        setUser(me.user);
        const zoneList = await fetchZones();
        setZones(zoneList.zones);
        const first = zoneList.zones.find((zone) => zone.code === "ground_dining");
        setZoneId(first?.id ?? zoneList.zones[0]?.id ?? "");
        const failed = await fetchFailedPrintCount();
        setFailedPrints(failed.failedCount);
      } catch {
        clearSessionToken();
        router.replace("/");
      }
    }

    void boot();
  }, [router]);

  useEffect(() => {
    async function loadTables(): Promise<void> {
      if (!zoneId) {
        return;
      }
      try {
        const zone = zones.find((row) => row.id === zoneId);
        if (zone?.code === "rooms") {
          const result = await fetchRooms();
          setRooms(result.rooms.filter((room) => room.status === "occupied"));
          setTables([]);
        } else {
          const result = await fetchTables(zoneId);
          setTables(result.tables);
          setRooms([]);
        }
        setError("");
      } catch (loadError) {
        setError(
          loadError instanceof Error ? loadError.message : "Could not load tables",
        );
      }
    }

    void loadTables();
  }, [zoneId, zones]);

  async function openTable(table: FloorTable): Promise<void> {
    try {
      if (table.orderId) {
        router.push(`/orders/${table.orderId}`);
        return;
      }
      const created = await createOrder({ zoneId, tableId: table.id });
      router.push(`/orders/${created.order.id}`);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Could not open order");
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

  const selectedZone = zones.find((zone) => zone.id === zoneId);

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Tables</h1>
        </div>
        <div className="flex gap-3">
          {user && isManagerRole(user.role) ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/manager/menu")}
            >
              Menu
            </button>
          ) : null}
          {user && canShowRooms(user.role) ? (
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
            onClick={() => router.push("/stall")}
          >
            Stall
          </button>
          {user && canTakePayment(user.role) ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/shift")}
            >
              Shift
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

      <div className="mb-6 flex flex-wrap gap-3">
        {zones.map((zone) => (
          <button
            key={zone.id}
            type="button"
            className={`min-h-14 rounded-lg px-5 text-lg ${
              zone.id === zoneId
                ? "bg-stone-900 text-white"
                : "bg-white text-stone-900 shadow"
            }`}
            onClick={() => {
              if (zone.code === "outdoor_stall") {
                router.push("/stall");
                return;
              }
              setZoneId(zone.id);
            }}
          >
            {zone.name}
          </button>
        ))}
      </div>

      {failedPrints > 0 ? (
        <p className="mb-4 rounded-lg bg-red-700 p-4 text-lg text-white">
          {failedPrints} print job{failedPrints === 1 ? "" : "s"} failed
        </p>
      ) : null}
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      {selectedZone ? (
        <p className="mb-4 text-lg text-stone-600">{selectedZone.name}</p>
      ) : null}

      {selectedZone?.code === "rooms" ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              className="min-h-28 rounded-lg bg-amber-200 p-4 text-left shadow"
              onClick={() => {
                void (async () => {
                  try {
                    const created = await createOrder({
                      zoneId,
                      roomId: room.id,
                    });
                    router.push(`/orders/${created.order.id}`);
                  } catch (openError) {
                    setError(
                      openError instanceof Error
                        ? openError.message
                        : "Could not open room order",
                    );
                  }
                })();
              }}
            >
              <span className="block text-2xl font-semibold">{room.number}</span>
              <span className="text-lg">{room.guestName ?? "Occupied"}</span>
            </button>
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {tables.map((table) => (
          <button
            key={table.id}
            type="button"
            className={`min-h-28 rounded-lg p-4 text-left shadow ${
              table.status === "occupied"
                ? "bg-amber-200"
                : "bg-white"
            }`}
            onClick={() => {
              void openTable(table);
            }}
          >
            <span className="block text-2xl font-semibold">{table.name}</span>
            <span className="text-lg uppercase">{table.status}</span>
          </button>
        ))}
      </div>
      )}
    </main>
  );
}
