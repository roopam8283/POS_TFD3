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

describe("day-end", () => {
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
    return (response.json() as { token: string }).token;
  }

  it("refuses to close while orders or shifts are open", async () => {
    const waiter = await login("waiter", "1004");
    const manager = await login("manager", "1002");
    const cashier = await login("cashier", "1003");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id },
    });
    await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${cashier}` },
      payload: { openingCashPaise: 5000 },
    });

    const blocked = await app.inject({
      method: "POST",
      url: "/day-end/close",
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(blocked.statusCode).toBe(409);
    const body = blocked.json() as {
      blockers: { openOrders: unknown[]; openShifts: unknown[] };
    };
    expect(body.blockers.openOrders.length).toBeGreaterThan(0);
    expect(body.blockers.openShifts.length).toBeGreaterThan(0);
  });

  it("matches payment and tax totals, then locks the closed day", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    const manager = await login("manager", "1002");

    const openOrders = await prisma.order.findMany({
      where: { status: { in: ["open", "kot_sent", "served", "billed"] } },
    });
    for (const order of openOrders) {
      if (order.status === "open") {
        await app.inject({
          method: "POST",
          url: `/orders/${order.id}/cancel`,
          headers: { authorization: `Bearer ${waiter}` },
        });
      }
    }
    const openShift = await prisma.shift.findFirst({ where: { status: "open" } });
    if (openShift) {
      await app.inject({
        method: "POST",
        url: `/shifts/${openShift.id}/close`,
        headers: { authorization: `Bearer ${cashier}` },
        payload: { countedCashPaise: openShift.openingCashPaise },
      });
    }

    await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${cashier}` },
      payload: { openingCashPaise: 20000 },
    });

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
    const bill = (
      billed.json() as {
        bill: { id: string; totalPaise: number; taxPaise: number };
      }
    ).bill;
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { method: "upi", amountPaise: bill.totalPaise, reference: "UPI9" },
    });
    await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/close`,
      headers: { authorization: `Bearer ${cashier}` },
    });

    const current = await app.inject({
      method: "GET",
      url: "/shifts/current",
      headers: { authorization: `Bearer ${cashier}` },
    });
    const shiftId = (current.json() as { shift: { id: string } }).shift.id;
    await app.inject({
      method: "POST",
      url: `/shifts/${shiftId}/close`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { countedCashPaise: 20000 },
    });

    const preview = await app.inject({
      method: "GET",
      url: "/day-end",
      headers: { authorization: `Bearer ${manager}` },
    });
    const report = (
      preview.json() as {
        report: {
          byPaymentMode: { upi: number };
          byTaxRate: Record<string, number>;
          salesPaise: number;
        };
      }
    ).report;
    expect(report.byPaymentMode.upi).toBe(bill.totalPaise);
    expect(report.salesPaise).toBe(bill.totalPaise);
    expect(report.byTaxRate["500"]).toBe(bill.taxPaise);

    const closed = await app.inject({
      method: "POST",
      url: "/day-end/close",
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(closed.statusCode).toBe(200);
    const outbox = await prisma.outboxEvent.findFirst({
      where: { eventType: "day_closed" },
    });
    expect(outbox).not.toBeNull();

    const locked = await app.inject({
      method: "POST",
      url: `/bills/${bill.id}/refunds`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        amountPaise: 100,
        reason: "Too late",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(locked.statusCode).toBe(409);
  });
});
