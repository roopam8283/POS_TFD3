import type { ReactNode } from "react";

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-card bg-surface p-4 shadow-card ${className}`}>
      {children}
    </section>
  );
}
