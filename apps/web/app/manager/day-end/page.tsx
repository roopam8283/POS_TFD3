"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  closeDayEnd,
  fetchDayEnd,
  fetchMe,
  isManagerRole,
  printDayEnd,
  type DayEndReport,
} from "../../../lib/api";
import { formatDisplayDate } from "../../../lib/dates";
import { formatRupees } from "../../../lib/money";
import { getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";

export default function DayEndPage() {
  const router = useRouter();
  const [closed, setClosed] = useState(false);
  const [report, setReport] = useState<DayEndReport | null>(null);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [error, setError] = useState("");

  async function reload(): Promise<void> {
    const result = await fetchDayEnd();
    setClosed(result.closed);
    setReport(result.report);
    setBlockers([
      ...result.blockers.openOrders.map(
        (order) => `Order ${order.orderNumber} is ${order.status}`,
      ),
      ...result.blockers.openShifts.map((shift) => `Shift ${shift.id} is open`),
    ]);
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
        <h1 className="text-3xl font-semibold">Day-end close</h1>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white px-5 text-lg shadow"
          onClick={() => router.push("/manager/menu")}
        >
          Back
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      {blockers.length > 0 ? (
        <section className="mb-4 rounded-lg bg-red-50 p-4">
          {blockers.map((line) => (
            <p key={line} className="text-lg text-red-800">
              {line}
            </p>
          ))}
        </section>
      ) : null}
      {report ? (
        <section className="mb-4 rounded-lg bg-white p-4 shadow">
          <p className="text-lg">Date {formatDisplayDate(report.businessDate)}</p>
          <p className="text-lg">Bills {report.billCount}</p>
          <p className="text-lg">Sales {formatRupees(report.salesPaise)}</p>
          <p className="text-lg">
            Discounts {formatRupees(report.discountPaise)}
          </p>
          <p className="text-lg">Voids {report.voidCount}</p>
          <p className="text-lg">Refunds {formatRupees(report.refundPaise)}</p>
          {Object.entries(report.byPaymentMode).map(([mode, amount]) => (
            <p key={mode} className="text-lg">
              {mode} {formatRupees(amount)}
            </p>
          ))}
          {report.shifts.map((shift) => (
            <p key={shift.id} className="text-lg">
              Shift difference {formatRupees(shift.differencePaise ?? 0)}
            </p>
          ))}
        </section>
      ) : null}
      <div className="grid gap-2">
        <button
          type="button"
          className="min-h-14 rounded-lg bg-stone-900 text-lg text-white"
          disabled={closed}
          onClick={() => {
            void closeDayEnd()
              .then(() => reload())
              .catch((closeError: unknown) => {
                setError(
                  closeError instanceof Error
                    ? closeError.message
                    : "Close failed",
                );
              });
          }}
        >
          {closed ? "Day closed" : "Close day"}
        </button>
        <button
          type="button"
          className="min-h-14 rounded-lg bg-white text-lg shadow"
          onClick={() => {
            void printDayEnd().catch((printError: unknown) => {
              setError(
                printError instanceof Error
                  ? printError.message
                  : "Print failed",
              );
            });
          }}
        >
          Print report
        </button>
        <button
          type="button"
          className="no-print min-h-14 rounded-lg bg-white text-lg shadow"
          onClick={() => window.print()}
        >
          Print this page
        </button>
      </div>
    </main>
  );
}
