"use client";

import type { ReactNode } from "react";

export function Modal({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  if (!open) {
    return null;
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center no-print">
      <div className="my-4 w-full max-w-md rounded-card bg-surface p-5 shadow-card">
        {children}
      </div>
    </div>
  );
}
