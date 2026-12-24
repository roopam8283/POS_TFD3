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

describe("GET /health", () => {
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

  it("returns OK", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "OK" });
  });

  it("hides internal error messages behind a generic 500 body", async () => {
    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const waiter = (
      staffResponse.json() as { staff: Array<{ id: string; role: string }> }
    ).staff.find((row) => row.role === "waiter");
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: waiter?.id, pin: "1004" },
    });
    const token = (login.json() as { token: string }).token;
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
    setTransactionFault("bill");
    const failed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(failed.statusCode).toBe(500);
    expect(failed.json()).toEqual({ error: "Internal Server Error" });
    expect(failed.body).not.toContain("Injected fault");
    expect(failed.body).not.toContain("stack");
  });
});
