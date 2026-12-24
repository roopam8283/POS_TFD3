"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createExport,
  downloadExport,
  fetchExports,
  fetchMe,
  isManagerRole,
  type ExportRow,
} from "../../../lib/api";
import { ApprovalPinPopup } from "../../../components/ApprovalPinPopup";
import { formatDisplayDate } from "../../../lib/dates";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

const TYPES = [
  "sales",
  "payments",
  "refunds",
  "menu_items",
  "bookings",
  "booking_payments",
  "stays",
  "folios",
];

export default function ExportsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<ExportRow[]>([]);
  const [month, setMonth] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [types, setTypes] = useState<string[]>(["sales", "payments"]);
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [error, setError] = useState("");

  async function reload(): Promise<void> {
    const result = await fetchExports();
    setRows(result.exports);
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
        await reload();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Exports</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <section className="mb-6 rounded-lg bg-white p-4 shadow">
        <input
          className="mb-2 min-h-12 w-full rounded-lg border px-3 text-lg"
          placeholder="Month YYYY-MM"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
        <div className="mb-2 grid grid-cols-2 gap-2">
          <input
            className="min-h-12 rounded-lg border px-3"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
          <input
            className="min-h-12 rounded-lg border px-3"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
        <div className="mb-2 flex flex-wrap gap-2">
          {TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className={`min-h-12 rounded-lg px-3 ${
                types.includes(type) ? "bg-stone-900 text-white" : "bg-stone-200"
              }`}
              onClick={() =>
                setTypes((current) =>
                  current.includes(type)
                    ? current.filter((item) => item !== type)
                    : [...current, type],
                )
              }
            >
              {type}
            </button>
          ))}
        </div>
        <div className="mb-2 flex gap-2">
          {(["csv", "json"] as const).map((item) => (
            <button
              key={item}
              type="button"
              className={`min-h-12 rounded-lg px-4 ${
                format === item ? "bg-stone-900 text-white" : "bg-stone-200"
              }`}
              onClick={() => setFormat(item)}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="min-h-14 w-full rounded-lg bg-stone-900 text-lg text-white"
          onClick={() => setApprovalOpen(true)}
        >
          Create export
        </button>
      </section>
      <ApprovalPinPopup
        open={approvalOpen}
        title="Manager approval"
        onCancel={() => setApprovalOpen(false)}
        onApprove={(approved) => {
          setApprovalOpen(false);
          void createExport({
            month: month || undefined,
            from: from || undefined,
            to: to || undefined,
            types,
            format,
            approverUserId: approved.approverUserId,
            managerPin: approved.managerPin,
          })
            .then(() => {
              setError("");
              return reload();
            })
            .catch((exportError: unknown) => {
              setError(
                exportError instanceof Error
                  ? exportError.message
                  : "Export failed",
              );
            });
        }}
      />
      <section className="space-y-3">
        {rows.map((row) => (
          <div key={row.id} className="rounded-lg bg-white p-4 shadow">
            <p className="text-lg">
              {formatDisplayDate(row.rangeFrom)} to {formatDisplayDate(row.rangeTo)} · {row.format}
            </p>
            <button
              type="button"
              className="mt-2 min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void downloadExport(row.id, row.fileName);
              }}
            >
              Download
            </button>
          </div>
        ))}
      </section>
    </main>
  );
}
