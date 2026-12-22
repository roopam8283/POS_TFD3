"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  fetchMe,
  fetchPrintJobs,
  isManagerRole,
  reprintPrintJob,
  retryPrintJob,
  type PrintJobView,
} from "../../../lib/api";
import { clearSessionToken, getSessionToken } from "../../../lib/session";

export default function PrintStatusPage() {
  const router = useRouter();
  const [jobs, setJobs] = useState<PrintJobView[]>([]);
  const [error, setError] = useState("");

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
      } catch {
        clearSessionToken();
        router.replace("/");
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

  return (
    <main className="min-h-screen bg-stone-100 p-6">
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
        {failed.map((job) => (
          <div key={job.id} className="mb-3 rounded-lg bg-white p-4 shadow">
            <p className="text-lg">
              {job.jobType} · {job.printerName ?? "No printer"} · {job.lastError}
            </p>
            <button
              type="button"
              className="mt-2 min-h-12 rounded-lg bg-stone-900 px-4 text-white"
              onClick={() => {
                void retryPrintJob(job.id)
                  .then(() => loadJobs())
                  .catch((retryError: unknown) => {
                    setError(
                      retryError instanceof Error
                        ? retryError.message
                        : "Retry failed",
                    );
                  });
              }}
            >
              Retry
            </button>
          </div>
        ))}
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-2xl font-semibold">Queued</h2>
        {queued.map((job) => (
          <p key={job.id} className="mb-2 rounded-lg bg-white p-4 text-lg shadow">
            {job.jobType} · {job.status} · {job.printerName ?? "No printer"}
          </p>
        ))}
      </section>

      <section>
        <h2 className="mb-3 text-2xl font-semibold">Recent</h2>
        {recent.map((job) => (
          <div key={job.id} className="mb-3 rounded-lg bg-white p-4 shadow">
            <p className="text-lg">
              {job.jobType} · {job.status}
              {job.isDuplicate ? " · DUPLICATE" : ""}
            </p>
            <button
              type="button"
              className="mt-2 min-h-12 rounded-lg bg-stone-200 px-4"
              onClick={() => {
                void reprintPrintJob(job.id)
                  .then(() => loadJobs())
                  .catch((reprintError: unknown) => {
                    setError(
                      reprintError instanceof Error
                        ? reprintError.message
                        : "Reprint failed",
                    );
                  });
              }}
            >
              Reprint
            </button>
          </div>
        ))}
      </section>
    </main>
  );
}
