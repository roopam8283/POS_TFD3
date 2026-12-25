import type { Prisma } from "@pos/db";
import { calculateBill } from "./calculate.js";

type Tx = Prisma.TransactionClient;

/** Recalculate an unpaid bill after the order items change. */
export async function refreshOpenBill(
  tx: Tx,
  outletId: string,
  orderId: string,
): Promise<void> {
  const bill = await tx.bill.findFirst({
    where: { orderId, outletId, status: "open" },
  });
  if (!bill) {
    return;
  }

  const order = await tx.order.findFirst({
    where: { id: orderId, outletId },
    include: { items: true },
  });
  if (!order) {
    return;
  }

  const outlet = await tx.outlet.findUniqueOrThrow({
    where: { id: outletId },
  });
  const calc = calculateBill(
    order.items,
    {
      pricesIncludeTax: outlet.pricesIncludeTax,
      roundToWholeRupee: outlet.roundToWholeRupee,
      taxPartAName: outlet.taxPartAName,
      taxPartBName: outlet.taxPartBName,
    },
    order.discountType
      ? { type: order.discountType, value: order.discountValue }
      : null,
  );

  await tx.bill.update({
    where: { id: bill.id },
    data: {
      subtotalPaise: calc.subtotalPaise,
      discountPaise: calc.discountPaise,
      taxPaise: calc.taxPaise,
      roundingPaise: calc.roundingPaise,
      totalPaise: calc.totalPaise,
      taxBreakup: calc.taxBreakup,
    },
  });
}
