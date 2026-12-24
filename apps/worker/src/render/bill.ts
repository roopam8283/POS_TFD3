import type { RenderDocument, RenderPart } from "../escpos.js";
import {
  parseTemplateSnapshot,
  resolveTemplate,
  type BillTemplateSnapshot,
  type ResolvedBillTemplate,
} from "./bill-layout.js";
import {
  center,
  duplicateBanner,
  line,
  moneyPlain,
  moneyRs,
  padLeft,
  padRight,
  rule,
  wrapText,
} from "./text.js";

export type BillRenderItem = {
  quantity: number;
  name: string;
  unitPricePaise: number;
  hsnSac?: string;
  kind?: "item" | "room_night" | "room_service" | "extra" | "package";
};

export type BillTaxLine = {
  taxRateBps?: number;
  partAName: string;
  partAPaise: number;
  partBName: string;
  partBPaise: number;
};

export type BillPaymentLine = {
  method: string;
  amountPaise: number;
  changePaise?: number | null;
};

export type BillHeader = {
  tableNo?: string;
  guestName?: string;
  waiter?: string;
  tokenNo?: string;
  cashier?: string;
  eventName?: string;
  bookingRef?: string;
  hall?: string;
  eventDate?: string;
  guestCount?: number;
  customerName?: string;
  roomNo?: string;
  checkIn?: string;
  checkOut?: string;
  nights?: number;
  guestGstin?: string;
};

export type BillRenderInput = {
  template: BillTemplateSnapshot;
  zoneCode: string;
  billNumber: string;
  dateLabel: string;
  items: BillRenderItem[];
  taxBreakup: BillTaxLine[];
  subtotalPaise: number;
  discountPaise: number;
  roundingPaise: number;
  totalPaise: number;
  payments: BillPaymentLine[];
  changeDuePaise?: number;
  advancePaidPaise?: number;
  balanceDuePaise?: number;
  balancePaidPaise?: number;
  header?: BillHeader;
  isDuplicate?: boolean;
};

export type RenderedBill = {
  text: string;
  document: RenderDocument;
};

function money(
  paise: number,
  template: ResolvedBillTemplate,
): string {
  if (template.style.currencyMode === "none") {
    return moneyPlain(paise);
  }
  return moneyRs(paise);
}

function halfRateLabel(taxRateBps: number | undefined): string {
  if (taxRateBps === undefined) {
    return "";
  }
  const half = taxRateBps / 200;
  const label = Number.isInteger(half) ? String(half) : half.toFixed(1);
  return `@${label}`;
}

function formatDateLabel(value: string): string {
  return value;
}

function headerLines(
  input: BillRenderInput,
  template: ResolvedBillTemplate,
  width: number,
): string[] {
  const header = input.header ?? {};
  const lines = [
    `Bill No. ${input.billNumber}`,
    `Date ${formatDateLabel(input.dateLabel)}`,
  ];
  if (input.zoneCode === "outdoor_stall") {
    if (header.tokenNo) {
      lines.push(`Token No. ${header.tokenNo}`);
    }
    if (header.cashier) {
      lines.push(`Cashier ${header.cashier}`);
    }
    return lines;
  }
  if (input.zoneCode === "banquet") {
    if (header.eventName) {
      lines.push(`Event ${header.eventName}`);
    }
    if (header.bookingRef) {
      lines.push(`Booking ${header.bookingRef}`);
    }
    if (header.hall) {
      lines.push(`Hall ${header.hall}`);
    }
    if (header.eventDate) {
      lines.push(`Event Date ${header.eventDate}`);
    }
    if (header.guestCount !== undefined) {
      lines.push(`Guests ${header.guestCount}`);
    }
    if (header.customerName) {
      lines.push(`Customer ${header.customerName}`);
    }
    return lines;
  }
  if (input.zoneCode === "rooms") {
    if (header.roomNo) {
      lines.push(`Room No. ${header.roomNo}`);
    }
    if (header.guestName) {
      lines.push(`Guest Name ${header.guestName}`);
    }
    if (header.checkIn) {
      lines.push(`Check-in ${header.checkIn}`);
    }
    if (header.checkOut) {
      lines.push(`Check-out ${header.checkOut}`);
    }
    if (header.nights !== undefined) {
      lines.push(`Nights ${header.nights}`);
    }
    if (header.guestGstin) {
      lines.push(`GSTIN ${header.guestGstin}`);
    }
    return lines;
  }
  if (template.toggles.table && header.tableNo) {
    lines.push(`Table No. ${header.tableNo}`);
  }
  if (template.toggles.guestName && header.guestName) {
    lines.push(`Guest Name ${header.guestName}`);
  }
  if (template.toggles.waiter && header.waiter) {
    lines.push(`Waiter ${header.waiter}`);
  }
  void width;
  return lines;
}

