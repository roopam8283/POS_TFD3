/** Outlet business date in Asia/Kolkata as YYYY-MM-DD. */
export function businessDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function dayRange(dateLabel: string): { start: Date; end: Date } {
  const start = new Date(`${dateLabel}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}
