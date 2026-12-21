import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };

describe("menu management", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
    runSeed(TEST_DATABASE_URL);
    app = await buildApp({ prisma, config: loadConfig() });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function login(role: string, pin: string): Promise<string> {
    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const staff = (staffResponse.json() as { staff: StaffMember[] }).staff;
    const member = staff.find((row) => row.role === role);
    if (!member) {
      throw new Error(`Missing staff role ${role}`);
    }
    const response = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: member.id, pin },
    });
    expect(response.statusCode).toBe(200);
    return (response.json() as { token: string }).token;
  }

  it("stores price as integer paise", async () => {
    const token = await login("manager", "1002");
    const category = await prisma.menuCategory.findFirstOrThrow({
      where: { name: "Main course" },
    });
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });

    const created = await app.inject({
      method: "POST",
      url: "/manager/items",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: "Jeera Rice",
        categoryId: category.id,
        pricePaise: 18050,
        taxRateBps: 500,
        kitchenStation: "main_kitchen",
        zoneIds: [zone.id],
      },
    });
    expect(created.statusCode).toBe(201);

    const stored = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Jeera Rice" },
    });
    expect(stored.pricePaise).toBe(18050);
    expect(Number.isInteger(stored.pricePaise)).toBe(true);

    const rejected = await app.inject({
      method: "POST",
      url: "/manager/items",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: "Bad Price",
        categoryId: category.id,
        pricePaise: 180.5,
        taxRateBps: 500,
        kitchenStation: "main_kitchen",
        zoneIds: [zone.id],
      },
    });
    expect(rejected.statusCode).toBe(400);
  });

  it("does not change existing order items when the menu price is edited", async () => {
    const token = await login("manager", "1002");
    const item = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Dal Tadka" },
    });
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const table = await prisma.table.findFirstOrThrow({
      where: { name: "T1" },
    });
    const manager = await prisma.user.findFirstOrThrow({
      where: { role: "manager" },
    });
    const order = await prisma.order.create({
      data: {
        outletId: item.outletId,
        zoneId: zone.id,
        tableId: table.id,
        openedByUserId: manager.id,
        orderNumber: "TEST-1",
        status: "open",
      },
    });
    const orderItem = await prisma.orderItem.create({
      data: {
        outletId: item.outletId,
        orderId: order.id,
        menuItemId: item.id,
        itemName: item.name,
        quantity: 1,
        unitPricePaise: item.pricePaise,
        taxRateBps: item.taxRateBps,
      },
    });

    const patched = await app.inject({
      method: "PATCH",
      url: `/manager/items/${item.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { pricePaise: 22000 },
    });
    expect(patched.statusCode).toBe(200);

    const unchanged = await prisma.orderItem.findUniqueOrThrow({
      where: { id: orderItem.id },
    });
    expect(unchanged.unitPricePaise).toBe(18000);
    expect(unchanged.taxRateBps).toBe(500);

    const updatedItem = await prisma.menuItem.findUniqueOrThrow({
      where: { id: item.id },
    });
    expect(updatedItem.pricePaise).toBe(22000);
  });

  it("blocks a waiter from editing the menu", async () => {
    const token = await login("waiter", "1004");
    const item = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Samosa" },
    });

    const response = await app.inject({
      method: "PATCH",
      url: `/manager/items/${item.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { pricePaise: 3500 },
    });
    expect(response.statusCode).toBe(403);
  });

  it("hides deactivated items from the staff menu", async () => {
    const token = await login("manager", "1002");
    const item = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Golgappa" },
    });
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });

    const deactivated = await app.inject({
      method: "POST",
      url: `/manager/items/${item.id}/deactivate`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(deactivated.statusCode).toBe(200);

    const waiterToken = await login("waiter", "1004");
    const menu = await app.inject({
      method: "GET",
      url: `/menu?zoneId=${zone.id}`,
      headers: { authorization: `Bearer ${waiterToken}` },
    });
    expect(menu.statusCode).toBe(200);
    const body = menu.json() as {
      categories: Array<{ items: Array<{ id: string; name: string }> }>;
    };
    const names = body.categories.flatMap((category) =>
      category.items.map((row) => row.name),
    );
    expect(names).not.toContain("Golgappa");

    const stillStored = await prisma.menuItem.findUnique({
      where: { id: item.id },
    });
    expect(stillStored?.isActive).toBe(false);
  });

  it("writes price changes to audit_log", async () => {
    const token = await login("owner", "1001");
    const item = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });

    const patched = await app.inject({
      method: "PATCH",
      url: `/manager/items/${item.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { pricePaise: 2500 },
    });
    expect(patched.statusCode).toBe(200);

    const audit = await prisma.auditLog.findFirst({
      where: {
        action: "menu_price_changed",
        entityId: item.id,
      },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    expect(audit?.actorUserId).toBeTruthy();
    expect(audit?.detail).toEqual({
      field: "pricePaise",
      oldValue: 2000,
      newValue: 2500,
    });
  });
});
