import net from "node:net";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { processJob, processQueueOnce } from "@pos/worker/dist/queue.js";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };

function startFakePrinter(): Promise<{
  port: number;
  received: Buffer[];
  close: () => Promise<void>;
}> {
  const received: Buffer[] = [];
  const server = net.createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on("data", (chunk) => {
      chunks.push(chunk);
    });
    socket.on("end", () => {
      received.push(Buffer.concat(chunks));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        port,
        received,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

describe("print service", () => {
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

  it("splits KOTs by station and only prints the new batch later", async () => {
    const token = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const table = await prisma.table.findFirstOrThrow({ where: { name: "T2" } });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id, tableId: table.id },
    });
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
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/send`,
      headers: { authorization: `Bearer ${token}` },
    });

    const firstJobs = await prisma.printJob.findMany({
      where: { jobType: "kot" },
    });
    expect(firstJobs.some((job) => job.renderedText.includes("Dal Tadka"))).toBe(
      true,
    );

    const roti = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Tandoori Roti" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: roti.id, quantity: 1 },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/send`,
      headers: { authorization: `Bearer ${token}` },
    });

    const later = await prisma.printJob.findMany({
      where: { jobType: "kot" },
      orderBy: { createdAt: "desc" },
    });
    expect(later[0]?.renderedText).toContain("Tandoori Roti");
    expect(later[0]?.renderedText).not.toContain("Dal Tadka");
  });

  it("sends bytes to a fake TCP printer and keeps queue order", async () => {
    const printerServer = await startFakePrinter();
    const printer = await prisma.printer.findFirstOrThrow({
      where: { station: "counter" },
    });
    await prisma.printer.update({
      where: { id: printer.id },
      data: { ipAddress: "127.0.0.1", port: printerServer.port },
    });

    const first = await prisma.printJob.create({
      data: {
        outletId: printer.outletId,
        printerId: printer.id,
        jobType: "bill",
        payload: {},
        renderedText: "FIRST\n",
        status: "queued",
      },
    });
    await prisma.printJob.create({
      data: {
        outletId: printer.outletId,
        printerId: printer.id,
        jobType: "bill",
        payload: {},
        renderedText: "SECOND\n",
        status: "queued",
      },
    });

    await processQueueOnce(prisma, async (host, port, payload) => {
      await new Promise<void>((resolve, reject) => {
        const socket = net.connect(port, host, () => {
          socket.end(payload);
        });
        socket.on("close", () => resolve());
        socket.on("error", reject);
      });
    }, 10);
    await processQueueOnce(prisma, async (host, port, payload) => {
      await new Promise<void>((resolve, reject) => {
        const socket = net.connect(port, host, () => {
          socket.end(payload);
        });
        socket.on("close", () => resolve());
        socket.on("error", reject);
      });
    }, 10);

    const printedFirst = await prisma.printJob.findUniqueOrThrow({
      where: { id: first.id },
    });
    expect(printedFirst.status).toBe("printed");
    expect(printerServer.received[0]?.toString("ascii")).toContain("FIRST");
    expect(printerServer.received[1]?.toString("ascii")).toContain("SECOND");
    await printerServer.close();
  });

  it("retries three times then marks the job failed", async () => {
    const printer = await prisma.printer.findFirstOrThrow({
      where: { station: "main_kitchen" },
    });
    const job = await prisma.printJob.create({
      data: {
        outletId: printer.outletId,
        printerId: printer.id,
        jobType: "kot",
        payload: {},
        renderedText: "FAIL\n",
        status: "queued",
      },
    });
    let calls = 0;
    await processJob(
      prisma,
      job,
      printer,
      async () => {
        calls += 1;
        throw new Error("printer offline");
      },
      5,
    );
    const failed = await prisma.printJob.findUniqueOrThrow({
      where: { id: job.id },
    });
    expect(calls).toBe(3);
    expect(failed.status).toBe("failed");
    expect(failed.lastError).toContain("printer offline");
  });

  it("reprints as DUPLICATE and writes audit_log", async () => {
    const cashier = await login("cashier", "1003");
    const job = await prisma.printJob.findFirstOrThrow({
      where: { jobType: "kot" },
    });
    const reprint = await app.inject({
      method: "POST",
      url: `/print-jobs/${job.id}/reprint`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {},
    });
    expect(reprint.statusCode).toBe(200);
    const body = reprint.json() as {
      job: { renderedText: string; isDuplicate: boolean };
    };
    expect(body.job.isDuplicate).toBe(true);
    expect(body.job.renderedText).toContain("DUPLICATE");
    const audit = await prisma.auditLog.findFirst({
      where: { action: "print_reprint" },
    });
    expect(audit).not.toBeNull();
  });

  it("opens the cash drawer only for cash bills", async () => {
    const waiter = await login("waiter", "1004");
    const cashier = await login("cashier", "1003");
    const opened = await app.inject({
      method: "POST",
      url: "/shifts/open",
      headers: { authorization: `Bearer ${cashier}` },
      payload: { openingCashPaise: 100000 },
    });
    expect(opened.statusCode).toBe(201);
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });

    async function billedPaid(method: "cash" | "upi") {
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
      const billed = await app.inject({
        method: "POST",
        url: `/orders/${orderId}/bill`,
        headers: { authorization: `Bearer ${waiter}` },
      });
      const bill = (billed.json() as { bill: { id: string; totalPaise: number } })
        .bill;
      const paid = await app.inject({
        method: "POST",
        url: `/bills/${bill.id}/payments`,
        headers: { authorization: `Bearer ${cashier}` },
        payload: { method, amountPaise: bill.totalPaise },
      });
      expect(paid.statusCode).toBe(200);
      const printed = await app.inject({
        method: "POST",
        url: `/bills/${bill.id}/print`,
        headers: { authorization: `Bearer ${cashier}` },
      });
      expect(printed.statusCode).toBe(200);
      return prisma.printJob.findFirstOrThrow({
        where: { jobType: "bill" },
        orderBy: { createdAt: "desc" },
      });
    }

    const cashJob = await billedPaid("cash");
    const upiJob = await billedPaid("upi");
    expect(cashJob.openDrawer).toBe(true);
    expect(upiJob.openDrawer).toBe(false);
  });

  it("ignores openDrawer on reprint and requires approval to open the drawer", async () => {
    const cashier = await login("cashier", "1003");
    const manager = await login("manager", "1002");
    const job = await prisma.printJob.findFirstOrThrow({
      where: { jobType: "kot" },
    });
    const reprint = await app.inject({
      method: "POST",
      url: `/print-jobs/${job.id}/reprint`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { openDrawer: true },
    });
    expect(reprint.statusCode).toBe(200);
    const reprintId = (reprint.json() as { job: { id: string } }).job.id;
    const reprintRow = await prisma.printJob.findUniqueOrThrow({
      where: { id: reprintId },
    });
    expect(reprintRow.openDrawer).toBe(false);

    const denied = await app.inject({
      method: "POST",
      url: "/print-jobs/drawer",
      headers: { authorization: `Bearer ${manager}` },
      payload: {},
    });
    expect(denied.statusCode).toBe(400);

    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const managerStaff = (
      staffResponse.json() as { staff: StaffMember[] }
    ).staff.find((row) => row.role === "manager");
    const opened = await app.inject({
      method: "POST",
      url: "/print-jobs/drawer",
      headers: { authorization: `Bearer ${manager}` },
      payload: {
        reason: "Need change",
        approverUserId: managerStaff?.id,
        managerPin: "1002",
      },
    });
    expect(opened.statusCode).toBe(200);
    const drawerJob = await prisma.printJob.findFirstOrThrow({
      where: { payload: { equals: { drawerOnly: true } } },
      orderBy: { createdAt: "desc" },
    });
    expect(drawerJob.openDrawer).toBe(true);
  });
});
