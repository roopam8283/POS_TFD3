"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchBackupStatus,
  fetchMe,
  isManagerRole,
  type BackupStatus,
} from "../../../lib/api";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

export default function BackupPage() {
  const router = useRouter();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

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
        setStatus(await fetchBackupStatus());
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
      }
    }
    void boot();
  }, [router]);

  return (
    <main className="min-h-screen bg-stone-100 p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Backups</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {loading ? <p className="mb-4 text-lg">Loading…</p> : null}
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      {status?.alert ? (
        <p className="mb-4 rounded-lg bg-red-700 p-4 text-lg text-white">
          {status.alert === "failed"
            ? "The last backup failed"
            : "No successful backup in the last 24 hours"}
        </p>
      ) : null}
      {status?.last ? (
        <section className="rounded-lg bg-white p-4 shadow">
          <p className="text-lg">Result {status.last.status}</p>
          <p className="text-lg">File {status.last.fileName || "—"}</p>
          <p className="text-lg">Size {status.last.sizeBytes} bytes</p>
          {status.last.error ? (
            <p className="text-lg text-red-700">{status.last.error}</p>
          ) : null}
        </section>
      ) : (
        <p className="text-lg">No backup has run yet.</p>
      )}
    </main>
  );
}
