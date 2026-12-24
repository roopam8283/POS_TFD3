import { mkdtempSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { setTransactionFault } from "../src/billing/transaction-fault";
import { loadConfig } from "../src/config";
import { readZipEntry } from "../src/export/build";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; role: string };

function kolkataToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

describe("export", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
    runSeed(TEST_DATABASE_URL);
    process.env.EXPORT_DIR = mkdtempSync(path.join(tmpdir(), "pos-exports-"));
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
      throw new Error(`Missing ${role}`);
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

  async function openShift(token: string): Promise<void> {
    const opened = await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${token}` },
      payload: { openingCashPaise: 100000 },
    });
    expect(opened.statusCode).toBe(201);
  }

  async function paidBill(waiter: string, cashier: string) {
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
    return bill.id;
  }

  it("rejects an export without a manager PIN and audits a valid one", async () => {
    const waiter = await login("waiter", "1004");
    const manager = await login("manager", "1002");
    const today = kolkataToday();
    const denied = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        from: today,
        to: today,
        types: ["payments"],
        format: "csv",
        managerPin: "1002",
      },
    });
    expect(denied.statusCode).toBe(403);

    const missingPin = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["payments"],
        format: "csv",
        approverUserId: await staffId("manager"),
        managerPin: "0000",
      },
    });
    expect(missingPin.statusCode).toBe(403);

    const created = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["sales", "payments"],
        format: "csv",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(created.statusCode).toBe(201);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "export_create" },
    });
    expect(audit?.detail).toMatchObject({
      format: "csv",
      range: { from: today, to: today },
    });
  });

  it("writes an approval audit entry and skips files when the PIN is rejected", async () => {
    const manager = await login("manager", "1002");
    const managerId = await staffId("manager");
    const today = kolkataToday();
    const exportDir = process.env.EXPORT_DIR;
    if (!exportDir) {
      throw new Error("Missing EXPORT_DIR");
    }
    const recordsBefore = await prisma.exportRecord.count();
    const filesBefore = readdirSync(exportDir);

    const rejected = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["sales", "payments"],
        format: "csv",
        approverUserId: managerId,
        managerPin: "9999",
      },
    });
    expect(rejected.statusCode).toBe(403);
    expect(await prisma.exportRecord.count()).toBe(recordsBefore);
    expect(readdirSync(exportDir)).toEqual(filesBefore);

    const created = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["refunds", "menu_items"],
        format: "json",
        approverUserId: managerId,
        managerPin: "1002",
      },
    });
    expect(created.statusCode).toBe(201);
    const exportId = (created.json() as { export: { id: string } }).export.id;
    const audit = await prisma.auditLog.findFirst({
      where: { action: "export_create", entityType: "export" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.actorUserId).toBe(managerId);
    expect(audit?.detail).toMatchObject({
      requestedByUserId: managerId,
      approvedByUserId: managerId,
      reason: "Create export",
      selfApproval: true,
      format: "json",
      rangeFrom: today,
      rangeTo: today,
      range: { from: today, to: today },
      types: ["refunds", "menu_items"],
      newValues: {
        format: "json",
        rangeFrom: today,
        rangeTo: today,
        types: ["refunds", "menu_items"],
      },
    });
    expect(exportId).toBeTruthy();
  });

  it("rolls back an export approval when the export record write fails", async () => {
    const manager = await login("manager", "1002");
    const today = kolkataToday();
    const before = await prisma.auditLog.count({
      where: { action: "export_create" },
    });
    setTransactionFault("export");
    const failed = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["payments"],
        format: "csv",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(failed.statusCode).toBe(500);
    expect(
      await prisma.auditLog.count({ where: { action: "export_create" } }),
    ).toBe(before);
  });

  it("includes both ends of the range and matches the manifest", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    const manager = await login("manager", "1002");
    await openShift(cashier);
    await paidBill(waiter, cashier);
    const today = kolkataToday();
    const empty = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: "2020-01-01",
        to: "2020-01-01",
        types: ["sales", "payments"],
        format: "csv",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    const emptyId = (empty.json() as { export: { id: string } }).export.id;
    const emptyRow = await prisma.exportRecord.findUniqueOrThrow({
      where: { id: emptyId },
    });
    const emptySales = readZipEntry(emptyRow.filePath, "sales.csv");
    expect(emptySales.trim().split("\n")).toHaveLength(1);

    const created = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["sales", "payments"],
        format: "csv",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    const id = (created.json() as { export: { id: string } }).export.id;
    const row = await prisma.exportRecord.findUniqueOrThrow({ where: { id } });
    const sales = readZipEntry(row.filePath, "sales.csv");
    const payments = readZipEntry(row.filePath, "payments.csv");
    const manifest = JSON.parse(readZipEntry(row.filePath, "manifest.json")) as {
      files: Array<{ name: string; records: number; sha256: string }>;
    };
    expect(sales.trim().split("\n").length).toBeGreaterThan(1);
    for (const file of manifest.files) {
      const body = readZipEntry(row.filePath, file.name);
      const records = body.trim().split("\n").length - 1;
      expect(file.records).toBe(records);
      expect(file.sha256).toBe(createHash("sha256").update(body).digest("hex"));
    }
    expect(payments).toContain("cash");
  });

  it("refuses export downloads outside EXPORT_DIR and 404s missing files", async () => {
    const manager = await login("manager", "1002");
    const today = kolkataToday();
    const created = await app.inject({
      method: "POST",
      url: "/exports",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        from: today,
        to: today,
        types: ["payments"],
        format: "csv",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { export: { id: string } }).export.id;
    const row = await prisma.exportRecord.findUniqueOrThrow({ where: { id } });

    const outside = path.join(tmpdir(), `pos-export-outside-${Date.now()}.zip`);
    writeFileSync(outside, "not-an-export");
    await prisma.exportRecord.update({
      where: { id },
      data: { filePath: outside },
    });
    const escaped = await app.inject({
      method: "GET",
      url: `/exports/${id}/download`,
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(escaped.statusCode).toBe(404);
    unlinkSync(outside);

    await prisma.exportRecord.update({
      where: { id },
      data: { filePath: row.filePath },
    });
    unlinkSync(row.filePath);
    const missing = await app.inject({
      method: "GET",
      url: `/exports/${id}/download`,
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(missing.statusCode).toBe(404);
  });
});
