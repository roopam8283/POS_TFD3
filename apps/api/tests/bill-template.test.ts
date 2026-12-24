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

describe("bill template", () => {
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

  it("lets only the owner read and save the template", async () => {
    const owner = await login("owner", "1001");
    const manager = await login("manager", "1002");
    const ownerId = await staffId("owner");

    const forbidden = await app.inject({
      method: "GET",
      url: "/owner/bill-template",
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(forbidden.statusCode).toBe(403);

    const loaded = await app.inject({
      method: "GET",
      url: "/owner/bill-template",
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(loaded.statusCode).toBe(200);
    const body = loaded.json() as {
      snapshot: { title: string; businessName: string };
    };
    expect(body.snapshot.title).toBe("Tax Invoice");

    const managerSave = await app.inject({
      method: "POST",
      url: "/owner/bill-template",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        snapshot: body.snapshot,
        approverUserId: ownerId,
        managerPin: "1001",
      },
    });
    expect(managerSave.statusCode).toBe(403);
  });

  it("previews each zone with the same renderer used for print", async () => {
    const owner = await login("owner", "1001");
    for (const zoneCode of [
      "ground_dining",
      "outdoor_stall",
      "banquet",
      "rooms",
    ]) {
      const preview = await app.inject({
        method: "POST",
        url: "/owner/bill-template/preview",
        headers: { authorization: `Bearer ${owner}` },
        payload: { zoneCode },
      });
      expect(preview.statusCode).toBe(200);
      const text = (preview.json() as { text: string }).text;
      expect(text).toContain("Tax Invoice");
      const printed = await app.inject({
        method: "POST",
        url: "/owner/bill-template/test-print",
        headers: { authorization: `Bearer ${owner}` },
        payload: { zoneCode },
      });
      expect(printed.statusCode).toBe(200);
      expect((printed.json() as { text: string }).text).toBe(text);
    }

    const rooms = await app.inject({
      method: "POST",
      url: "/owner/bill-template/preview",
      headers: { authorization: `Bearer ${owner}` },
      payload: { zoneCode: "rooms" },
    });
    const roomText = (rooms.json() as { text: string }).text;
    expect(roomText).toContain("CGST@2.5");
    expect(roomText).toContain("CGST@6");
    expect(roomText).toContain("Advance paid");
  });

  it("stores template version and zone on the bill and reprint", async () => {
    const owner = await login("owner", "1001");
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    const ownerId = await staffId("owner");
    const loaded = await app.inject({
      method: "GET",
      url: "/owner/bill-template",
      headers: { authorization: `Bearer ${owner}` },
    });
    const snapshot = (
      loaded.json() as { snapshot: Record<string, unknown>; versionId: string }
    ).snapshot;
    const firstVersion = (loaded.json() as { versionId: string }).versionId;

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
    const billId = (billed.json() as { bill: { id: string } }).bill.id;
    const printed = await app.inject({
      method: "POST",
      url: `/bills/${billId}/print`,
      headers: { authorization: `Bearer ${cashier}` },
    });
    expect(printed.statusCode).toBe(200);

    const bill = await prisma.bill.findUniqueOrThrow({ where: { id: billId } });
    expect(bill.zoneCode).toBe("outdoor_stall");
    expect(bill.templateVersionId).toBe(firstVersion);

    const saved = await app.inject({
      method: "POST",
      url: "/owner/bill-template",
      headers: { authorization: `Bearer ${owner}` },
      payload: {
        snapshot: { ...snapshot, title: "Changed Invoice" },
        approverUserId: ownerId,
        managerPin: "1001",
      },
    });
    expect(saved.statusCode).toBe(200);

    const reprint = await app.inject({
      method: "POST",
      url: `/bills/${billId}/reprint`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        reason: "Guest asked for a copy",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(reprint.statusCode).toBe(200);
    const jobId = (reprint.json() as { printJob: { id: string } }).printJob.id;
    const job = await prisma.printJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.zoneCode).toBe("outdoor_stall");
    expect(job.templateVersionId).toBe(firstVersion);
    expect(job.renderedText).toContain("Tax Invoice");
    expect(job.renderedText).not.toContain("Changed Invoice");
  });
});
