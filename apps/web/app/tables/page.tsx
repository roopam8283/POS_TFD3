"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "../../components/EmptyState";
import { PageSkeleton } from "../../components/Skeleton";
import { StatusBadge } from "../../components/StatusBadge";
import { DiningTableCard } from "../../components/tables/DiningTableCard";
import { HallCard } from "../../components/tables/HallCard";
import { RoomCard } from "../../components/tables/RoomCard";
import {
  canShowRooms,
  canTakeOrders,
  canTakePayment,
  createOrder,
  fetchMe,
  fetchRooms,
  fetchTables,
  fetchZones,
  isManagerRole,
  logout,
  type AuthUser,
  type FloorTable,
  type RoomView,
  type Zone,
} from "../../lib/api";
import { handleBootFailure } from "../../lib/boot";
import { errorMessage } from "../../lib/errors";
import { clearSessionToken, getSessionToken } from "../../lib/session";

export default function TablesPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState("");
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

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
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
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
        setError(errorMessage(loadError, "Could not load tables"));
      }
    }

    void loadTables();
  }, [zoneId, zones]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!zoneId) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchTables(zoneId)
        .then((result) => {
          setTables(result.tables);
        })
        .catch(() => {
          // Keep the last floor view if a refresh fails.
        });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [zoneId]);

  async function openTable(table: FloorTable): Promise<void> {
    if (busyId) {
      return;
    }
    setBusyId(table.id);
    try {
      if (table.orderId) {
        router.push(`/orders/${table.orderId}`);
        return;
      }
      const created = await createOrder({ zoneId, tableId: table.id });
      router.push(`/orders/${created.order.id}`);
    } catch (openError) {
      setError(errorMessage(openError, "Could not open order"));
    } finally {
      setBusyId("");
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

  if (loading) {
    return <PageSkeleton />;
  }

  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-semibold">Tables</h1>
        <div className="flex flex-wrap gap-3">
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
          {user && (user.role === "cashier" || user.role === "front_desk" || isManagerRole(user.role)) ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/bookings")}
            >
              Bookings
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

      <div className="mb-6 flex flex-wrap gap-3">
        {zones.map((zone) => (
          <button
            key={zone.id}
            type="button"
            className={`min-h-14 rounded-lg px-5 text-lg ${
              zone.id === zoneId
                ? "bg-accent text-on-accent"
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

      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      {selectedZone ? (
        <p className="mb-4 text-lg text-stone-600">{selectedZone.name}</p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-3">
        <StatusBadge status="free" />
        <StatusBadge status="occupied" />
      </div>

      {selectedZone?.code === "rooms" ? (
        rooms.length === 0 ? (
          <EmptyState message="No occupied rooms." />
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {rooms.map((room) => (
              <RoomCard
                key={room.id}
                number={room.number}
                guestName={room.guestName}
                busy={busyId === room.id}
                onOpen={() => {
                  void (async () => {
                    if (busyId) {
                      return;
                    }
                    setBusyId(room.id);
                    try {
                      const created = await createOrder({
                        zoneId,
                        roomId: room.id,
                      });
                      router.push(`/orders/${created.order.id}`);
                    } catch (openError) {
                      setError(errorMessage(openError, "Could not open room order"));
                    } finally {
                      setBusyId("");
                    }
                  })();
                }}
              />
            ))}
          </div>
        )
      ) : tables.length === 0 ? (
        <EmptyState message="No tables in this zone." />
      ) : (
        <div
          className={
            selectedZone?.code === "banquet"
              ? "grid grid-cols-1 gap-4 md:grid-cols-2"
              : "grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4"
          }
        >
          {tables.map((table) =>
            selectedZone?.code === "banquet" ? (
              <HallCard
                key={table.id}
                table={table}
                busy={busyId === table.id}
                onOpen={() => {
                  void openTable(table);
                }}
              />
            ) : (
              <DiningTableCard
                key={table.id}
                table={table}
                busy={busyId === table.id}
                nowMs={nowMs}
                onOpen={() => {
                  void openTable(table);
                }}
              />
            ),
          )}
        </div>
      )}
    </main>
  );
}
