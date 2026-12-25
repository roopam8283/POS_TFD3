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

type StaffMember = { id: string; name: string; role: string };
type BillBody = {
  bill: {
    id: string;
    billNumber: string;
    totalPaise: number;
    remainingPaise: number;
    status: string;
    payments: Array<{ changePaise: number | null }>;
  };
};

describe("billing", () => {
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

  async function staffId(role: string): Promise<string> {
    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const staff = (staffResponse.json() as { staff: StaffMember[] }).staff;
    const member = staff.find((row) => row.role === role);
    if (!member) {
      throw new Error(`Missing staff role ${role}`);
    }
    return member.id;
  }

  async function login(role: string, pin: string): Promise<string> {
    const response = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: await staffId(role), pin },
    });
    expect(response.statusCode).toBe(200);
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

  async function billedStallOrder(token: string) {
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
    expect(billed.statusCode).toBe(201);
    return { orderId, bill: (billed.json() as BillBody).bill };
  }

  it("rejects split payments that do not equal the total and accepts an exact mix", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await billedStallOrder(waiter);

    const waiterPay = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { method: "cash", amountPaise: bill.totalPaise },
    });
    expect(waiterPay.statusCode).toBe(403);

    const half = Math.trunc(bill.totalPaise / 2);
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "upi", amountPaise: half, reference: "UPI1" },
    });
    const closeEarly = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/close`,
      headers: { authorization: `Bearer ${cashier}` },
    });
    expect(closeEarly.statusCode).toBe(409);

    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "card", amountPaise: bill.totalPaise - half },
    });
    const closed = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/close`,
      headers: { authorization: `Bearer ${cashier}` },
    });
    expect(closed.statusCode).toBe(200);
    expect((closed.json() as BillBody).bill.status).toBe("paid");
  });

  it("returns cash change from tendered amount", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await billedStallOrder(waiter);
    const paid = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        method: "cash",
        amountPaise: bill.totalPaise,
        tenderedPaise: bill.totalPaise + 500,
      },
    });
    expect(paid.statusCode).toBe(200);
    expect((paid.json() as BillBody).bill.payments[0]?.changePaise).toBe(500);
  });

  it("creates unique gap-free bill numbers under parallel requests", async () => {
    const waiter = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });

    const orderIds: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const created = await app.inject({
        method: "POST",
        url: "/orders",
        headers: { authorization: `Bearer ${waiter}` },
        payload: { zoneId: zone.id },
      });
      const orderId = (created.json() as { order: { id: string } }).order.id;
      await app.inject({
        method: "POST",
        url: `/orders/${orderId}/items`,
        headers: { authorization: `Bearer ${waiter}` },
        payload: { menuItemId: chai.id, quantity: 1 },
      });
      orderIds.push(orderId);
    }

    const results = await Promise.all(
      orderIds.map((orderId) =>
        app.inject({
          method: "POST",
          url: `/orders/${orderId}/bill`,
          headers: { authorization: `Bearer ${waiter}` },
        }),
      ),
    );
    const numbers = results.map(
      (result) => (result.json() as BillBody).bill.billNumber,
    );
    expect(new Set(numbers).size).toBe(5);
    const seq = numbers
      .map((value) => Number(value.split("-").at(-1)))
      .sort((a, b) => a - b);
    for (let i = 1; i < seq.length; i += 1) {
      expect(seq[i]).toBe((seq[i - 1] ?? 0) + 1);
    }
  });

  it("allows item edits on an unpaid billed order and refreshes the bill", async () => {
    const waiter = await login("waiter", "1004");
    const { orderId, bill } = await billedStallOrder(waiter);
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    const edit = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: chai.id, quantity: 1 },
    });
    expect(edit.statusCode).toBe(200);
    const refreshed = await app.inject({
      method: "GET",
      url: `/bills/${bill.id}`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    expect(refreshed.statusCode).toBe(200);
    const nextBill = (refreshed.json() as BillBody).bill;
    expect(nextBill.totalPaise).toBeGreaterThan(bill.totalPaise);
  });

  it("requires a manager PIN for refunds", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await billedStallOrder(waiter);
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

    const denied = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/refunds`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        amountPaise: 100,
        reason: "Wrong item",
        approverUserId: await staffId("cashier"),
        managerPin: "1003",
      },
    });
    expect(denied.statusCode).toBe(403);

    const allowed = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/refunds`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        amountPaise: 100,
        reason: "Wrong item",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it("blocks a waiter from refunding a paid bill", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await billedStallOrder(waiter);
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

    const denied = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/refunds`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        amountPaise: 100,
        reason: "Wrong item",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("does not keep a discount approval when the bill is already paid", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { orderId, bill } = await billedStallOrder(waiter);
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

    const denied = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/discount`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        type: "flat",
        value: 100,
        reason: "Too late",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(denied.statusCode).toBe(409);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "bill_discount", entityId: orderId },
    });
    expect(audit).toBeNull();
  });

  it("rolls back a refund approval when the refund write fails", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await billedStallOrder(waiter);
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

    setTransactionFault("refund");
    const failed = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/refunds`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        amountPaise: 100,
        reason: "Wrong item",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(failed.statusCode).toBe(500);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "bill_refund", entityId: bill.id },
    });
    expect(audit).toBeNull();
    const refunds = await prisma.refund.count({ where: { billId: bill.id } });
    expect(refunds).toBe(0);
  });

  it("writes bill and payment outbox events in the same flow", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const { bill } = await billedStallOrder(waiter);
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

    const events = await prisma.outboxEvent.findMany({
      where: {
        eventType: { in: ["bill_created", "payment_added", "bill_paid"] },
      },
    });
    const types = new Set(events.map((event) => event.eventType));
    expect(types.has("bill_created")).toBe(true);
    expect(types.has("payment_added")).toBe(true);
    expect(types.has("bill_paid")).toBe(true);
  });
});
