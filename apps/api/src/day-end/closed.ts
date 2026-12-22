import type { Prisma, PrismaClient } from "@pos/db";
import { OrderRuleError } from "../orders/state.js";
import { businessDate } from "./business-date.js";

type Db = Prisma.TransactionClient | PrismaClient;

/** Refuse bill or payment changes after that business day is closed. */
export async function assertDayOpen(
  db: Db,
  outletId: string,
  at: Date = new Date(),
): Promise<void> {
  const closed = await db.businessDay.findUnique({
    where: {
      outletId_businessDate: {
        outletId,
        businessDate: businessDate(at),
      },
    },
  });
  if (closed) {
    throw new OrderRuleError(409, "This business day is closed");
  }
}
