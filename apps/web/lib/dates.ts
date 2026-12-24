const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function partsInKolkata(date: Date): {
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
} {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    formatted.find((part) => part.type === type)?.value ?? "";
  const monthIndex = Number(read("month")) - 1;
  return {
    day: read("day"),
    month: MONTHS[monthIndex] ?? read("month"),
    year: read("year"),
    hour: read("hour"),
    minute: read("minute"),
  };
}

/** Display a calendar date as 10-Dec-2026. */
export function formatDisplayDate(value: string | Date): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    const monthLabel = MONTHS[Number(month) - 1] ?? month;
    return `${day}-${monthLabel}-${year}`;
  }
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const parts = partsInKolkata(date);
  return `${parts.day}-${parts.month}-${parts.year}`;
}

/** Display a timestamp as 10-Dec-2026 14:05 in 24-hour time. */
export function formatDisplayDateTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const parts = partsInKolkata(date);
  return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute}`;
}

export function formatDisplayTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const parts = partsInKolkata(date);
  return `${pad(Number(parts.hour))}:${parts.minute}`;
}
