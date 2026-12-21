import type { Prisma, PrismaClient } from "@pos/db";
import { businessDate, dayRange } from "./business-date.js";
import { expectedCashPaise } from "../shifts/cash.js";

type Db = Prisma.TransactionClient | PrismaClient;

export type DayEndReport = {
  businessDate: string;
  billCount: number;
  salesPaise: number;
  discountPaise: number;
  voidCount: number;
  refundPaise: number;
  byPaymentMode: Record<string, number>;
  byTaxRate: Record<string, number>;
  byZone: Record<string, number>;
  byCategory: Record<string, number>;
  shifts: Array<{
    id: string;
    cashierUserId: string;
    openingCashPaise: number;
    expectedCashPaise: number;
    countedCashPaise: number | null;
    differencePaise: number | null;
    status: string;
  }>;
};

/** Build the day-end totals from bills, payments, voids, refunds, and shifts. */
export async function buildDayEndReport(
  db: Db,
  outletId: string,
  dateLabel: string = businessDate(),
): Promise<DayEndReport> {
  const { start, end } = dayRange(dateLabel);
  const bills = await db.bill.findMany({
    where: { outletId, createdAt: { gte: start, lt: end } },
    include: {
      payments: true,
      refunds: true,
      order: {
        include: {
          zone: true,
          items: { include: { menuItem: { include: { category: true } } } },
        },
      },
    },
  });

  const byPaymentMode: Record<string, number> = { cash: 0, upi: 0, card: 0 };
  const byTaxRate: Record<string, number> = {};
  const byZone: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  let salesPaise = 0;
  let discountPaise = 0;
  let refundPaise = 0;

  for (const bill of bills) {
    if (bill.status !== "paid") {
      continue;
    }
    salesPaise += bill.totalPaise;
    discountPaise += bill.discountPaise;
    byZone[bill.order.zone.name] =
      (byZone[bill.order.zone.name] ?? 0) + bill.totalPaise;
    for (const payment of bill.payments) {
      byPaymentMode[payment.method] =
        (byPaymentMode[payment.method] ?? 0) + payment.amountPaise;
    }
    for (const refund of bill.refunds) {
      refundPaise += refund.amountPaise;
    }
    const breakup = bill.taxBreakup as Array<{
      taxRateBps: number;
      taxPaise: number;
    }>;
    for (const line of breakup) {
      const key = String(line.taxRateBps);
      byTaxRate[key] = (byTaxRate[key] ?? 0) + line.taxPaise;
    }
    for (const item of bill.order.items) {
      const category = item.menuItem.category.name;
      byCategory[category] =
        (byCategory[category] ?? 0) + item.quantity * item.unitPricePaise;
    }
  }

  const voidCount = await db.order.count({
    where: {
      outletId,
      status: "void",
      updatedAt: { gte: start, lt: end },
    },
  });

  const shifts = await db.shift.findMany({
    where: { outletId, openedAt: { gte: start, lt: end } },
    orderBy: { openedAt: "asc" },
  });

  const shiftRows = [];
  for (const shift of shifts) {
    const expected = await expectedCashPaise(
      db,
      shift.id,
      shift.openingCashPaise,
    );
    shiftRows.push({
      id: shift.id,
      cashierUserId: shift.cashierUserId,
      openingCashPaise: shift.openingCashPaise,
      expectedCashPaise: shift.expectedCashPaise ?? expected,
      countedCashPaise: shift.countedCashPaise,
      differencePaise: shift.differencePaise,
      status: shift.status,
    });
  }

  return {
    businessDate: dateLabel,
    billCount: bills.filter((bill) => bill.status === "paid").length,
    salesPaise,
    discountPaise,
    voidCount,
    refundPaise,
    byPaymentMode,
    byTaxRate,
    byZone,
    byCategory,
    shifts: shiftRows,
  };
}

export async function dayEndBlockers(db: Db, outletId: string) {
  const openOrders = await db.order.findMany({
    where: {
      outletId,
      status: { in: ["open", "kot_sent", "served", "billed"] },
    },
    select: { id: true, orderNumber: true, status: true },
  });
  const openShifts = await db.shift.findMany({
    where: { outletId, status: "open" },
    select: { id: true, cashierUserId: true },
  });
  return { openOrders, openShifts };
}
