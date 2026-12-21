import type { PrismaClient } from "@pos/db";
import { isValidPin, verifyPin } from "../auth/pin.js";

/** Find an active manager or owner at this outlet whose PIN matches. */
export async function findManagerByPin(
  prisma: PrismaClient,
  outletId: string,
  pin: string,
): Promise<{ id: string } | null> {
  if (!isValidPin(pin)) {
    return null;
  }

  const managers = await prisma.user.findMany({
    where: {
      outletId,
      isActive: true,
      role: { in: ["owner", "manager"] },
    },
    select: { id: true, pinHash: true },
  });

  for (const manager of managers) {
    if (await verifyPin(pin, manager.pinHash)) {
      return { id: manager.id };
    }
  }
  return null;
}
