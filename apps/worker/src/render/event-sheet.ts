import { center, line, rule } from "./text.js";

export type EventSheetInput = {
  outletName: string;
  customerName: string;
  eventType: string;
  hallName: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  menuLines: string[];
  notes: string[];
  specialRequests: string;
};

/** Render a banquet event sheet. */
export function renderEventSheet(input: EventSheetInput): string {
  const lines = [
    center(input.outletName),
    center("EVENT SHEET"),
    rule(),
    `Customer ${input.customerName}`,
    `Event ${input.eventType}`,
    `Hall ${input.hallName}`,
    `Start ${input.startsAt}`,
    `End ${input.endsAt}`,
    line("Guests", String(input.guestCount)),
    rule(),
    "Menu",
  ];
  for (const item of input.menuLines) {
    lines.push(item);
  }
  lines.push(rule());
  lines.push("Notes");
  if (input.notes.length === 0) {
    lines.push("-");
  } else {
    for (const note of input.notes) {
      lines.push(note);
    }
  }
  if (input.specialRequests) {
    lines.push(rule());
    lines.push(`Special: ${input.specialRequests}`);
  }
  return `${lines.join("\n")}\n`;
}
