"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchMe, type AuthUser } from "../lib/api";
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
      } catch {
        if (!cancelled) {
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
    <div className="border-b border-stone-200 bg-white px-6 py-3 text-lg text-stone-700">
      {user.name} · {user.role.replace("_", " ")}
    </div>
  );
}
