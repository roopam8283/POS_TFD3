const STYLES: Record<string, string> = {
  free: "bg-emerald-100 text-emerald-900",
  vacant: "bg-emerald-100 text-emerald-900",
  available: "bg-emerald-100 text-emerald-900",
  printed: "bg-emerald-100 text-emerald-900",
  confirmed: "bg-emerald-100 text-emerald-900",
  occupied: "bg-amber-200 text-amber-950",
  few_left: "bg-amber-200 text-amber-950",
  queued: "bg-amber-200 text-amber-950",
  printing: "bg-amber-200 text-amber-950",
  enquiry: "bg-amber-200 text-amber-950",
  billed: "bg-amber-200 text-amber-950",
  cleaning: "bg-sky-100 text-sky-950",
  failed: "bg-red-700 text-white",
  cancelled: "bg-red-100 text-red-900",
  void: "bg-red-100 text-red-900",
  fully_booked: "bg-red-100 text-red-900",
  paid: "bg-stone-200 text-stone-900",
  completed: "bg-stone-200 text-stone-900",
  open: "bg-white text-stone-900",
  sent: "bg-sky-100 text-sky-950",
};

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const key = status.toLowerCase().replace(/\s+/g, "_");
  return (
    <span
      className={`inline-flex min-h-8 items-center rounded-full px-3 text-sm font-semibold uppercase tracking-wide ${
        STYLES[key] ?? "bg-stone-200 text-stone-900"
      }`}
    >
      {label ?? status.replace(/_/g, " ")}
    </span>
  );
}
