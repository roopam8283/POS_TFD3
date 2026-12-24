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

describe("approvals", () => {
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

  async function billedOrder(
    token: string,
    target: Awaited<ReturnType<typeof buildApp>> = app,
  ) {
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const created = await target.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id },
    });
    const orderId = (created.json() as { order: { id: string } }).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    await target.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: chai.id, quantity: 1 },
    });
    const billed = await target.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${token}` },
    });
    return {
      orderId,
      billId: (billed.json() as { bill: { id: string } }).bill.id,
    };
  }

  it("writes audit entries with old and new values", async () => {
    const waiter = await login("waiter", "1004");
    const { orderId } = await billedOrder(waiter);
    const discounted = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/discount`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        type: "flat",
        value: 100,
        reason: "Regular guest",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(discounted.statusCode).toBe(200);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "bill_discount", entityId: orderId },
    });
    expect(audit?.detail).toMatchObject({
      reason: "Regular guest",
      oldValues: { discountValue: 0 },
      newValues: { discountType: "flat", discountValue: 100 },
    });
  });

  it("rejects a waiter approval PIN", async () => {
    const waiter = await login("waiter", "1004");
    const { orderId } = await billedOrder(waiter);
    const denied = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/discount`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        type: "flat",
        value: 100,
        reason: "No",
        approverUserId: await staffId("waiter"),
        managerPin: "1004",
      },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("rejects a wrong PIN and counts it toward lockout", async () => {
    const waiter = await login("waiter", "1004");
    const managerId = await staffId("manager");
    const { orderId } = await billedOrder(waiter);
    const denied = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/discount`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        type: "flat",
        value: 100,
        reason: "No",
        approverUserId: managerId,
        managerPin: "9999",
      },
    });
    expect(denied.statusCode).toBe(403);
    const manager = await prisma.user.findUniqueOrThrow({
      where: { id: managerId },
    });
    expect(manager.failedPinAttempts).toBeGreaterThan(0);
  });

  it("rate limits approvals by IP and by approver account", async () => {
    const limited = await buildApp({
      prisma,
      config: {
        ...loadConfig(),
        approvalRateLimitIpMax: 3,
        approvalRateLimitAccountMax: 2,
      },
    });
    try {
      const waiterLogin = await limited.inject({
        method: "POST",
        url: "/auth/login",
        payload: { userId: await staffId("waiter"), pin: "1004" },
      });
      const waiter = (waiterLogin.json() as { token: string }).token;
      const managerId = await staffId("manager");
      const ownerId = await staffId("owner");
      const { orderId } = await billedOrder(waiter, limited);

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const denied = await limited.inject({
          method: "POST",
          url: `/orders/${orderId}/discount`,
          headers: { authorization: `Bearer ${waiter}` },
          payload: {
            type: "flat",
            value: 100,
            reason: "No",
            approverUserId: managerId,
            managerPin: "9999",
          },
        });
        expect(denied.statusCode).toBe(403);
      }

      const accountLimited = await limited.inject({
        method: "POST",
        url: `/orders/${orderId}/discount`,
        headers: { authorization: `Bearer ${waiter}` },
        payload: {
          type: "flat",
          value: 100,
          reason: "No",
          approverUserId: managerId,
          managerPin: "9999",
        },
      });
      expect(accountLimited.statusCode).toBe(429);

      const ipLimited = await limited.inject({
        method: "POST",
        url: `/orders/${orderId}/discount`,
        headers: { authorization: `Bearer ${waiter}` },
        payload: {
          type: "flat",
          value: 100,
          reason: "No",
          approverUserId: ownerId,
          managerPin: "9999",
        },
      });
      expect(ipLimited.statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
