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

describe("shifts", () => {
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
    return (response.json() as { token: string }).token;
  }

  it("blocks payments without an open shift", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id },
    });
    const orderId = (created.json() as { order: { id: string } }).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: chai.id, quantity: 1 },
    });
    const billed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    const bill = (billed.json() as { bill: { id: string; totalPaise: number } })
      .bill;
    const blocked = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "cash", amountPaise: bill.totalPaise },
    });
    expect(blocked.statusCode).toBe(409);
  });

  it("calculates expected cash from opening, cash payments, and cash refunds", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    const opened = await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${cashier}` },
      payload: { openingCashPaise: 10000 },
    });
    expect(opened.statusCode).toBe(201);
    const shiftId = (opened.json() as { shift: { id: string } }).shift.id;

    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id },
    });
    const orderId = (created.json() as { order: { id: string } }).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: chai.id, quantity: 1 },
    });
    const billed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    const bill = (billed.json() as { bill: { id: string; totalPaise: number } })
      .bill;
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "cash", amountPaise: bill.totalPaise },
    });
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/close`,
      headers: { authorization: `Bearer ${cashier}` },
    });

    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const manager = (
      staffResponse.json() as { staff: StaffMember[] }
    ).staff.find((row) => row.role === "manager");
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/refunds`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        amountPaise: 100,
        method: "cash",
        reason: "Spill",
        approverUserId: manager?.id,
        managerPin: "1002",
      },
    });

    const closed = await app.inject({
      method: "POST",
      url: `/shifts/${shiftId}/close`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { countedCashPaise: 10000 + bill.totalPaise - 100 },
    });
    expect(closed.statusCode).toBe(200);
    const shift = (
      closed.json() as {
        shift: { expectedCashPaise: number; differencePaise: number };
      }
    ).shift;
    expect(shift.expectedCashPaise).toBe(10000 + bill.totalPaise - 100);
    expect(shift.differencePaise).toBe(0);
  });

  it("lets front desk open a shift with an opening cash count", async () => {
    const desk = await login("front_desk", "1006");
    const opened = await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${desk}` },
      payload: { openingCashPaise: 20000 },
    });
    expect(opened.statusCode).toBe(201);
  });
});