function columnWidths(template: ResolvedBillTemplate, width: number) {
  const serial = template.toggles.serialColumn ? 2 : 0;
  const qty = 3;
  const rate = 11;
  const amount = 11;
  const gaps = (serial ? 1 : 0) + 3;
  const name = Math.max(8, width - serial - qty - rate - amount - gaps);
  return { serial, qty, rate, amount, name };
}

function itemTable(
  items: BillRenderItem[],
  template: ResolvedBillTemplate,
  width: number,
): string[] {
  const cols = columnWidths(template, width);
  const head = [
    template.toggles.serialColumn ? padRight("SN", cols.serial) : "",
    padRight("PARTICULARS", cols.name),
    padLeft("QTY", cols.qty),
    padLeft("RATE", cols.rate),
    padLeft("AMOUNT", cols.amount),
  ]
    .filter(Boolean)
    .join(" ");
  const lines = [head];
  items.forEach((item, index) => {
    const wrapped = wrapText(item.name, cols.name);
    const amount = money(item.quantity * item.unitPricePaise, template);
    wrapped.forEach((chunk, wrapIndex) => {
      const serial =
        template.toggles.serialColumn && wrapIndex === 0
          ? padRight(String(index + 1), cols.serial)
          : template.toggles.serialColumn
            ? padRight("", cols.serial)
            : "";
      const qty = wrapIndex === 0 ? padLeft(String(item.quantity), cols.qty) : padLeft("", cols.qty);
      const rate =
        wrapIndex === 0
          ? padLeft(money(item.unitPricePaise, template), cols.rate)
          : padLeft("", cols.rate);
      const amt = wrapIndex === 0 ? padLeft(amount, cols.amount) : padLeft("", cols.amount);
      lines.push(
        [serial, padRight(chunk, cols.name), qty, rate, amt].filter(Boolean).join(" "),
      );
    });
    if (template.toggles.hsnSac && item.hsnSac) {
      const indent = template.toggles.serialColumn ? "    " : "";
      lines.push(`${indent}HSN/SAC ${item.hsnSac}`);
    }
  });
  return lines;
}

function summariseRoomNights(items: BillRenderItem[]): BillRenderItem[] {
  const nights = items.filter((item) => item.kind === "room_night");
  if (nights.length === 0) {
    return items;
  }
  const others = items.filter((item) => item.kind !== "room_night");
  const quantity = nights.reduce((sum, item) => sum + item.quantity, 0);
  const total = nights.reduce(
    (sum, item) => sum + item.quantity * item.unitPricePaise,
    0,
  );
  const unit = quantity > 0 ? Math.trunc(total / quantity) : 0;
  return [
    {
      quantity,
      name: `Room charges (${quantity} night${quantity === 1 ? "" : "s"})`,
      unitPricePaise: unit,
      hsnSac: nights[0]?.hsnSac,
      kind: "room_night",
    },
    ...others,
  ];
}

