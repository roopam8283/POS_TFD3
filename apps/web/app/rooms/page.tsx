"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchMe,
  fetchRooms,
  isManagerRole,
  logout,
  setRoomStatus,
  type RoomView,
} from "../../lib/api";
import { clearSessionToken, getSessionToken } from "../../lib/session";

export default function FrontDeskRoomsPage() {
  const router = useRouter();
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [isManager, setIsManager] = useState(false);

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
        if (me.user.role !== "front_desk" && !isManagerRole(me.user.role)) {
          router.replace("/menu");
          return;
        }
        setIsManager(isManagerRole(me.user.role));
        await loadRooms();
        setReady(true);
      } catch {
        clearSessionToken();
        router.replace("/");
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
    try {
      await setRoomStatus(room.id, status);
      await loadRooms();
      setError("");
    } catch (statusError) {
      setError(
        statusError instanceof Error ? statusError.message : "Status change failed",
      );
    }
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
        <h1 className="text-3xl font-semibold">Rooms</h1>
        <div className="flex gap-3">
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
      {rooms.map((room) => (
        <div
          key={room.id}
          className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow"
        >
          <p className="text-lg">
            {room.number} · {room.roomTypeName} · {room.status.replace("_", " ")}
          </p>
          <div className="flex gap-2">
            {room.status === "vacant" ? (
              <button
                type="button"
                className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                onClick={() => {
                  void changeStatus(room, "cleaning");
                }}
              >
                Mark cleaning
              </button>
            ) : null}
            {room.status === "cleaning" ? (
              <button
                type="button"
                className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                onClick={() => {
                  void changeStatus(room, "vacant");
                }}
              >
                Mark vacant
              </button>
            ) : null}
          </div>
        </div>
      ))}
    </main>
  );
}
