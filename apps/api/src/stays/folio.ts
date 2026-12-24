import type { FolioLine, Prisma } from "@pos/db";
import { calculateBill, type DiscountInput } from "../billing/calculate.js";
import { stayNightDates } from "./nights.js";

type Tx = Prisma.TransactionClient;

export function activeFolioLines(lines: FolioLine[]): FolioLine[] {
  return lines.filter((line) => !line.removed && line.kind !== "discount");
}

export async function replaceRoomNightLines(
  tx: Tx,
  stay: {
    id: string;
    outletId: string;
    checkedInAt: Date;
    expectedCheckOutDate: string;
    tariffPaise: number;
    taxRateBps: number;
  },
): Promise<void> {
  await tx.folioLine.deleteMany({
    where: { stayId: stay.id, kind: "room_night" },
  });
  const nights = stayNightDates(stay.checkedInAt, stay.expectedCheckOutDate);
  for (const nightDate of nights) {
    await tx.folioLine.create({
      data: {
        outletId: stay.outletId,
        stayId: stay.id,
        kind: "room_night",
        description: `Room night ${nightDate}`,
        quantity: 1,
        unitPricePaise: stay.tariffPaise,
        taxRateBps: stay.taxRateBps,
        nightDate,
      },
    });
  }
}

export async function postRoomServiceOrder(
  tx: Tx,
  stay: { id: string; outletId: string; status: string; folioLocked: boolean },
  order: {
    id: string;
    postedToFolioAt: Date | null;
    items: Array<{
      id: string;
      menuItemId: string;
      itemName: string;
      quantity: number;
      unitPricePaise: number;
      taxRateBps: number;
    }>;
  },
): Promise<void> {
  if (stay.status !== "in_house" || stay.folioLocked) {
    throw Object.assign(new Error("Stay is already checked out"), {
      statusCode: 409,
    });
  }
  if (order.postedToFolioAt) {
    return;
  }
  for (const item of order.items) {
    const existing = await tx.folioLine.findUnique({
      where: { orderItemId: item.id },
    });
    if (existing) {
      continue;
    }
    await tx.folioLine.create({
      data: {
        outletId: stay.outletId,
        stayId: stay.id,
        kind: "room_service",
        description: item.itemName,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        taxRateBps: item.taxRateBps,
        orderId: order.id,
        orderItemId: item.id,
        menuItemId: item.menuItemId,
      },
    });
  }
  await tx.order.update({
    where: { id: order.id },
    data: { postedToFolioAt: new Date() },
  });
}

export async function folioTotals(
  tx: Tx | { outlet: Tx["outlet"]; folioLine: Tx["folioLine"] },
  stay: {
    id: string;
    outletId: string;
    discountType: "flat" | "percent" | null;
    discountValue: number;
  },
) {
  const outlet = await tx.outlet.findUniqueOrThrow({
    where: { id: stay.outletId },
  });
  const lines = await tx.folioLine.findMany({
    where: { stayId: stay.id, removed: false, kind: { not: "discount" } },
  });
  const discount: DiscountInput = stay.discountType
    ? { type: stay.discountType, value: stay.discountValue }
    : null;
  return calculateBill(
    lines.map((line) => ({
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      taxRateBps: line.taxRateBps,
    })),
    {
      pricesIncludeTax: outlet.pricesIncludeTax,
      roundToWholeRupee: outlet.roundToWholeRupee,
      taxPartAName: outlet.taxPartAName,
      taxPartBName: outlet.taxPartBName,
    },
    discount,
  );
}

export function netAdvancePaise(
  payments: Array<{ amountPaise: number }>,
): number {
  return payments.reduce((sum, row) => sum + row.amountPaise, 0);
}
