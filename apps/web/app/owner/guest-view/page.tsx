"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchGuestViewSettings,
  fetchMe,
  isOwnerRole,
  updateGuestViewSettings,
  type GuestViewSettings,
} from "../../../lib/api";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";
import { integerInput, isPhoneNumber, phoneInput } from "../../../lib/input";

export default function GuestViewSettingsPage() {
  const router = useRouter();
  const [settings, setSettings] = useState<GuestViewSettings | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!isOwnerRole(me.user.role)) {
          router.replace("/manager/menu");
          return;
        }
        const result = await fetchGuestViewSettings();
        setSettings(result.settings);
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  async function save(): Promise<void> {
    if (!settings) {
      return;
    }
    if (settings.guestPhone && !isPhoneNumber(settings.guestPhone)) {
      setError("Enter a 10-digit phone number");
      return;
    }
    try {
      const result = await updateGuestViewSettings(settings);
      setSettings(result.settings);
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Save failed");
    }
  }

  if (!ready || !settings) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Guest view</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <section className="rounded-lg bg-white p-4 shadow">
        {(
          [
            ["guestShowPrice", "Show price"],
            ["guestShowAvailability", "Show availability"],
            ["guestShowCount", "Show rooms free tonight"],
            ["guestShowRoomNumbers", "Show room numbers"],
            ["guestPricesIncludeTax", "Prices include GST"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="mb-3 flex min-h-12 items-center gap-3 text-lg">
            <input
              type="checkbox"
              className="h-6 w-6"
              checked={settings[key]}
              onChange={(event) =>
                setSettings({ ...settings, [key]: event.target.checked })
              }
            />
            {label}
          </label>
        ))}
        <label className="mb-3 block text-lg">
          Phone number to display
          <input
            className="mt-1 min-h-12 w-full rounded border px-3"
            inputMode="numeric"
            maxLength={10}
            pattern="[0-9]*"
            value={settings.guestPhone}
            onChange={(event) =>
              setSettings({ ...settings, guestPhone: phoneInput(event.target.value) })
            }
          />
        </label>
        <label className="mb-3 block text-lg">
          Short notice
          <input
            className="mt-1 min-h-12 w-full rounded border px-3"
            value={settings.guestNotice}
            onChange={(event) =>
              setSettings({ ...settings, guestNotice: event.target.value })
            }
            placeholder="Check-in 12 noon, check-out 11 am"
          />
        </label>
        <label className="mb-4 block text-lg">
          Idle minutes before PIN lock
          <input
            className="mt-1 min-h-12 w-32 rounded border px-3"
            inputMode="numeric"
            value={String(settings.guestIdleMinutes)}
            onChange={(event) =>
              setSettings({
                ...settings,
                guestIdleMinutes: Number(integerInput(event.target.value, 3)) || 10,
              })
            }
          />
        </label>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
          onClick={() => {
            void save();
          }}
        >
          Save
        </button>
      </section>
    </main>
  );
}
