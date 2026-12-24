import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { financialYearLabel } from "../src/billing/financial-year";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };

describe("bill numbers", () => {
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

  async function billOne(token: string): Promise<string> {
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
    return (billed.json() as { bill: { billNumber: string } }).bill.billNumber;
  }

  it("uses prefix and starting number, then locks after the first bill", async () => {
    const owner = await login("owner", "1001");
    const waiter = await login("waiter", "1004");
    const ownerId = await staffId("owner");

    const saved = await app.inject({
      method: "POST",
      url: "/owner/bill-series",
      headers: { authorization: `Bearer ${owner}` },
      payload: {
        mode: "shared",
        prefix: "Top",
        startNumber: 10,
        approverUserId: ownerId,
        managerPin: "1001",
      },
    });
    expect(saved.statusCode).toBe(200);

    const first = await billOne(waiter);
    expect(first).toBe(`Top-${financialYearLabel()}-10`);
    const second = await billOne(waiter);
    expect(second).toBe(`Top-${financialYearLabel()}-11`);

    const locked = await app.inject({
      method: "POST",
      url: "/owner/bill-series",
      headers: { authorization: `Bearer ${owner}` },
      payload: {
        mode: "per_zone",
        prefix: "Top",
        startNumber: 1,
        zonePrefixes: {
          ground_dining: "Top",
          outdoor_stall: "Stl",
          banquet: "Ban",
          rooms: "Room",
        },
        approverUserId: ownerId,
        managerPin: "1001",
      },
    });
    expect(locked.statusCode).toBe(409);

    const manager = await login("manager", "1002");
    const forbidden = await app.inject({
      method: "POST",
      url: "/owner/bill-series",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        mode: "shared",
        prefix: "X",
        startNumber: 1,
        approverUserId: ownerId,
        managerPin: "1001",
      },
    });
    expect(forbidden.statusCode).toBe(403);
  });
});
