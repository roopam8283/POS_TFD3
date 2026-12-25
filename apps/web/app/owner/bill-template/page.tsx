"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchBillTemplate,
  fetchMe,
  isOwnerRole,
  previewBillTemplate,
  printTestBill,
  restoreBillTemplate,
  saveBillSeries,
  saveBillTemplate,
  type BillTemplateSnapshot,
  type BillTemplateView,
} from "../../../lib/api";
import { PinDots, PinPad } from "../../../components/PinPad";
import { handleBootFailure } from "../../../lib/boot";
import { formatDisplayDateTime } from "../../../lib/dates";
import {
  fssaiInput,
  gstinInput,
  integerInput,
  isGstin,
  isPhoneNumber,
  phoneInput,
} from "../../../lib/input";
import { getSessionToken } from "../../../lib/session";

const ZONES = [
  { code: "ground_dining", label: "Ground dining" },
  { code: "outdoor_stall", label: "Outdoor stall" },
  { code: "banquet", label: "Banquet" },
  { code: "rooms", label: "Rooms" },
] as const;

const TOGGLE_LABELS: Array<{
  key: keyof BillTemplateSnapshot["toggles"];
  label: string;
}> = [
  { key: "serialColumn", label: "S.N column" },
  { key: "guestName", label: "Guest name" },
  { key: "waiter", label: "Waiter" },
  { key: "table", label: "Table" },
  { key: "taxBreakup", label: "Tax breakup" },
  { key: "paymentLines", label: "Payment lines" },
  { key: "signatory", label: "Signatory" },
  { key: "hsnSac", label: "HSN/SAC" },
];

