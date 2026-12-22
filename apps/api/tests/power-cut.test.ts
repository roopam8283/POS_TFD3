import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { setTransactionFault } from "../src/billing/transaction-fault";
import { loadConfig } from "../src/config";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; role: string };

describe("power-cut safety", () => {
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
      throw new Error(`Missing ${role}`);
    }
    const response = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: member.id, pin },
    });
    return (response.json() as { token: string }).token;
  }

  async function openShift(token: string): Promise<void> {
    const current = await app.inject({
      method: "GET",
      url: "/shifts/current",
      headers: { authorization: `Bearer ${token}` },
    });
    if ((current.json() as { shift: { id: string } | null }).shift) {
      return;
    }
    const opened = await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${token}` },
      payload: { openingCashPaise: 100000 },
    });
    expect(opened.statusCode).toBe(201);
  }

  async function readyBill(token: string, cashier: string) {
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id },
    });
    const orderId = (created.json() as { order: { id: string } }).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: chai.id, quantity: 1 },
    });
    const billed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${token}` },
    });
    const bill = (billed.json() as { bill: { id: string; totalPaise: number } })
      .bill;
    return { orderId, bill, cashier };
  }

  it("rolls back a bill when the outbox write does not finish", async () => {
    const waiter = await login("waiter", "1004");
    const beforeBills = await prisma.bill.count();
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
    const beforeEvents = await prisma.outboxEvent.count();
    setTransactionFault("bill");
    const failed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    expect(failed.statusCode).toBeGreaterThanOrEqual(500);
    expect(await prisma.bill.count()).toBe(beforeBills);
    expect(await prisma.outboxEvent.count()).toBe(beforeEvents);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe("open");
  });

  it("rolls back a payment when the outbox write does not finish", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await readyBill(waiter, cashier);
    const before = await prisma.payment.count();
    const events = await prisma.outboxEvent.count();
    setTransactionFault("payment");
    const failed = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "cash", amountPaise: bill.totalPaise },
    });
    expect(failed.statusCode).toBeGreaterThanOrEqual(500);
    expect(await prisma.payment.count()).toBe(before);
    expect(await prisma.outboxEvent.count()).toBe(events);
  });

  it("rolls back closing a bill when the outbox write does not finish", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await readyBill(waiter, cashier);
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "upi", amountPaise: bill.totalPaise, reference: "U" },
    });
    const events = await prisma.outboxEvent.count();
    setTransactionFault("close");
    const failed = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/close`,
      headers: { authorization: `Bearer ${cashier}` },
    });
    expect(failed.statusCode).toBeGreaterThanOrEqual(500);
    const stored = await prisma.bill.findUniqueOrThrow({ where: { id: bill.id } });
    expect(stored.status).toBe("open");
    expect(await prisma.outboxEvent.count()).toBe(events);
  });
});
