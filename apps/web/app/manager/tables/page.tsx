"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  bulkCreateManagerTables,
  createManagerTable,
  deactivateManagerTable,
  fetchManagerTables,
  fetchMe,
  fetchZones,
  isManagerRole,
  logout,
  reactivateManagerTable,
  updateManagerTable,
  type ManagerTable,
  type Zone,
} from "../../../lib/api";
import { clearSessionToken, getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";
import { integerInput } from "../../../lib/input";

type FormState = {
  id: string | null;
  name: string;
  zoneId: string;
  seats: string;
};

const EMPTY_FORM: FormState = {
  id: null,
  name: "",
  zoneId: "",
  seats: "4",
};

export default function ManagerTablesPage() {
  const router = useRouter();
  const [zones, setZones] = useState<Zone[]>([]);
  const [tables, setTables] = useState<ManagerTable[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [bulkPrefix, setBulkPrefix] = useState("D");
  const [bulkFrom, setBulkFrom] = useState("1");
  const [bulkTo, setBulkTo] = useState("20");
  const [bulkSeats, setBulkSeats] = useState("4");
  const [bulkZoneId, setBulkZoneId] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  async function loadTables(): Promise<void> {
    const result = await fetchManagerTables();
    setTables(result.tables);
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
        const zoneList = await fetchZones();
        setZones(zoneList.zones);
        const firstZone = zoneList.zones[0]?.id ?? "";
        setForm((current) => ({ ...current, zoneId: current.zoneId || firstZone }));
        setBulkZoneId(firstZone);
        await loadTables();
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

  async function handleSave(): Promise<void> {
    const seats = Number(form.seats);
    if (!form.name.trim() || !form.zoneId || !Number.isInteger(seats) || seats < 1) {
      setError("Enter a table name, zone, and seat count.");
      return;
    }
    try {
      if (form.id) {
        await updateManagerTable(form.id, {
          name: form.name.trim(),
          zoneId: form.zoneId,
          seats,
        });
      } else {
        await createManagerTable({
          name: form.name.trim(),
          zoneId: form.zoneId,
          seats,
        });
      }
      setForm({ ...EMPTY_FORM, zoneId: form.zoneId });
      await loadTables();
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Save failed");
    }
  }

  async function handleBulk(): Promise<void> {
    const from = Number(bulkFrom);
    const to = Number(bulkTo);
    const seats = Number(bulkSeats);
    if (
      !bulkZoneId ||
      !bulkPrefix.trim() ||
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      !Number.isInteger(seats)
    ) {
      setError("Enter a zone, prefix, number range, and seat count.");
      return;
    }
    try {
      await bulkCreateManagerTables({
        zoneId: bulkZoneId,
        prefix: bulkPrefix.trim(),
        from,
        to,
        seats,
      });
      await loadTables();
      setError("");
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : "Bulk add failed");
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
        <h1 className="text-3xl font-semibold">Table setup</h1>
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
        <h2 className="mb-4 text-2xl font-semibold">
          {form.id ? "Edit table" : "Add table"}
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <select
            className="min-h-14 rounded-lg border px-4 text-lg"
            value={form.zoneId}
            onChange={(event) => setForm({ ...form, zoneId: event.target.value })}
          >
            {zones.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {zone.name}
              </option>
            ))}
          </select>
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Seats"
            value={form.seats}
            inputMode="numeric"
            onChange={(event) => setForm({ ...form, seats: integerInput(event.target.value, 3) })}
          />
        </div>
        <button
          type="button"
          className="mt-4 min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
          onClick={() => {
            void handleSave();
          }}
        >
          Save table
        </button>
      </section>

      <section className="mb-8 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">Bulk add</h2>
        <p className="mb-3 text-lg text-stone-600">Example: D1 to D20</p>
        <div className="grid gap-3 md:grid-cols-5">
          <select
            className="min-h-14 rounded-lg border px-4 text-lg"
            value={bulkZoneId}
            onChange={(event) => setBulkZoneId(event.target.value)}
          >
            {zones.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {zone.name}
              </option>
            ))}
          </select>
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Prefix"
            value={bulkPrefix}
            onChange={(event) => setBulkPrefix(event.target.value)}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="From"
            value={bulkFrom}
            inputMode="numeric"
            onChange={(event) => setBulkFrom(integerInput(event.target.value, 4))}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="To"
            value={bulkTo}
            inputMode="numeric"
            onChange={(event) => setBulkTo(integerInput(event.target.value, 4))}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Seats"
            value={bulkSeats}
            inputMode="numeric"
            onChange={(event) => setBulkSeats(integerInput(event.target.value, 3))}
          />
        </div>
        <button
          type="button"
          className="mt-4 min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
          onClick={() => {
            void handleBulk();
          }}
        >
          Add range
        </button>
      </section>

      <section>
        {tables.map((table) => {
          const zone = zones.find((row) => row.id === table.zoneId);
          return (
            <div
              key={table.id}
              className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow"
            >
              <p className="text-lg">
                {table.name} · {zone?.name ?? "Zone"} · {table.seats} seats
                {table.isActive ? "" : " · inactive"}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="min-h-12 rounded-lg bg-stone-200 px-4"
                  onClick={() =>
                    setForm({
                      id: table.id,
                      name: table.name,
                      zoneId: table.zoneId,
                      seats: String(table.seats),
                    })
                  }
                >
                  Edit
                </button>
                {table.isActive ? (
                  <button
                    type="button"
                    className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
                    onClick={() => {
                      void deactivateManagerTable(table.id)
                        .then(() => loadTables())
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
                      void reactivateManagerTable(table.id)
                        .then(() => loadTables())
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
          );
        })}
      </section>
    </main>
  );
}
