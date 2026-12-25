"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  canReadShift,
  fetchCurrentShift,
  fetchFailedPrintCount,
  fetchMe,
  isManagerRole,
  type AuthUser,
} from "../lib/api";
import { isUnauthorizedError } from "../lib/errors";
import { applyKitchenThemeIfNeeded } from "../lib/theme";
import { HomeIcon } from "./icons";
import {
  clearSessionToken,
  getSessionToken,
  SESSION_CHANGED_EVENT,
} from "../lib/session";

export function SessionHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [renderedToken, setRenderedToken] = useState<string | null>(null);
  const [shiftLabel, setShiftLabel] = useState("");
  const [failedPrints, setFailedPrints] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function refresh(): Promise<void> {
      if (pathname === "/") {
        setUser(null);
        setRenderedToken(null);
        return;
      }

      const token = getSessionToken();
      if (!token) {
        setUser(null);
        router.replace("/");
        return;
      }

      try {
        const me = await fetchMe();
        if (cancelled) {
          return;
        }
        if (getSessionToken() !== token) {
          clearSessionToken();
          setUser(null);
          router.replace("/");
          return;
        }
        setRenderedToken(token);
        setUser(me.user);
        applyKitchenThemeIfNeeded(me.user.role);

        const failed = await fetchFailedPrintCount();
        if (!cancelled) {
          setFailedPrints(failed.failedCount);
        }

        if (canReadShift(me.user.role)) {
          const shift = await fetchCurrentShift();
          if (!cancelled) {
            setShiftLabel(shift.shift ? "Shift open" : "Shift closed");
          }
        } else if (!cancelled) {
          setShiftLabel("");
        }
      } catch (error) {
        if (!cancelled && isUnauthorizedError(error)) {
          clearSessionToken();
          setUser(null);
          router.replace("/");
        }
      }
    }

    function onVisible(): void {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }

    function onTokenChange(): void {
      const current = getSessionToken();
      if (pathname !== "/" && renderedToken && current !== renderedToken) {
        clearSessionToken();
        setUser(null);
        router.replace("/");
        return;
      }
      void refresh();
    }

    void refresh();
    window.addEventListener("pageshow", onTokenChange);
    window.addEventListener(SESSION_CHANGED_EVENT, onTokenChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", onTokenChange);
      window.removeEventListener(SESSION_CHANGED_EVENT, onTokenChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname, renderedToken, router]);

  if (!user || pathname === "/" || pathname === "/guest-rooms") {
    return null;
  }

  return (
    <header className="no-print border-b border-line bg-surface px-4 py-3 text-base text-muted md:px-6 md:text-lg">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium text-ink">{user.name}</span>
        <span>{user.role.replace("_", " ")}</span>
        {user.outletName ? <span>{user.outletName}</span> : null}
        {shiftLabel ? <span>{shiftLabel}</span> : null}
        {pathname !== "/home" ? (
          <button
            type="button"
            className="ml-auto inline-flex min-h-12 items-center gap-2 rounded-card bg-surface-2 px-3 text-ink"
            onClick={() => router.push("/home")}
          >
            <HomeIcon />
            Home
          </button>
        ) : null}
      </div>
      {failedPrints > 0 ? (
        <button
          type="button"
          className="mt-2 min-h-12 w-full rounded-lg bg-red-700 px-4 text-left text-lg text-white"
          onClick={() =>
            router.push(isManagerRole(user.role) ? "/manager/print" : "/tables")
          }
        >
          {failedPrints} print job{failedPrints === 1 ? "" : "s"} failed
        </button>
      ) : null}
    </header>
  );
}
