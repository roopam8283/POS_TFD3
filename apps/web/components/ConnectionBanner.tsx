"use client";

import { useEffect, useState } from "react";
import { CONNECTION_EVENT } from "../lib/api";

export function ConnectionBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    function sync(): void {
      setOffline(!navigator.onLine);
    }

    function onConnection(event: Event): void {
      const detail = (event as CustomEvent<{ online: boolean }>).detail;
      if (detail && detail.online === false) {
        setOffline(true);
        return;
      }
      if (navigator.onLine) {
        setOffline(false);
      }
    }

    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    window.addEventListener(CONNECTION_EVENT, onConnection);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener(CONNECTION_EVENT, onConnection);
    };
  }, []);

  if (!offline) {
    return null;
  }

  return (
    <p className="bg-red-700 px-4 py-3 text-center text-lg text-white no-print">
      Connection lost. Check the local POS server and try again.
    </p>
  );
}
