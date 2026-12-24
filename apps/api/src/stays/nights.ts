import { businessDate } from "../day-end/business-date.js";

function nextDate(dateLabel: string): string {
  const start = new Date(`${dateLabel}T00:00:00+05:30`);
  return businessDate(new Date(start.getTime() + 24 * 60 * 60 * 1000));
}

/** Night dates from check-in through the day before expected checkout, minimum one night. */
export function stayNightDates(
  checkedInAt: Date,
  expectedCheckOutDate: string,
): string[] {
  const start = businessDate(checkedInAt);
  const dates: string[] = [];
  let cursor = start;
  while (cursor < expectedCheckOutDate) {
    dates.push(cursor);
    cursor = nextDate(cursor);
  }
  if (dates.length === 0) {
    dates.push(start);
  }
  return dates;
}
