import { createHash, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@pos/db";

const TOKEN_BYTES = 32;

/** Create a raw session token. Only the hash is stored. */
export function createSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString("hex");
}

/** Hash a session token with SHA-256 for storage and lookup. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readBearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const [scheme, token] = authorizationHeader.split(" ");
  if (scheme !== "Bearer" || !token) {
    return null;
  }
  return token;
}

export function sessionExpiryDate(ttlHours: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + ttlHours * 60 * 60 * 1000);
}

/** End every session for a user after deactivate or PIN reset. */
export async function revokeUserSessions(
  prisma: PrismaClient | Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}