function buildLines(input: BillRenderInput): {
  lines: string[];
  template: ResolvedBillTemplate;
} {
  const snapshot = parseTemplateSnapshot(input.template);
  const template = resolveTemplate(snapshot, input.zoneCode);
  const width = template.style.paperWidthChars;
  const divider = rule(width, template.style.dividerChar);
  const items =
    input.zoneCode === "rooms" && template.style.roomNightsMode === "summarised"
      ? summariseRoomNights(input.items)
      : input.items;

  const lines = [
    ...duplicateBanner(Boolean(input.isDuplicate)),
    center(template.title, width),
  ];
  if (template.style.nameBoxed) {
    lines.push(rule(width, template.style.dividerChar));
  }
  lines.push(center(template.businessName, width));
  if (template.style.nameBoxed) {
    lines.push(rule(width, template.style.dividerChar));
  }
  for (const address of template.addressLines) {
    lines.push(center(address, width));
  }
  if (template.phones) {
    lines.push(center(template.phones, width));
  }
  if (template.gstin) {
    lines.push(center(`GSTIN ${template.gstin}`, width));
  }
  if (template.fssai) {
    lines.push(center(`FSSAI ${template.fssai}`, width));
  }
  lines.push(divider);
  lines.push(...headerLines(input, template, width));
  lines.push(divider);
  lines.push(...itemTable(items, template, width));
  lines.push(divider);
  lines.push(line("Basic Amount", money(input.subtotalPaise, template), width));
  if (template.toggles.taxBreakup) {
    for (const tax of input.taxBreakup) {
      const suffix = halfRateLabel(tax.taxRateBps);
      lines.push(
        line(`${tax.partAName}${suffix}`, money(tax.partAPaise, template), width),
      );
      lines.push(
        line(`${tax.partBName}${suffix}`, money(tax.partBPaise, template), width),
      );
    }
  }
  if (input.discountPaise > 0) {
    lines.push(line("Discount", money(-input.discountPaise, template), width));
  }
  if (input.roundingPaise !== 0) {
    lines.push(line("Rounding", money(input.roundingPaise, template), width));
  }
  lines.push(line("Net Bill Amount", money(input.totalPaise, template), width));
  if (input.advancePaidPaise && input.advancePaidPaise > 0) {
    lines.push(line("Advance paid", money(input.advancePaidPaise, template), width));
  }
  if (input.balanceDuePaise && input.balanceDuePaise > 0) {
    lines.push(line("Balance due", money(input.balanceDuePaise, template), width));
  }
  if (input.balancePaidPaise && input.balancePaidPaise > 0) {
    lines.push(line("Balance paid", money(input.balancePaidPaise, template), width));
  }
  if (template.toggles.paymentLines) {
    for (const payment of input.payments) {
      lines.push(
        line(payment.method.toUpperCase(), money(payment.amountPaise, template), width),
      );
    }
    const change =
      input.changeDuePaise ??
      input.payments.reduce((sum, payment) => sum + (payment.changePaise ?? 0), 0);
    if (change > 0) {
      lines.push(line("Change due", money(change, template), width));
    }
  }
  lines.push(divider);
  if (template.toggles.signatory) {
    lines.push(`For ${template.businessName}`);
    lines.push(template.signatoryLine);
  }
  if (template.footerText) {
    lines.push(center(template.footerText, width));
  }
  return { lines, template };
}

function toDocument(
  lines: string[],
  template: ResolvedBillTemplate,
): RenderDocument {
  const parts: RenderPart[] = [];
  for (const text of lines) {
    const trimmed = text.trim();
    if (trimmed === template.businessName && template.style.nameAsRaster) {
      parts.push({ type: "raster", kind: "text", text: template.businessName });
      parts.push({ type: "text", text: "\n" });
      continue;
    }
    if (
      trimmed.startsWith("Net Bill Amount") &&
      template.style.currencyMode === "symbol"
    ) {
      parts.push({
        type: "text",
        text: `${text}\n`,
        bold: true,
        size: template.style.totalSize,
      });
      continue;
    }
    const isName = trimmed === template.businessName;
    const isTotal = trimmed.startsWith("Net Bill Amount");
    parts.push({
      type: "text",
      text: `${text}\n`,
      bold: isName || isTotal,
      size: isName
        ? template.style.nameSize
        : isTotal
          ? template.style.totalSize
          : "normal",
    });
  }
  return { parts, copies: template.copies };
}

/** Render a tax invoice as text plus an ESC/POS document. */
export function renderBillSlip(input: BillRenderInput): RenderedBill {
  const { lines, template } = buildLines(input);
  const text = `${lines.join("\n")}\n`;
  return { text, document: toDocument(lines, template) };
}

/** Render a bill slip as plain text. Preview and print share this output. */
export function renderBill(input: BillRenderInput): string {
  return renderBillSlip(input).text;
}
