import { center, line, moneyRs, rule } from "./text.js";

export type BookingReceiptPayment = {
  method: string;
  amountPaise: number;
  paidAt: string;
};

export type BookingReceiptInput = {
  outletName: string;
  outletAddress: string;
  customerName: string;
  customerPhone: string;
  eventType: string;
  hallName: string;
  startsAt: string;
  guestCount: number;
  packagePerPlatePaise: number;
  advancePaise: number;
  balancePaise: number;
  payments: BookingReceiptPayment[];
};

/** Render a booking advance receipt. */
export function renderBookingReceipt(input: BookingReceiptInput): string {
  const lines = [
    center(input.outletName),
    center(input.outletAddress),
    center("BOOKING RECEIPT"),
    rule(),
    `Customer ${input.customerName}`,
    input.customerPhone,
    `Event ${input.eventType}`,
    `Hall ${input.hallName}`,
    `Start ${input.startsAt}`,
    line("Guests", String(input.guestCount)),
    line("Package / plate", moneyRs(input.packagePerPlatePaise)),
    rule(),
  ];
  for (const payment of input.payments) {
    lines.push(
      line(
        `${payment.method.toUpperCase()} ${payment.paidAt}`,
        moneyRs(payment.amountPaise),
      ),
    );
  }
  lines.push(rule());
  lines.push(line("Advance", moneyRs(input.advancePaise)));
  lines.push(line("Balance", moneyRs(input.balancePaise)));
  lines.push(rule());
  lines.push(center("Thank you"));
  return `${lines.join("\n")}\n`;
}
