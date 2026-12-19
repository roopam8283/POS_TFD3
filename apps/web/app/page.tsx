"use client";

import { useEffect, useState } from "react";
import {
  fetchMe,
  fetchStaff,
  login,
  logout,
  type AuthUser,
  type StaffMember,
} from "../lib/api";
import {
  clearSessionToken,
  getSessionToken,
  setSessionToken,
} from "../lib/session";

const PIN_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];

export default function HomePage() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [selected, setSelected] = useState<StaffMember | null>(null);
  const [pin, setPin] = useState("");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function boot(): Promise<void> {
      try {
        if (getSessionToken()) {
          const me = await fetchMe();
          setUser(me.user);
          return;
        }
        const list = await fetchStaff();
        setStaff(list.staff);
      } catch {
        clearSessionToken();
        try {
          const list = await fetchStaff();
          setStaff(list.staff);
        } catch {
          setError("Cannot reach the local POS server.");
        }
      } finally {
        setLoading(false);
      }
    }

    void boot();
  }, []);

  async function handleLogin(): Promise<void> {
    if (!selected) {
      return;
    }
    setError("");
    try {
      const result = await login(selected.id, pin);
      setSessionToken(result.token);
      setUser(result.user);
      setPin("");
      setSelected(null);
    } catch (loginError) {
      setPin("");
      setError(
        loginError instanceof Error ? loginError.message : "Login failed",
      );
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await logout();
    } catch {
      // Local logout still proceeds if the server session is already gone.
    }
    clearSessionToken();
    setUser(null);
    setSelected(null);
    setPin("");
    const list = await fetchStaff();
    setStaff(list.staff);
  }

  function pressKey(key: string): void {
    setError("");
    if (key === "C") {
      setPin("");
      return;
    }
    if (key === "⌫") {
      setPin((current) => current.slice(0, -1));
      return;
    }
    setPin((current) => (current.length >= 12 ? current : current + key));
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
        <p className="text-xl">Loading…</p>
      </main>
    );
  }

  if (user) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-stone-100 p-6">
        <h1 className="text-3xl font-semibold">Top Family Dhaba POS</h1>
        <p className="text-2xl">{user.name}</p>
        <p className="text-lg uppercase tracking-wide text-stone-600">
          {user.role.replace("_", " ")}
        </p>
        <button
          type="button"
          className="min-h-16 min-w-48 rounded-lg bg-stone-900 px-8 text-xl text-white"
          onClick={() => {
            void handleLogout();
          }}
        >
          Logout
        </button>
      </main>
    );
  }

  if (selected) {
    return (
      <main className="flex min-h-screen flex-col items-center bg-stone-100 p-6">
        <button
          type="button"
          className="mb-4 self-start text-lg underline"
          onClick={() => {
            setSelected(null);
            setPin("");
            setError("");
          }}
        >
          Back
        </button>
        <h1 className="text-3xl font-semibold">{selected.name}</h1>
        <p className="mt-2 text-lg text-stone-600">Enter PIN</p>
        <p className="my-6 min-h-10 text-4xl tracking-[0.4em]">
          {pin.replace(/./g, "•")}
        </p>
        {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
        <div className="grid w-full max-w-sm grid-cols-3 gap-3">
          {PIN_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              className="min-h-16 rounded-lg bg-white text-2xl shadow"
              onClick={() => pressKey(key)}
            >
              {key}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mt-4 min-h-16 w-full max-w-sm rounded-lg bg-stone-900 text-xl text-white disabled:bg-stone-400"
          disabled={pin.length < 4}
          onClick={() => {
            void handleLogin();
          }}
        >
          Login
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <h1 className="mb-6 text-center text-3xl font-semibold">
        Top Family Dhaba POS
      </h1>
      <p className="mb-6 text-center text-lg">Tap your name</p>
      {error ? (
        <p className="mb-4 text-center text-lg text-red-700">{error}</p>
      ) : null}
      <div className="mx-auto grid max-w-3xl grid-cols-2 gap-4 md:grid-cols-3">
        {staff.map((member) => (
          <button
            key={member.id}
            type="button"
            className="min-h-24 rounded-lg bg-white p-4 text-left shadow"
            onClick={() => {
              setSelected(member);
              setPin("");
              setError("");
            }}
          >
            <span className="block text-xl font-medium">{member.name}</span>
            <span className="text-sm uppercase tracking-wide text-stone-500">
              {member.role.replace("_", " ")}
            </span>
          </button>
        ))}
      </div>
    </main>
  );
}
