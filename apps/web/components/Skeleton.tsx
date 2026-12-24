export function Skeleton({ className = "h-24" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-card bg-surface-2 ${className}`}
      aria-hidden="true"
    />
  );
}

export function PageSkeleton() {
  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
      <Skeleton className="mb-4 h-10 w-48" />
      <div className="grid gap-3 md:grid-cols-2">
        <Skeleton />
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </div>
    </main>
  );
}
