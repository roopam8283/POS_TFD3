"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createMenuItem,
  deactivateMenuItem,
  fetchManagerMenu,
  fetchBackupStatus,
  fetchMe,
  fetchFailedPrintCount,
  fetchZones,
  isManagerRole,
  isOwnerRole,
  logout,
  updateMenuItem,
  type ManagerMenuCategory,
  type ManagerMenuItem,
  type Zone,
} from "../../../lib/api";
import {
  bpsToPercent,
  paiseToRupees,
  percentToBps,
  rupeesToPaise,
} from "../../../lib/money";
import { clearSessionToken, getSessionToken } from "../../../lib/session";

type FormState = {
  id: string | null;
  name: string;
  categoryId: string;
  priceRupees: string;
  taxPercent: string;
  kitchenStation: string;
  zoneIds: string[];
  isSoldOut: boolean;
};

const EMPTY_FORM: FormState = {
  id: null,
  name: "",
  categoryId: "",
  priceRupees: "",
  taxPercent: "5",
  kitchenStation: "main_kitchen",
  zoneIds: [],
  isSoldOut: false,
};

export default function ManagerMenuPage() {
  const router = useRouter();
  const [zones, setZones] = useState<Zone[]>([]);
  const [categories, setCategories] = useState<ManagerMenuCategory[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState("");
  const [failedPrints, setFailedPrints] = useState(0);
  const [backupAlert, setBackupAlert] = useState("");
  const [isOwner, setIsOwner] = useState(false);

  async function loadMenu(): Promise<void> {
    const menu = await fetchManagerMenu();
    setCategories(menu.categories);
    setForm((current) => ({
      ...current,
      categoryId: current.categoryId || menu.categories[0]?.id || "",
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
          router.replace("/menu");
          return;
        }
        setIsOwner(isOwnerRole(me.user.role));
        const zoneList = await fetchZones();
        setZones(zoneList.zones);
        await loadMenu();
        const failed = await fetchFailedPrintCount();
        setFailedPrints(failed.failedCount);
        const backup = await fetchBackupStatus();
        if (backup.alert === "failed") {
          setBackupAlert("The last backup failed");
        } else if (backup.alert === "missing") {
          setBackupAlert("No successful backup in the last 24 hours");
        }
      } catch {
        clearSessionToken();
        router.replace("/");
      }
    }

    void boot();
  }, [router]);

  function startEdit(item: ManagerMenuItem): void {
    setForm({
      id: item.id,
      name: item.name,
      categoryId: item.categoryId,
      priceRupees: paiseToRupees(item.pricePaise),
      taxPercent: bpsToPercent(item.taxRateBps),
      kitchenStation: item.kitchenStation,
      zoneIds: item.zoneIds,
      isSoldOut: item.isSoldOut,
    });
    setError("");
  }

  async function handleSave(): Promise<void> {
    const pricePaise = rupeesToPaise(form.priceRupees);
    const taxRateBps = percentToBps(form.taxPercent);
    if (pricePaise === null || taxRateBps === null) {
      setError("Enter price in rupees and tax as a percent, up to 2 decimals.");
      return;
    }
    if (!form.categoryId || form.zoneIds.length === 0) {
      setError("Choose a category and at least one zone.");
      return;
    }

    try {
      if (form.id) {
        await updateMenuItem(form.id, {
          name: form.name,
          categoryId: form.categoryId,
          pricePaise,
          taxRateBps,
          kitchenStation: form.kitchenStation,
          zoneIds: form.zoneIds,
          isSoldOut: form.isSoldOut,
        });
      } else {
        await createMenuItem({
          name: form.name,
          categoryId: form.categoryId,
          pricePaise,
          taxRateBps,
          kitchenStation: form.kitchenStation,
          zoneIds: form.zoneIds,
          isSoldOut: form.isSoldOut,
        });
      }
      setForm({
        ...EMPTY_FORM,
        categoryId: form.categoryId,
      });
      await loadMenu();
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Save failed");
    }
  }

  async function handleSoldOut(item: ManagerMenuItem): Promise<void> {
    try {
      await updateMenuItem(item.id, { isSoldOut: !item.isSoldOut });
      await loadMenu();
    } catch (toggleError) {
      setError(
        toggleError instanceof Error ? toggleError.message : "Update failed",
      );
    }
  }

  async function handleDeactivate(item: ManagerMenuItem): Promise<void> {
    try {
      await deactivateMenuItem(item.id);
      await loadMenu();
    } catch (deactivateError) {
      setError(
        deactivateError instanceof Error
          ? deactivateError.message
          : "Deactivate failed",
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
    router.replace("/");
  }

  function toggleZone(zoneId: string): void {
    setForm((current) => ({
      ...current,
      zoneIds: current.zoneIds.includes(zoneId)
        ? current.zoneIds.filter((id) => id !== zoneId)
        : [...current.zoneIds, zoneId],
    }));
  }

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Menu management</h1>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/tables")}
          >
            Tables
          </button>
          {isOwner ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/manager/staff")}
            >
              Staff and PINs
            </button>
          ) : null}
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/day-end")}
          >
            Day-end
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/audit")}
          >
            Audit
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/print")}
          >
            Print
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/backup")}
          >
            Backups
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/exports")}
          >
            Exports
          </button>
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

      {failedPrints > 0 ? (
        <button
          type="button"
          className="mb-4 w-full rounded-lg bg-red-700 p-4 text-left text-lg text-white"
          onClick={() => router.push("/manager/print")}
        >
          {failedPrints} print job{failedPrints === 1 ? "" : "s"} failed
        </button>
      ) : null}
      {backupAlert ? (
        <button
          type="button"
          className="mb-4 w-full rounded-lg bg-red-700 p-4 text-left text-lg text-white"
          onClick={() => router.push("/manager/backup")}
        >
          {backupAlert}
        </button>
      ) : null}
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <section className="mb-8 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">
          {form.id ? "Edit item" : "New item"}
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Name"
            value={form.name}
            onChange={(event) =>
              setForm((current) => ({ ...current, name: event.target.value }))
            }
          />
          <select
            className="min-h-14 rounded-lg border px-4 text-lg"
            value={form.categoryId}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                categoryId: event.target.value,
              }))
            }
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Price in rupees"
            value={form.priceRupees}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                priceRupees: event.target.value,
              }))
            }
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Tax percent"
            value={form.taxPercent}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                taxPercent: event.target.value,
              }))
            }
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Kitchen station"
            value={form.kitchenStation}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                kitchenStation: event.target.value,
              }))
            }
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          {zones.map((zone) => (
            <button
              key={zone.id}
              type="button"
              className={`min-h-14 rounded-lg px-5 text-lg ${
                form.zoneIds.includes(zone.id)
                  ? "bg-stone-900 text-white"
                  : "bg-stone-200"
              }`}
              onClick={() => toggleZone(zone.id)}
            >
              {zone.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`mt-4 min-h-14 rounded-lg px-6 text-lg ${
            form.isSoldOut ? "bg-red-700 text-white" : "bg-stone-200"
          }`}
          onClick={() =>
            setForm((current) => ({ ...current, isSoldOut: !current.isSoldOut }))
          }
        >
          {form.isSoldOut ? "Sold out" : "Available"}
        </button>
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-stone-900 px-6 text-lg text-white"
            onClick={() => {
              void handleSave();
            }}
          >
            Save
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-stone-200 px-6 text-lg"
            onClick={() =>
              setForm({
                ...EMPTY_FORM,
                categoryId: categories[0]?.id ?? "",
              })
            }
          >
            Clear
          </button>
        </div>
      </section>

      <div className="space-y-8">
        {categories.map((category) => (
          <section key={category.id}>
            <h2 className="mb-3 text-2xl font-semibold">
              {category.name}
              {category.isActive ? "" : " (inactive)"}
            </h2>
            <div className="space-y-3">
              {category.items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg bg-white p-4 shadow"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xl font-medium">
                        {item.name}
                        {item.isActive ? "" : " (inactive)"}
                      </p>
                      <p className="text-lg">
                        ₹{paiseToRupees(item.pricePaise)} · tax{" "}
                        {bpsToPercent(item.taxRateBps)}%
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={`min-h-14 rounded-lg px-5 text-lg ${
                          item.isSoldOut
                            ? "bg-red-700 text-white"
                            : "bg-emerald-700 text-white"
                        }`}
                        onClick={() => {
                          void handleSoldOut(item);
                        }}
                      >
                        {item.isSoldOut ? "Sold out" : "Available"}
                      </button>
                      <button
                        type="button"
                        className="min-h-14 rounded-lg bg-stone-900 px-5 text-lg text-white"
                        onClick={() => startEdit(item)}
                      >
                        Edit
                      </button>
                      {item.isActive ? (
                        <button
                          type="button"
                          className="min-h-14 rounded-lg bg-stone-200 px-5 text-lg"
                          onClick={() => {
                            void handleDeactivate(item);
                          }}
                        >
                          Deactivate
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
