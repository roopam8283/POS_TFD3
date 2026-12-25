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
type TableBody = {
  table: {
    id: string;
    name: string;
    zoneId: string;
    seats: number;
    isActive: boolean;
  };
};

describe("table master data", () => {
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

  it("lets a manager add, edit, bulk-add, deactivate, and reactivate tables", async () => {
    const token = await login("manager", "1002");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });

    const created = await app.inject({
      method: "POST",
      url: "/manager/tables",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "T9", zoneId: zone.id, seats: 6 },
    });
    expect(created.statusCode).toBe(201);
    const table = (created.json() as TableBody).table;
    expect(table.seats).toBe(6);

    const patched = await app.inject({
      method: "PATCH",
      url: `/manager/tables/${table.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "T9A", seats: 8 },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as TableBody).table.name).toBe("T9A");

    const bulk = await app.inject({
      method: "POST",
      url: "/manager/tables/bulk",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id, prefix: "D", from: 1, to: 3, seats: 4 },
    });
    expect(bulk.statusCode).toBe(201);
    expect(
      (bulk.json() as { tables: Array<{ name: string }> }).tables.map(
        (row) => row.name,
      ),
    ).toEqual(["D1", "D2", "D3"]);

    const deactivated = await app.inject({
      method: "POST",
      url: `/manager/tables/${table.id}/deactivate`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(deactivated.statusCode).toBe(200);
    expect((deactivated.json() as TableBody).table.isActive).toBe(false);

    const reactivated = await app.inject({
      method: "POST",
      url: `/manager/tables/${table.id}/reactivate`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(reactivated.statusCode).toBe(200);
    expect((reactivated.json() as TableBody).table.isActive).toBe(true);

    const audit = await prisma.auditLog.findMany({
      where: { entityType: "table" },
    });
    expect(audit.some((row) => row.action === "table_created")).toBe(true);
    expect(audit.some((row) => row.action === "tables_bulk_created")).toBe(true);
  });

  it("rejects a duplicate table name in the same zone", async () => {
    const token = await login("manager", "1002");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const response = await app.inject({
      method: "POST",
      url: "/manager/tables",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "T1", zoneId: zone.id, seats: 4 },
    });
    expect(response.statusCode).toBe(409);
  });

  it("blocks deactivate when a table has an open order and hides inactive tables", async () => {
    const managerToken = await login("manager", "1002");
    const waiterToken = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const table = await prisma.table.findFirstOrThrow({
      where: { name: "T2", zoneId: zone.id },
    });

    const order = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiterToken}` },
      payload: { zoneId: zone.id, tableId: table.id },
    });
    expect(order.statusCode).toBe(201);

    const blocked = await app.inject({
      method: "POST",
      url: `/manager/tables/${table.id}/deactivate`,
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(blocked.statusCode).toBe(409);

    const free = await prisma.table.findFirstOrThrow({
      where: { name: "T3", zoneId: zone.id },
    });
    const deactivated = await app.inject({
      method: "POST",
      url: `/manager/tables/${free.id}/deactivate`,
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(deactivated.statusCode).toBe(200);

    const floor = await app.inject({
      method: "GET",
      url: `/tables?zoneId=${zone.id}`,
      headers: { authorization: `Bearer ${waiterToken}` },
    });
    const names = (
      floor.json() as { tables: Array<{ name: string }> }
    ).tables.map((row) => row.name);
    expect(names).not.toContain("T3");

    const newOrder = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiterToken}` },
      payload: { zoneId: zone.id, tableId: free.id },
    });
    expect(newOrder.statusCode).toBe(409);
  });

  it("returns open time and amount for an occupied table", async () => {
    const token = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const table = await prisma.table.findFirstOrThrow({
      where: { name: "T1", zoneId: zone.id },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id, tableId: table.id },
    });
    expect(created.statusCode).toBe(201);
    const orderId = (created.json() as { order: { id: string } }).order.id;
    const dal = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Dal Tadka" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: dal.id, quantity: 1 },
    });

    const floor = await app.inject({
      method: "GET",
      url: `/tables?zoneId=${zone.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const row = (
      floor.json() as {
        tables: Array<{
          name: string;
          status: string;
          openedAt: string | null;
          totalPaise: number | null;
        }>;
      }
    ).tables.find((item) => item.name === "T1");
    expect(row?.status).toBe("occupied");
    expect(row?.openedAt).toBeTruthy();
    expect(row?.totalPaise).toBeGreaterThan(0);
  });

  it("forbids a waiter from writing tables", async () => {
    const token = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const response = await app.inject({
      method: "POST",
      url: "/manager/tables",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "TX", zoneId: zone.id, seats: 2 },
    });
    expect(response.statusCode).toBe(403);
  });
});
