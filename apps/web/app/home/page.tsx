"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "../../components/Card";
import { PageSkeleton } from "../../components/Skeleton";
import {
  canManageBookings,
  canManageStays,
  canReadShift,
  canShowRooms,
  canTakeOrders,
  canTakePayment,
  fetchBackupStatus,
  fetchCurrentShift,
  fetchDayEnd,
  fetchFailedPrintCount,
  fetchMe,
  isManagerRole,
  isOwnerRole,
  logout,
  type AuthUser,
} from "../../lib/api";
import { handleBootFailure } from "../../lib/boot";
import { formatRupees } from "../../lib/money";
import { clearSessionToken, getSessionToken } from "../../lib/session";

type Shortcut = { href: string; label: string };

function shortcutsFor(user: AuthUser): Shortcut[] {
  const items: Shortcut[] = [];
  if (canTakeOrders(user.role)) {
    items.push({ href: "/tables", label: "Tables" });
    items.push({ href: "/stall", label: "Stall" });
  }
  if (canManageStays(user.role)) {
    items.push({ href: "/rooms", label: "Rooms" });
  }
  if (canManageBookings(user.role)) {
    items.push({ href: "/bookings", label: "Bookings" });
  }
  if (canTakePayment(user.role) || user.role === "front_desk") {
    items.push({ href: "/shift", label: "Shift" });
  }
  if (canShowRooms(user.role)) {
    items.push({ href: "/guest-rooms", label: "Show rooms" });
  }
  items.push({ href: "/menu", label: "Menu" });
  if (isManagerRole(user.role)) {
    items.push({ href: "/manager/menu", label: "Menu setup" });
    items.push({ href: "/manager/print", label: "Print" });
    items.push({ href: "/manager/day-end", label: "Day-end" });
    items.push({ href: "/manager/appearance", label: "Appearance" });
  }
  if (isOwnerRole(user.role)) {
    items.push({ href: "/manager/staff", label: "Staff" });
    items.push({ href: "/owner/bill-template", label: "Bill template" });
  }
  return items;
}

export default function HomeHubPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sales, setSales] = useState<number | null>(null);
  const [openOrders, setOpenOrders] = useState<number | null>(null);
  const [failedPrints, setFailedPrints] = useState<number | null>(null);
  const [backupLabel, setBackupLabel] = useState("");
  const [shiftLabel, setShiftLabel] = useState("");

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        setUser(me.user);
        const failed = await fetchFailedPrintCount();
        setFailedPrints(failed.failedCount);
        if (canReadShift(me.user.role)) {
          const shift = await fetchCurrentShift();
          setShiftLabel(shift.shift ? "Open" : "Closed");
        }
        if (isManagerRole(me.user.role)) {
          const day = await fetchDayEnd();
          setSales(day.report.salesPaise);
          setOpenOrders(day.blockers.openOrders.length);
          const backup = await fetchBackupStatus();
          setBackupLabel(
            backup.alert === "failed"
              ? "Last backup failed"
              : backup.alert === "missing"
                ? "No backup in 24 hours"
                : backup.last?.finishedAt
                  ? "Backup ok"
                  : "No backup yet",
          );
        }
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      } finally {
        setLoading(false);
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

  if (loading) {
    return <PageSkeleton />;
  }

  if (!user) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg text-red-700">{error || "Could not load home."}</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Home</h1>
        <button
          type="button"
          className="min-h-12 rounded-card bg-accent px-4 text-lg text-on-accent"
          onClick={() => {
            void handleLogout();
          }}
        >
          Logout
        </button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {sales !== null ? (
          <Card>
            <p className="text-muted">Today sales</p>
            <p className="text-2xl font-semibold">{formatRupees(sales)}</p>
          </Card>
        ) : null}
        {openOrders !== null ? (
          <Card>
            <p className="text-muted">Open orders</p>
            <p className="text-2xl font-semibold">{openOrders}</p>
          </Card>
        ) : null}
        {failedPrints !== null ? (
          <Card>
            <p className="text-muted">Failed prints</p>
            <p className="text-2xl font-semibold">{failedPrints}</p>
          </Card>
        ) : null}
        {backupLabel ? (
          <Card>
            <p className="text-muted">Last backup</p>
            <p className="text-xl font-semibold">{backupLabel}</p>
          </Card>
        ) : null}
        {shiftLabel ? (
          <Card>
            <p className="text-muted">Shift</p>
            <p className="text-2xl font-semibold">{shiftLabel}</p>
          </Card>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shortcutsFor(user).map((item) => (
          <button
            key={item.href}
            type="button"
            className="min-h-24 rounded-card bg-surface p-5 text-left text-2xl font-semibold shadow-card"
            onClick={() => router.push(item.href)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </main>
  );
}
