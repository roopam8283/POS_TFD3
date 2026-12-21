import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

describe("seed", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });

  beforeAll(() => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("runs and is safe to run twice", async () => {
    const first = runSeed(TEST_DATABASE_URL);
    expect(first).toContain("Test PINs:");
    expect(first).toContain("owner: 1001");

    const countsAfterFirst = {
      outlets: await prisma.outlet.count(),
      zones: await prisma.zone.count(),
      users: await prisma.user.count(),
      categories: await prisma.menuCategory.count(),
      items: await prisma.menuItem.count(),
      tables: await prisma.table.count(),
      itemZones: await prisma.menuItemZone.count(),
    };

    runSeed(TEST_DATABASE_URL);

    expect(await prisma.outlet.count()).toBe(countsAfterFirst.outlets);
    expect(await prisma.zone.count()).toBe(countsAfterFirst.zones);
    expect(await prisma.user.count()).toBe(countsAfterFirst.users);
    expect(await prisma.menuCategory.count()).toBe(countsAfterFirst.categories);
    expect(await prisma.menuItem.count()).toBe(countsAfterFirst.items);
    expect(await prisma.table.count()).toBe(countsAfterFirst.tables);
    expect(await prisma.menuItemZone.count()).toBe(countsAfterFirst.itemZones);

    expect(countsAfterFirst.outlets).toBe(1);
    expect(countsAfterFirst.zones).toBe(4);
    expect(countsAfterFirst.users).toBe(6);
    expect(countsAfterFirst.items).toBeGreaterThan(0);
    expect(countsAfterFirst.tables).toBeGreaterThan(0);
    expect(countsAfterFirst.itemZones).toBeGreaterThan(0);

    const owner = await prisma.user.findFirst({ where: { role: "owner" } });
    expect(owner).not.toBeNull();
    expect(owner?.pinHash).not.toBe("1001");
    expect(await bcrypt.compare("1001", owner!.pinHash)).toBe(true);
  });
});
