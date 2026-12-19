import { PrismaClient } from "@prisma/client";

export { PrismaClient };
export * from "@prisma/client";

/** Shared Prisma client for the API, worker, seed, and tests. */
export const prisma = new PrismaClient();
