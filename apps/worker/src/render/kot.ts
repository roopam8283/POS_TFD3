import { center, duplicateBanner, rule } from "./text.js";

export type KotRenderItem = {
  quantity: number;
  name: string;
  note: string | null;
};

export type KotRenderInput = {
  orderNumber: string;
  tableOrToken: string;
  time: string;
  staffName: string;
  station: string;
  items: KotRenderItem[];
  isDuplicate?: boolean;
};

/** Render a kitchen ticket as plain text. */
export function renderKot(input: KotRenderInput): string {
  const lines = [
    ...duplicateBanner(Boolean(input.isDuplicate)),
    center("KOT"),
    rule(),
    `Order ${input.orderNumber}`,
    input.tableOrToken,
    input.time,
    `Staff: ${input.staffName}`,
    `Station: ${input.station}`,
    rule(),
  ];

  for (const item of input.items) {
    lines.push(`${item.quantity} x ${item.name}`);
    if (item.note) {
      lines.push(`  Note: ${item.note}`);
    }
  }

  lines.push(rule());
  return `${lines.join("\n")}\n`;
}
