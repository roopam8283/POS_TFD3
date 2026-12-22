import { center, duplicateBanner, rule } from "./text.js";

export type TokenRenderInput = {
  orderNumber: string;
  time: string;
  items: Array<{ quantity: number; name: string }>;
  isDuplicate?: boolean;
};

/** Render an outdoor stall token slip as plain text. */
export function renderToken(input: TokenRenderInput): string {
  const lines = [
    ...duplicateBanner(Boolean(input.isDuplicate)),
    center("TOKEN"),
    center(input.orderNumber),
    input.time,
    rule(),
  ];
  for (const item of input.items) {
    lines.push(`${item.quantity} x ${item.name}`);
  }
  lines.push(rule());
  return `${lines.join("\n")}\n`;
}
