"use client";

import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, useState, type ReactNode } from "react";
import {
  GUEST_MODE_PATH,
  readGuestModeActive,
  shouldBlockGuestNavigation,
} from "../lib/guest-mode";

export function GuestModeGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [blocked, setBlocked] = useState(false);

  useLayoutEffect(() => {
    function enforce(): void {
      const active = readGuestModeActive();
      const shouldBlock = shouldBlockGuestNavigation(active, pathname);
      setBlocked(shouldBlock);
      if (shouldBlock) {
        router.replace(GUEST_MODE_PATH);
      }
    }

    enforce();
    window.addEventListener("popstate", enforce);
    window.addEventListener("storage", enforce);
    return () => {
      window.removeEventListener("popstate", enforce);
      window.removeEventListener("storage", enforce);
    };
  }, [pathname, router]);

  if (blocked) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-950 text-white">
        <p className="text-2xl">Loading…</p>
      </main>
    );
  }

  return <>{children}</>;
}
