"use client";

import type { ReactNode } from "react";
import { ConnectionBanner } from "./ConnectionBanner";
import { GuestModeGuard } from "./GuestModeGuard";
import { SessionHeader } from "./SessionHeader";
import { ThemeBoot } from "./ThemeBoot";
import { ToastProvider } from "./Toast";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <ThemeBoot />
      <GuestModeGuard>
        <ConnectionBanner />
        <SessionHeader />
        {children}
      </GuestModeGuard>
    </ToastProvider>
  );
}
