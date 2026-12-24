import type { Prisma, PrismaClient } from "@pos/db";

type Db = Prisma.TransactionClient | PrismaClient;

/** Expected cash = opening cash + cash payments - cash refunds during the shift. */
export async function expectedCashPaise(
  db: Db,
  shiftId: string,
  openingCashPaise: number,
): Promise<number> {
  const payments = await db.payment.aggregate({
    where: { shiftId, method: "cash" },
    _sum: { amountPaise: true },
  });
  const refunds = await db.refund.aggregate({
    where: { shiftId, method: "cash" },
    _sum: { amountPaise: true },
  });
  const bookingPayments = await db.bookingPayment.aggregate({
    where: { shiftId, method: "cash" },
    _sum: { amountPaise: true },
  });
  const bookingRefunds = await db.bookingRefund.aggregate({
    where: { shiftId, method: "cash" },
    _sum: { amountPaise: true },
  });
  const stayPayments = await db.stayPayment.aggregate({
    where: { shiftId, method: "cash" },
    _sum: { amountPaise: true },
  });
  const stayRefunds = await db.stayRefund.aggregate({
    where: { shiftId, method: "cash" },
    _sum: { amountPaise: true },
  });
  return (
    openingCashPaise +
    (payments._sum.amountPaise ?? 0) +
    (bookingPayments._sum.amountPaise ?? 0) +
    (stayPayments._sum.amountPaise ?? 0) -
    (refunds._sum.amountPaise ?? 0) -
    (bookingRefunds._sum.amountPaise ?? 0) -
    (stayRefunds._sum.amountPaise ?? 0)
  );
}

export async function requireOpenShift(
  db: Db,
  outletId: string,
  cashierUserId: string,
) {
  const shift = await db.shift.findFirst({
    where: { outletId, cashierUserId, status: "open" },
  });
  if (!shift) {
    throw new Error("NO_OPEN_SHIFT");
  }
  return shift;
}
