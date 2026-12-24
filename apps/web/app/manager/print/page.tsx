"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StatusBadge } from "../../../components/StatusBadge";
import { useToast } from "../../../components/Toast";
import {
  fetchMe,
  fetchPrintJobs,
  isManagerRole,
  reprintPrintJob,
  retryPrintJob,
  type PrintJobView,
} from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import { errorMessage } from "../../../lib/errors";
import { getSessionToken } from "../../../lib/session";

export default function PrintStatusPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [jobs, setJobs] = useState<PrintJobView[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");

  async function loadJobs(): Promise<void> {
    const result = await fetchPrintJobs();
    setJobs(result.jobs);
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
        await loadJobs();
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
      }
    }

    void boot();
  }, [router]);

  const failed = jobs.filter((job) => job.status === "failed");
  const queued = jobs.filter(
    (job) => job.status === "queued" || job.status === "printing",
  );
  const recent = jobs.filter(
    (job) => job.status === "printed" || job.status === "failed",
  );

  if (loading) {
    return (
      <main className="min-h-screen bg-stone-100 p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-100 p-4 sm:p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Print status</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <section className="mb-6">
        <h2 className="mb-3 text-2xl font-semibold">Failed</h2>
        {failed.length === 0 ? (
          <p className="text-lg text-stone-600">No failed print jobs.</p>
        ) : (
          failed.map((job) => (
            <div key={job.id} className="mb-3 rounded-lg bg-white p-4 shadow">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={job.status} />
                <p className="text-lg">
                  {job.jobType} · {job.printerName ?? "No printer"} · {job.lastError}
                </p>
              </div>
              <button
                type="button"
                className="mt-2 min-h-12 rounded-lg bg-stone-900 px-4 text-white disabled:bg-stone-400"
                disabled={busyId === job.id}
                onClick={() => {
                  setBusyId(job.id);
                  void retryPrintJob(job.id)
                    .then(() => {
                      showToast("Retry queued");
                      return loadJobs();
                    })
                    .catch((retryError: unknown) => {
                      setError(errorMessage(retryError, "Retry failed"));
                    })
                    .finally(() => setBusyId(""));
                }}
              >
                Retry
              </button>
            </div>
          ))
        )}
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-2xl font-semibold">Queued</h2>
        {queued.length === 0 ? (
          <p className="text-lg text-stone-600">No queued print jobs.</p>
        ) : (
          queued.map((job) => (
            <p key={job.id} className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-white p-4 text-lg shadow">
              <StatusBadge status={job.status} />
              {job.jobType} · {job.printerName ?? "No printer"}
            </p>
          ))
        )}
      </section>

      <section>
        <h2 className="mb-3 text-2xl font-semibold">Recent</h2>
        {recent.length === 0 ? (
          <p className="text-lg text-stone-600">No recent print jobs.</p>
        ) : (
          recent.map((job) => (
            <div key={job.id} className="mb-3 rounded-lg bg-white p-4 shadow">
              <p className="flex flex-wrap items-center gap-2 text-lg">
                <StatusBadge status={job.status} />
                {job.jobType}
                {job.isDuplicate ? " · DUPLICATE" : ""}
              </p>
              <button
                type="button"
                className="mt-2 min-h-12 rounded-lg bg-stone-200 px-4 disabled:opacity-60"
                disabled={busyId === job.id}
                onClick={() => {
                  setBusyId(job.id);
                  void reprintPrintJob(job.id)
                    .then(() => {
                      showToast("Reprint queued");
                      return loadJobs();
                    })
                    .catch((reprintError: unknown) => {
                      setError(errorMessage(reprintError, "Reprint failed"));
                    })
                    .finally(() => setBusyId(""));
                }}
              >
                Reprint
              </button>
            </div>
          ))
        )}
      </section>
    </main>
  );
}
