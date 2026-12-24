import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PrismaClient } from "@pos/db";
import { iso, kolkataRange } from "./dates.js";

export const SCHEMA_VERSION = "20261224060000_room_stays_and_folios";
export const SOFTWARE_VERSION = "0.0.1";

export const DATA_TYPES = [
  "sales",
  "payments",
  "refunds",
  "menu_items",
  "bookings",
  "booking_payments",
  "stays",
  "folios",
] as const;
export type DataType = (typeof DATA_TYPES)[number];

const CSV_COLUMNS: Record<DataType, string[]> = {
  sales: [
    "bill_id",
    "bill_number",
    "bill_status",
    "created_at",
    "subtotal_paise",
    "discount_paise",
    "tax_paise",
    "rounding_paise",
    "total_paise",
    "tax_breakup",
    "line_id",
    "item_name",
    "quantity",
    "unit_price_paise",
    "tax_rate_bps",
  ],
  payments: [
    "id",
    "bill_id",
    "order_id",
    "method",
    "amount_paise",
    "reference",
    "tendered_paise",
    "change_paise",
    "created_at",
  ],
  refunds: ["id", "bill_id", "amount_paise", "reason", "created_at"],
  menu_items: [
    "id",
    "name",
    "category_name",
    "price_paise",
    "tax_rate_bps",
    "kitchen_station",
    "is_active",
    "is_sold_out",
    "created_at",
  ],
  bookings: [
    "id",
    "customer_name",
    "customer_phone",
    "event_type",
    "hall_name",
    "starts_at",
    "ends_at",
    "guest_count",
    "package_per_plate_paise",
    "status",
    "created_at",
  ],
  booking_payments: [
    "id",
    "booking_id",
    "method",
    "amount_paise",
    "reference",
    "notes",
    "paid_at",
    "created_at",
  ],
  stays: [
    "id",
    "guest_name",
    "guest_phone",
    "id_type",
    "id_last_four",
    "room_number",
    "guest_count",
    "checked_in_at",
    "expected_check_out_date",
    "checked_out_at",
    "tariff_paise",
    "tax_rate_bps",
    "status",
    "created_at",
  ],
  folios: [
    "id",
    "stay_id",
    "kind",
    "description",
    "quantity",
    "unit_price_paise",
    "tax_rate_bps",
    "removed",
    "created_at",
  ],
};

