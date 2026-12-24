"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  GUEST_MODE_PATH,
  readGuestModeFlag,
  shouldBlockGuestNavigation,
} from "../lib/guest-mode";

export function GuestModeGuard() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    function enforce(): void {
      if (typeof window === "undefined") {
        return;
      }
      const active = readGuestModeFlag(window.sessionStorage);
      if (shouldBlockGuestNavigation(active, pathname)) {
        router.replace(GUEST_MODE_PATH);
      }
    }

    enforce();
    window.addEventListener("popstate", enforce);
    return () => {
      window.removeEventListener("popstate", enforce);
    };
  }, [pathname, router]);

  return null;
}