export default function BillTemplatePage() {
  const router = useRouter();
  const [ownerId, setOwnerId] = useState("");
  const [view, setView] = useState<BillTemplateView | null>(null);
  const [snapshot, setSnapshot] = useState<BillTemplateSnapshot | null>(null);
  const [zoneCode, setZoneCode] = useState<(typeof ZONES)[number]["code"]>(
    "ground_dining",
  );
  const [preview, setPreview] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [error, setError] = useState("");
  const [seriesMode, setSeriesMode] = useState<"shared" | "per_zone">("shared");
  const [prefix, setPrefix] = useState("");
  const [startNumber, setStartNumber] = useState("1");
  const [zonePrefixes, setZonePrefixes] = useState<Record<string, string>>({
    ground_dining: "Top",
    outdoor_stall: "Top",
    banquet: "Ban",
    rooms: "Room",
  });

  async function load(): Promise<void> {
    const result = await fetchBillTemplate();
    setView(result);
    setSnapshot(result.snapshot);
    setSeriesMode(result.series.mode === "per_zone" ? "per_zone" : "shared");
    setPrefix(result.series.prefix);
    setStartNumber(String(result.series.startNumber));
    setZonePrefixes({
      ground_dining: result.series.zonePrefixes.ground_dining ?? "Top",
      outdoor_stall: result.series.zonePrefixes.outdoor_stall ?? "Top",
      banquet: result.series.zonePrefixes.banquet ?? "Ban",
      rooms: result.series.zonePrefixes.rooms ?? "Room",
    });
    const slip = await previewBillTemplate({
      zoneCode: "ground_dining",
      snapshot: result.snapshot,
    });
    setPreview(slip.text);
  }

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
        setOwnerId(me.user.id);
        await load();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  async function refreshPreview(
    nextZone = zoneCode,
    nextSnapshot = snapshot,
  ): Promise<void> {
    if (!nextSnapshot) {
      return;
    }
    const slip = await previewBillTemplate({
      zoneCode: nextZone,
      snapshot: nextSnapshot,
    });
    setPreview(slip.text);
  }

  if (!snapshot || !view) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Bill template</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg bg-white p-4 shadow">
          <h2 className="mb-4 text-2xl font-semibold">Layout</h2>
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.title}
            onChange={(event) =>
              setSnapshot({ ...snapshot, title: event.target.value })
            }
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.businessName}
            onChange={(event) =>
              setSnapshot({ ...snapshot, businessName: event.target.value })
            }
          />
          <textarea
            className="mb-2 min-h-20 w-full rounded-lg border px-3 py-2"
            value={snapshot.addressLines.join("\n")}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                addressLines: event.target.value.split("\n"),
              })
            }
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            placeholder="Phone"
            inputMode="numeric"
            maxLength={10}
            pattern="[0-9]*"
            value={snapshot.phones}
            onChange={(event) =>
              setSnapshot({ ...snapshot, phones: phoneInput(event.target.value) })
            }
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            placeholder="GSTIN"
            maxLength={15}
            value={snapshot.gstin}
            onChange={(event) =>
              setSnapshot({ ...snapshot, gstin: gstinInput(event.target.value) })
            }
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            placeholder="FSSAI"
            inputMode="numeric"
            maxLength={14}
            value={snapshot.fssai}
            onChange={(event) =>
              setSnapshot({ ...snapshot, fssai: fssaiInput(event.target.value) })
            }
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            placeholder="Footer text"
            value={snapshot.footerText}
            onChange={(event) =>
              setSnapshot({ ...snapshot, footerText: event.target.value })
            }
          />
          <input
            className="mb-4 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.signatoryLine}
            onChange={(event) =>
              setSnapshot({ ...snapshot, signatoryLine: event.target.value })
            }
          />

          <div className="mb-4 grid gap-2 md:grid-cols-2">
            {TOGGLE_LABELS.map((toggle) => (
              <label key={toggle.key} className="flex items-center gap-2 text-lg">
                <input
                  type="checkbox"
                  checked={snapshot.toggles[toggle.key]}
                  onChange={(event) =>
                    setSnapshot({
                      ...snapshot,
                      toggles: {
                        ...snapshot.toggles,
                        [toggle.key]: event.target.checked,
                      },
                    })
                  }
                />
                {toggle.label}
              </label>
            ))}
          </div>

          <label className="mb-2 flex items-center gap-2 text-lg">
            <input
              type="checkbox"
              checked={snapshot.style.nameBoxed}
              onChange={(event) =>
                setSnapshot({
                  ...snapshot,
                  style: { ...snapshot.style, nameBoxed: event.target.checked },
                })
              }
            />
            Boxed business name
          </label>
          <label className="mb-2 flex items-center gap-2 text-lg">
            <input
              type="checkbox"
              checked={snapshot.style.nameAsRaster}
              onChange={(event) =>
                setSnapshot({
                  ...snapshot,
                  style: {
                    ...snapshot.style,
                    nameAsRaster: event.target.checked,
                  },
                })
              }
            />
            Raster business name
          </label>
          <select
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.style.nameSize}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: {
                  ...snapshot.style,
                  nameSize: event.target.value as BillTemplateSnapshot["style"]["nameSize"],
                },
              })
            }
          >
            <option value="normal">Name size normal</option>
            <option value="double">Name size double</option>
            <option value="double_height">Name size double-height</option>
          </select>
          <select
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.style.totalSize}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: {
                  ...snapshot.style,
                  totalSize: event.target.value as BillTemplateSnapshot["style"]["totalSize"],
                },
              })
            }
          >
            <option value="normal">Total size normal</option>
            <option value="double">Total size double</option>
            <option value="double_height">Total size double-height</option>
          </select>
          <select
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.style.currencyMode}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: {
                  ...snapshot.style,
                  currencyMode: event.target
                    .value as BillTemplateSnapshot["style"]["currencyMode"],
                },
              })
            }
          >
            <option value="rs">Currency Rs.</option>
            <option value="symbol">Currency symbol</option>
            <option value="none">Currency none</option>
          </select>
          <select
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.style.roomNightsMode}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: {
                  ...snapshot.style,
                  roomNightsMode: event.target
                    .value as BillTemplateSnapshot["style"]["roomNightsMode"],
                },
              })
            }
          >
            <option value="per_night">Room nights: one line per night</option>
            <option value="summarised">Room nights: summarised line</option>
          </select>
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.style.dividerChar}
            maxLength={1}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: { ...snapshot.style, dividerChar: event.target.value },
              })
            }
          />
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            inputMode="numeric"
            value={snapshot.style.copies}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: {
                  ...snapshot.style,
                  copies: Number(integerInput(event.target.value, 2)) || 1,
                },
              })
            }
          />
          <select
            className="mb-4 min-h-12 w-full rounded-lg border px-3"
            value={snapshot.style.paperWidthChars}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                style: {
                  ...snapshot.style,
                  paperWidthChars: Number(event.target.value) === 48 ? 48 : 42,
                },
              })
            }
          >
            <option value={42}>Paper width 42</option>
            <option value={48}>Paper width 48</option>
          </select>

          <h3 className="mb-2 text-xl font-semibold">Zone override</h3>
          <select
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            value={zoneCode}
            onChange={(event) => {
              const next = event.target.value as typeof zoneCode;
              setZoneCode(next);
              void refreshPreview(next, snapshot);
            }}
          >
            {ZONES.map((zone) => (
              <option key={zone.code} value={zone.code}>
                {zone.label}
              </option>
            ))}
          </select>
          <input
            className="mb-2 min-h-12 w-full rounded-lg border px-3"
            placeholder="Zone footer override"
            value={snapshot.zoneOverrides[zoneCode]?.footerText ?? ""}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                zoneOverrides: {
                  ...snapshot.zoneOverrides,
                  [zoneCode]: {
                    ...snapshot.zoneOverrides[zoneCode],
                    footerText: event.target.value,
                  },
                },
              })
            }
          />
          <input
            className="mb-4 min-h-12 w-full rounded-lg border px-3"
            inputMode="numeric"
            placeholder="Zone copies"
            value={snapshot.zoneOverrides[zoneCode]?.copies ?? ""}
            onChange={(event) =>
              setSnapshot({
                ...snapshot,
                zoneOverrides: {
                  ...snapshot.zoneOverrides,
                  [zoneCode]: {
                    ...snapshot.zoneOverrides[zoneCode],
                    copies: event.target.value
                      ? Number(integerInput(event.target.value, 2))
                      : undefined,
                  },
                },
              })
            }
          />

          <p className="mb-2 text-lg">Owner PIN</p>
          <PinDots value={ownerPin} />
          <div className="mb-3 flex justify-center">
            <PinPad value={ownerPin} onChange={setOwnerPin} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void refreshPreview().catch((previewError: unknown) => {
                  setError(
                    previewError instanceof Error
                      ? previewError.message
                      : "Preview failed",
                  );
                });
              }}
            >
              Refresh preview
            </button>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void printTestBill({ zoneCode, snapshot })
                  .then((result) => setPreview(result.text))
                  .catch((printError: unknown) => {
                    setError(
                      printError instanceof Error
                        ? printError.message
                        : "Test print failed",
                    );
                  });
              }}
            >
              Print test bill
            </button>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
              onClick={() => {
                if (snapshot.phones && !isPhoneNumber(snapshot.phones)) {
                  setError("Enter a 10-digit phone number");
                  return;
                }
                if (!isGstin(snapshot.gstin)) {
                  setError("Enter a 15-character GSTIN");
                  return;
                }
                if (snapshot.fssai && snapshot.fssai.length !== 14) {
                  setError("Enter a 14-digit FSSAI number");
                  return;
                }
                void saveBillTemplate({
                  snapshot: {
                    ...snapshot,
                    phones: snapshot.phones,
                    gstin: snapshot.gstin,
                    fssai: snapshot.fssai,
                    style: snapshot.style,
                  },
                  phone: snapshot.phones,
                  gstin: snapshot.gstin,
                  fssai: snapshot.fssai,
                  paperWidthChars: snapshot.style.paperWidthChars,
                  approverUserId: ownerId,
                  managerPin: ownerPin,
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
              Save template
            </button>
          </div>
        </section>

        <section className="rounded-lg bg-white p-4 shadow">
          <h2 className="mb-4 text-2xl font-semibold">Preview</h2>
          <pre className="overflow-x-auto whitespace-pre rounded-lg bg-stone-50 p-4 font-mono text-sm">
            {preview}
          </pre>
        </section>
      </div>

      <section className="mt-6 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">Bill numbers</h2>
        <p className="mb-2 text-lg">
          Year {view.series.financialYear}.{" "}
          {view.series.locked
            ? "Locked until 1 April."
            : "Can be changed until the first bill of this year."}
        </p>
        <p className="mb-4 text-lg">
          Next:{" "}
          {Object.entries(view.series.nextNumbers)
            .map(([key, value]) => `${key} ${value}`)
            .join(" · ")}
        </p>
        <select
          className="mb-2 min-h-12 w-full rounded-lg border px-3"
          value={seriesMode}
          disabled={view.series.locked}
          onChange={(event) =>
            setSeriesMode(event.target.value as "shared" | "per_zone")
          }
        >
          <option value="shared">One shared series</option>
          <option value="per_zone">Per-zone series</option>
        </select>
        <input
          className="mb-2 min-h-12 w-full rounded-lg border px-3"
          placeholder="Shared prefix"
          value={prefix}
          disabled={view.series.locked}
          onChange={(event) => setPrefix(event.target.value)}
        />
        <input
          className="mb-2 min-h-12 w-full rounded-lg border px-3"
          placeholder="Starting number"
          inputMode="numeric"
          value={startNumber}
          disabled={view.series.locked}
          onChange={(event) => setStartNumber(integerInput(event.target.value, 8))}
        />
        {seriesMode === "per_zone"
          ? ZONES.map((zone) => (
              <input
                key={zone.code}
                className="mb-2 min-h-12 w-full rounded-lg border px-3"
                placeholder={`${zone.label} prefix`}
                value={zonePrefixes[zone.code] ?? ""}
                disabled={view.series.locked}
                onChange={(event) =>
                  setZonePrefixes({
                    ...zonePrefixes,
                    [zone.code]: event.target.value,
                  })
                }
              />
            ))
          : null}
        <button
          type="button"
          className="min-h-12 rounded-lg bg-stone-900 px-4 text-white"
          disabled={view.series.locked}
          onClick={() => {
            void saveBillSeries({
              mode: seriesMode,
              prefix,
              startNumber: Number(startNumber) || 1,
              zonePrefixes,
              approverUserId: ownerId,
              managerPin: ownerPin,
            })
              .then(() => load())
              .catch((seriesError: unknown) => {
                setError(
                  seriesError instanceof Error
                    ? seriesError.message
                    : "Series save failed",
                );
              });
          }}
        >
          Save series
        </button>
      </section>

      <section className="mt-6 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">Versions</h2>
        {view.versions.map((version) => (
          <div
            key={version.id}
            className="mb-2 flex items-center justify-between gap-3"
          >
            <p className="text-lg">
              Version {version.versionNumber} · {version.createdByName ?? "Seed"} ·{" "}
              {formatDisplayDateTime(version.createdAt)}
            </p>
            <button
              type="button"
              className="min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void restoreBillTemplate({
                  versionId: version.id,
                  approverUserId: ownerId,
                  managerPin: ownerPin,
                })
                  .then(() => load())
                  .catch((restoreError: unknown) => {
                    setError(
                      restoreError instanceof Error
                        ? restoreError.message
                        : "Restore failed",
                    );
                  });
              }}
            >
              Restore
            </button>
          </div>
        ))}
      </section>
    </main>
  );
}