function csvCell(value: unknown): string {
  const text =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  if (/[",\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function toCsv(columns: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [columns.join(",")];
  for (const row of rows) {
    lines.push(columns.map((column) => csvCell(row[column])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export async function collectExport(
  prisma: PrismaClient,
  outletId: string,
  from: string,
  to: string,
  types: DataType[],
): Promise<Record<DataType, unknown[]>> {
  const range = kolkataRange(from, to);
  const where = { outletId, createdAt: { gte: range.gte, lt: range.lt } };
  const result = {
    sales: [] as unknown[],
    payments: [] as unknown[],
    refunds: [] as unknown[],
    menu_items: [] as unknown[],
    bookings: [] as unknown[],
    booking_payments: [] as unknown[],
    stays: [] as unknown[],
    folios: [] as unknown[],
  };

  if (types.includes("sales")) {
    const bills = await prisma.bill.findMany({
      where,
      include: { order: { include: { items: true } } },
      orderBy: { createdAt: "asc" },
    });
    result.sales = bills.flatMap((bill) =>
      bill.order.items.map((item) => ({
        bill_id: bill.id,
        bill_number: bill.billNumber,
        bill_status: bill.status,
        created_at: iso(bill.createdAt),
        subtotal_paise: bill.subtotalPaise,
        discount_paise: bill.discountPaise,
        tax_paise: bill.taxPaise,
        rounding_paise: bill.roundingPaise,
        total_paise: bill.totalPaise,
        tax_breakup: bill.taxBreakup,
        line_id: item.id,
        item_name: item.itemName,
        quantity: item.quantity,
        unit_price_paise: item.unitPricePaise,
        tax_rate_bps: item.taxRateBps,
      })),
    );
  }
  if (types.includes("payments")) {
    const payments = await prisma.payment.findMany({
      where,
      orderBy: { createdAt: "asc" },
    });
    result.payments = payments.map((payment) => ({
      id: payment.id,
      bill_id: payment.billId,
      order_id: payment.orderId,
      method: payment.method,
      amount_paise: payment.amountPaise,
      reference: payment.reference,
      tendered_paise: payment.tenderedPaise,
      change_paise: payment.changePaise,
      created_at: iso(payment.createdAt),
    }));
  }
  if (types.includes("refunds")) {
    const refunds = await prisma.refund.findMany({
      where,
      orderBy: { createdAt: "asc" },
    });
    result.refunds = refunds.map((refund) => ({
      id: refund.id,
      bill_id: refund.billId,
      amount_paise: refund.amountPaise,
      reason: refund.reason,
      created_at: iso(refund.createdAt),
    }));
  }
  if (types.includes("menu_items")) {
    const items = await prisma.menuItem.findMany({
      where,
      include: { category: true },
      orderBy: { createdAt: "asc" },
    });
    result.menu_items = items.map((item) => ({
      id: item.id,
      name: item.name,
      category_name: item.category.name,
      price_paise: item.pricePaise,
      tax_rate_bps: item.taxRateBps,
      kitchen_station: item.kitchenStation,
      is_active: item.isActive,
      is_sold_out: item.isSoldOut,
      created_at: iso(item.createdAt),
    }));
  }
  if (types.includes("bookings")) {
    const bookings = await prisma.booking.findMany({
      where: {
        outletId,
        startsAt: { gte: range.gte, lt: range.lt },
      },
      include: { table: true },
      orderBy: { startsAt: "asc" },
    });
    result.bookings = bookings.map((booking) => ({
      id: booking.id,
      customer_name: booking.customerName,
      customer_phone: booking.customerPhone,
      event_type: booking.eventType,
      hall_name: booking.table.name,
      starts_at: iso(booking.startsAt),
      ends_at: iso(booking.endsAt),
      guest_count: booking.guestCount,
      package_per_plate_paise: booking.packagePerPlatePaise,
      status: booking.status,
      created_at: iso(booking.createdAt),
    }));
  }
  if (types.includes("booking_payments")) {
    const payments = await prisma.bookingPayment.findMany({
      where: {
        outletId,
        paidAt: { gte: range.gte, lt: range.lt },
      },
      orderBy: { paidAt: "asc" },
    });
    result.booking_payments = payments.map((payment) => ({
      id: payment.id,
      booking_id: payment.bookingId,
      method: payment.method,
      amount_paise: payment.amountPaise,
      reference: payment.reference,
      notes: payment.notes,
      paid_at: iso(payment.paidAt),
      created_at: iso(payment.createdAt),
    }));
  }
  if (types.includes("stays")) {
    const stays = await prisma.stay.findMany({
      where: {
        outletId,
        checkedInAt: { gte: range.gte, lt: range.lt },
      },
      include: { room: true },
      orderBy: { checkedInAt: "asc" },
    });
    result.stays = stays.map((stay) => ({
      id: stay.id,
      guest_name: stay.guestName,
      guest_phone: stay.guestPhone,
      id_type: stay.idType,
      id_last_four: stay.idLastFour,
      room_number: stay.room.number,
      guest_count: stay.guestCount,
      checked_in_at: iso(stay.checkedInAt),
      expected_check_out_date: stay.expectedCheckOutDate,
      checked_out_at: stay.checkedOutAt ? iso(stay.checkedOutAt) : "",
      tariff_paise: stay.tariffPaise,
      tax_rate_bps: stay.taxRateBps,
      status: stay.status,
      created_at: iso(stay.createdAt),
    }));
  }
  if (types.includes("folios")) {
    const lines = await prisma.folioLine.findMany({
      where,
      orderBy: { createdAt: "asc" },
    });
    result.folios = lines.map((line) => ({
      id: line.id,
      stay_id: line.stayId,
      kind: line.kind,
      description: line.description,
      quantity: line.quantity,
      unit_price_paise: line.unitPricePaise,
      tax_rate_bps: line.taxRateBps,
      removed: line.removed,
      created_at: iso(line.createdAt),
    }));
  }
  return result;
}

export function renderExportFiles(
  data: Record<DataType, unknown[]>,
  types: DataType[],
  format: "csv" | "json",
): Array<{ name: string; body: string; records: number }> {
  return types.map((type) => {
    const rows = data[type] as Array<Record<string, unknown>>;
    if (format === "json") {
      return {
        name: `${type}.json`,
        body: `${JSON.stringify(rows, null, 2)}\n`,
        records: rows.length,
      };
    }
    return {
      name: `${type}.csv`,
      body: toCsv(CSV_COLUMNS[type], rows),
      records: rows.length,
    };
  });
}

export function buildManifest(input: {
  outlet: { id: string; code: string; name: string };
  from: string;
  to: string;
  files: Array<{ name: string; body: string; records: number }>;
}): string {
  return `${JSON.stringify(
    {
      softwareVersion: SOFTWARE_VERSION,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      outlet: input.outlet,
      range: { from: input.from, to: input.to },
      files: input.files.map((file) => ({
        name: file.name,
        records: file.records,
        sha256: createHash("sha256").update(file.body).digest("hex"),
      })),
    },
    null,
    2,
  )}\n`;
}

/** Write the files and bundle them with the system zip command. */
export function zipExport(
  exportDir: string,
  fileName: string,
  files: Array<{ name: string; body: string }>,
  manifest: string,
): string {
  mkdirSync(exportDir, { recursive: true });
  const staging = mkdtempSync(path.join(tmpdir(), "pos-export-"));
  const names: string[] = [];
  for (const file of files) {
    writeFileSync(path.join(staging, file.name), file.body, "utf8");
    names.push(file.name);
  }
  writeFileSync(path.join(staging, "manifest.json"), manifest, "utf8");
  names.push("manifest.json");
  const zipPath = path.join(exportDir, fileName);
  execFileSync("zip", ["-j", zipPath, ...names.map((name) => path.join(staging, name))], {
    stdio: "pipe",
  });
  rmSync(staging, { recursive: true, force: true });
  return zipPath;
}

export function readZipEntry(zipPath: string, entry: string): string {
  return execFileSync("unzip", ["-p", zipPath, entry], { encoding: "utf8" });
}

export function sha256File(body: string): string {
  return createHash("sha256").update(body).digest("hex");
}

export function readStoredExport(filePath: string): Buffer {
  return readFileSync(filePath);
}
