/** Inclusive outlet-local range. End is exclusive at the next Kolkata midnight. */
export function kolkataRange(from: string, to: string): { gte: Date; lt: Date } {
  const start = new Date(`${from}T00:00:00+05:30`);
  const endDay = new Date(`${to}T00:00:00+05:30`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(endDay.getTime())) {
    throw new Error("Invalid date range");
  }
  if (endDay.getTime() < start.getTime()) {
    throw new Error("End date is before the start date");
  }
  return {
    gte: start,
    lt: new Date(endDay.getTime() + 24 * 60 * 60 * 1000),
  };
}

export function monthRange(month: string): { from: string; to: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) {
    throw new Error("Month must be YYYY-MM");
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]);
  const last = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return {
    from: `${match[1]}-${match[2]}-01`,
    to: `${match[1]}-${match[2]}-${String(last).padStart(2, "0")}`,
  };
}

export function iso(date: Date): string {
  return date.toISOString();
}
