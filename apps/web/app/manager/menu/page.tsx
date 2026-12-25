"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createMenuCategory,
  createMenuItem,
  deactivateMenuCategory,
  deactivateMenuItem,
  fetchManagerMenu,
  fetchBackupStatus,
  fetchMe,
  fetchFailedPrintCount,
  fetchZones,
  isManagerRole,
  isOwnerRole,
  logout,
  reactivateMenuCategory,
  updateMenuCategory,
  updateMenuItem,
  type ManagerMenuCategory,
  type ManagerMenuItem,
  type Zone,
} from "../../../lib/api";
import {
  bpsToPercent,
  formatRupees,
  paiseToRupees,
  percentToBps,
  rupeesToPaise,
} from "../../../lib/money";
import { hsnInput, integerInput, moneyInput, percentInput } from "../../../lib/input";
import { clearSessionToken, getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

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
  const [loading, setLoading] = useState(true);
  const [categoryName, setCategoryName] = useState("");
  const [categorySortOrder, setCategorySortOrder] = useState("0");
  const [categoryHsn, setCategoryHsn] = useState("");
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});
  const [hsnDrafts, setHsnDrafts] = useState<Record<string, string>>({});

  async function loadMenu(): Promise<void> {
    const menu = await fetchManagerMenu();
    setCategories(menu.categories);
    setRenameDrafts(
      Object.fromEntries(
        menu.categories.map((category) => [category.id, category.name]),
      ),
    );
    setHsnDrafts(
      Object.fromEntries(
        menu.categories.map((category) => [category.id, category.hsnSac ?? ""]),
      ),
    );
    const firstActive = menu.categories.find((category) => category.isActive);
    setForm((current) => ({
      ...current,
      categoryId:
        current.categoryId || firstActive?.id || menu.categories[0]?.id || "",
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
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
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

  async function handleCreateCategory(): Promise<void> {
    const sortOrder = Number(categorySortOrder);
    if (!categoryName.trim() || !Number.isInteger(sortOrder)) {
      setError("Enter a category name and a whole-number display order.");
      return;
    }
    try {
      await createMenuCategory({
        name: categoryName.trim(),
        sortOrder,
        hsnSac: categoryHsn.trim(),
      });
      setCategoryName("");
      setCategorySortOrder("0");
      setCategoryHsn("");
      await loadMenu();
      setError("");
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : "Save failed",
      );
    }
  }

  async function handleRenameCategory(category: ManagerMenuCategory): Promise<void> {
    const name = (renameDrafts[category.id] ?? category.name).trim();
    if (!name) {
      setError("Enter a category name.");
      return;
    }
    try {
      await updateMenuCategory(category.id, { name });
      await loadMenu();
      setError("");
    } catch (renameError) {
      setError(
        renameError instanceof Error ? renameError.message : "Rename failed",
      );
    }
  }

  async function handleMoveCategory(
    category: ManagerMenuCategory,
    direction: -1 | 1,
  ): Promise<void> {
    const ordered = [...categories].sort(
      (left, right) => left.sortOrder - right.sortOrder,
    );
    const index = ordered.findIndex((row) => row.id === category.id);
    const swapWith = ordered[index + direction];
    if (!swapWith) {
      return;
    }
    try {
      await updateMenuCategory(category.id, { sortOrder: swapWith.sortOrder });
      await updateMenuCategory(swapWith.id, { sortOrder: category.sortOrder });
      await loadMenu();
      setError("");
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : "Reorder failed");
    }
  }

  async function handleDeactivateCategory(
    category: ManagerMenuCategory,
  ): Promise<void> {
    try {
      await deactivateMenuCategory(category.id);
      await loadMenu();
      setError("");
    } catch (deactivateError) {
      setError(
        deactivateError instanceof Error
          ? deactivateError.message
          : "Deactivate failed",
      );
    }
  }

  async function handleReactivateCategory(
    category: ManagerMenuCategory,
  ): Promise<void> {
    try {
      await reactivateMenuCategory(category.id);
      await loadMenu();
      setError("");
    } catch (reactivateError) {
      setError(
        reactivateError instanceof Error
          ? reactivateError.message
          : "Reactivate failed",
      );
    }
  }

  async function handleMoveItem(
    item: ManagerMenuItem,
    categoryId: string,
  ): Promise<void> {
    if (categoryId === item.categoryId) {
      return;
    }
    try {
      await updateMenuItem(item.id, { categoryId });
      await loadMenu();
      setError("");
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : "Move failed");
    }
  }

  function toggleZone(zoneId: string): void {
    setForm((current) => ({
      ...current,
      zoneIds: current.zoneIds.includes(zoneId)
        ? current.zoneIds.filter((id) => id !== zoneId)
        : [...current.zoneIds, zoneId],
    }));
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-4">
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
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/tables")}
          >
            Table setup
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/rooms")}
          >
            Room setup
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/room-photos")}
          >
            Room photos
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/room-poster")}
          >
            Room poster
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/appearance")}
          >
            Appearance
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/guest-rooms")}
          >
            Show rooms
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/rooms")}
          >
            Room board
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/bookings")}
          >
            Bookings
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/bookings-report")}
          >
            Booking report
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
          {isOwner ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/owner/bill-template")}
            >
              Bill template
            </button>
          ) : null}
          {isOwner ? (
            <button
              type="button"
              className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
              onClick={() => router.push("/owner/guest-view")}
            >
              Guest view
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
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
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
        <h2 className="mb-4 text-2xl font-semibold">Categories</h2>
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Category name"
            value={categoryName}
            onChange={(event) => setCategoryName(event.target.value)}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Display order"
            inputMode="numeric"
            value={categorySortOrder}
            onChange={(event) => setCategorySortOrder(integerInput(event.target.value, 4))}
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="HSN/SAC (optional)"
            inputMode="numeric"
            maxLength={8}
            value={categoryHsn}
            onChange={(event) => setCategoryHsn(hsnInput(event.target.value))}
          />
          <button
            type="button"
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
            onClick={() => {
              void handleCreateCategory();
            }}
          >
            Add category
          </button>
        </div>
        <div className="space-y-3">
          {categories.map((category, index) => (
            <div
              key={category.id}
              className="flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-3"
            >
              <input
                className="min-h-14 min-w-48 flex-1 rounded-lg border px-4 text-lg"
                value={renameDrafts[category.id] ?? category.name}
                onChange={(event) =>
                  setRenameDrafts((current) => ({
                    ...current,
                    [category.id]: event.target.value,
                  }))
                }
              />
              <input
                className="min-h-14 w-40 rounded-lg border px-4 text-lg"
                placeholder="HSN/SAC"
                inputMode="numeric"
                maxLength={8}
                value={hsnDrafts[category.id] ?? ""}
                onChange={(event) =>
                  setHsnDrafts((current) => ({
                    ...current,
                    [category.id]: hsnInput(event.target.value),
                  }))
                }
              />
              <button
                type="button"
                className="min-h-14 rounded-lg bg-stone-200 px-5 text-lg"
                onClick={() => {
                  void updateMenuCategory(category.id, {
                    hsnSac: hsnDrafts[category.id] ?? "",
                  })
                    .then(() => loadMenu())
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
              <span className="text-lg text-stone-600">
                Order {category.sortOrder}
                {category.isActive ? "" : " · inactive"}
              </span>
              <button
                type="button"
                className="min-h-14 rounded-lg bg-stone-900 px-5 text-lg text-white"
                onClick={() => {
                  void handleRenameCategory(category);
                }}
              >
                Rename
              </button>
              <button
                type="button"
                className="min-h-14 rounded-lg bg-stone-200 px-5 text-lg"
                disabled={index === 0}
                onClick={() => {
                  void handleMoveCategory(category, -1);
                }}
              >
                Up
              </button>
              <button
                type="button"
                className="min-h-14 rounded-lg bg-stone-200 px-5 text-lg"
                disabled={index === categories.length - 1}
                onClick={() => {
                  void handleMoveCategory(category, 1);
                }}
              >
                Down
              </button>
              {category.isActive ? (
                <button
                  type="button"
                  className="min-h-14 rounded-lg bg-stone-200 px-5 text-lg"
                  onClick={() => {
                    void handleDeactivateCategory(category);
                  }}
                >
                  Deactivate
                </button>
              ) : (
                <button
                  type="button"
                  className="min-h-14 rounded-lg bg-emerald-700 px-5 text-lg text-white"
                  onClick={() => {
                    void handleReactivateCategory(category);
                  }}
                >
                  Reactivate
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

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
            {categories
              .filter((category) => category.isActive || category.id === form.categoryId)
              .map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
                {category.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Price in rupees"
            inputMode="decimal"
            value={form.priceRupees}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                priceRupees: moneyInput(event.target.value),
              }))
            }
          />
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Tax percent"
            inputMode="decimal"
            value={form.taxPercent}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                taxPercent: percentInput(event.target.value),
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
                  ? "bg-accent text-on-accent"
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
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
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
                categoryId:
                  categories.find((category) => category.isActive)?.id ??
                  categories[0]?.id ??
                  "",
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
                        {formatRupees(item.pricePaise)} · tax{" "}
                        {bpsToPercent(item.taxRateBps)}%
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        className="min-h-14 rounded-lg border px-4 text-lg"
                        value={item.categoryId}
                        onChange={(event) => {
                          void handleMoveItem(item, event.target.value);
                        }}
                      >
                        {categories
                          .filter(
                            (row) => row.isActive || row.id === item.categoryId,
                          )
                          .map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.name}
                            </option>
                          ))}
                      </select>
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
