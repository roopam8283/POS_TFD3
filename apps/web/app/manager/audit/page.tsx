"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchAuditLog,
  fetchMe,
  fetchStaff,
  isManagerRole,
  type AuditEntry,
  type StaffMember,
} from "../../../lib/api";
import { List } from "../../../components/List";
import { formatDisplayDateTime } from "../../../lib/dates";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

export default function AuditLogPage() {
  const router = useRouter();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [userId, setUserId] = useState("");
  const [action, setAction] = useState("");
  const [error, setError] = useState("");

  async function load(): Promise<void> {
    const result = await fetchAuditLog({
      from: from || undefined,
      to: to || undefined,
      userId: userId || undefined,
      action: action || undefined,
    });
    setEntries(result.entries);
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
        const staffList = await fetchStaff();
        setStaff(staffList.staff);
        await load();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }
    void boot();
  }, [router]);

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Audit log</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <div className="mb-4 grid gap-2 md:grid-cols-4">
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
        <select
          className="min-h-12 rounded-lg border px-3"
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
        >
          <option value="">All users</option>
          {staff.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
        <input
          className="min-h-12 rounded-lg border px-3"
          placeholder="Action"
          value={action}
          onChange={(event) => setAction(event.target.value)}
        />
      </div>
      <button
        type="button"
        className="mb-4 min-h-12 rounded-lg bg-stone-900 px-5 text-white"
        onClick={() => {
          void load().catch((loadError: unknown) => {
            setError(
              loadError instanceof Error ? loadError.message : "Load failed",
            );
          });
        }}
      >
        Filter
      </button>
      <List
        items={entries}
        empty="No audit entries match these filters."
        renderItem={(entry) => (
          <div key={entry.id} className="rounded-lg bg-white p-3 shadow">
            <p className="text-lg">
              {entry.action} · {entry.actor?.name ?? "System"}
            </p>
            <p className="text-stone-600">{formatDisplayDateTime(entry.createdAt)}</p>
          </div>
        )}
      />
    </main>
  );
}
