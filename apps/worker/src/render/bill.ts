import { center, duplicateBanner, line, moneyRs, rule } from "./text.js";

export type BillRenderItem = {
  quantity: number;
  name: string;
  unitPricePaise: number;
};

export type BillTaxLine = {
  partAName: string;
  partAPaise: number;
  partBName: string;
  partBPaise: number;
};

export type BillPaymentLine = {
  method: string;
  amountPaise: number;
};

export type BillRenderInput = {
  outletName: string;
  outletAddress: string;
  billNumber: string;
  time: string;
  items: BillRenderItem[];
  taxBreakup: BillTaxLine[];
  discountPaise: number;
  roundingPaise: number;
  totalPaise: number;
  payments: BillPaymentLine[];
  isDuplicate?: boolean;
};

/** Render a bill slip as plain text. */
export function renderBill(input: BillRenderInput): string {
  const lines = [
    ...duplicateBanner(Boolean(input.isDuplicate)),
    center(input.outletName),
    center(input.outletAddress),
    rule(),
    `Bill ${input.billNumber}`,
    input.time,
    rule(),
  ];

  for (const item of input.items) {
    lines.push(
      line(
        `${item.quantity} x ${item.name}`,
        moneyRs(item.quantity * item.unitPricePaise),
      ),
    );
  }

  lines.push(rule());
  for (const tax of input.taxBreakup) {
    lines.push(line(tax.partAName, moneyRs(tax.partAPaise)));
    lines.push(line(tax.partBName, moneyRs(tax.partBPaise)));
  }
  if (input.discountPaise > 0) {
    lines.push(line("Discount", moneyRs(-input.discountPaise)));
  }
  if (input.roundingPaise !== 0) {
    lines.push(line("Rounding", moneyRs(input.roundingPaise)));
  }
  lines.push(line("Total", moneyRs(input.totalPaise)));
  lines.push(rule());
  for (const payment of input.payments) {
    lines.push(line(payment.method.toUpperCase(), moneyRs(payment.amountPaise)));
  }
  lines.push(rule());
  lines.push(center("Thank you"));
  return `${lines.join("\n")}\n`;
}
