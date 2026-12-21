import type { Prisma } from "@pos/db";

type Tx = Prisma.TransactionClient;

/** Write a business event in the same transaction as the order change. */
export async function writeOutbox(
  tx: Tx,
  outletId: string,
  eventType: string,
  payload: Prisma.InputJsonValue,
): Promise<void> {
  await tx.outboxEvent.create({
    data: {
      outletId,
      eventType,
      payload,
    },
  });
}
