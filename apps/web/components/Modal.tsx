"use client";

import type { ReactNode } from "react";

export function Modal({
  open,
  children,
  wide = false,
}: {
  open: boolean;
  children: ReactNode;
  wide?: boolean;
}) {
  if (!open) {
    return null;
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center no-print">
      <div
        className={`my-4 w-full rounded-card bg-surface p-5 shadow-card ${
          wide ? "max-w-2xl" : "max-w-md"
        }`}
      >
        {children}
      </div>
    </div>
  );
}
