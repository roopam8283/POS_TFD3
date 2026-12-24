import type { PrismaClient } from "@pos/db";

export type PinFailureResult = {
  failedPinAttempts: number;
  lockedUntil: Date | null;
  locked: boolean;
};

/** Increment the PIN failure counter and lock the account in one UPDATE. */
export async function recordPinFailure(
  prisma: PrismaClient,
  userId: string,
  lockoutAttempts: number,
  lockoutMinutes: number,
  now: Date = new Date(),
): Promise<PinFailureResult> {
  const lockUntil = new Date(now.getTime() + lockoutMinutes * 60 * 1000);
  const rows = await prisma.$queryRaw<
    Array<{ failed_pin_attempts: number; locked_until: Date | null }>
  >`
    UPDATE users
    SET
      failed_pin_attempts = CASE
        WHEN locked_until IS NOT NULL AND locked_until <= ${now}
          THEN 1
        ELSE failed_pin_attempts + 1
      END,
      locked_until = CASE
        WHEN (
          CASE
            WHEN locked_until IS NOT NULL AND locked_until <= ${now}
              THEN 1
            ELSE failed_pin_attempts + 1
          END
        ) >= ${lockoutAttempts}
          THEN ${lockUntil}
        ELSE NULL
      END,
      updated_at = ${now}
    WHERE id = ${userId}::uuid
    RETURNING failed_pin_attempts, locked_until
  `;

  const row = rows[0];
  if (!row) {
    throw new Error("User not found");
  }

  return {
    failedPinAttempts: row.failed_pin_attempts,
    lockedUntil: row.locked_until,
    locked:
      row.locked_until !== null && row.locked_until.getTime() > now.getTime(),
  };
}
