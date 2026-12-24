import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { collectExport } from "../src/export/build";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

function kolkataToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

type StaffMember = { id: string; name: string; role: string };
type BookingBody = {
  booking: {
    id: string;
    status: string;
    advancePaise: number;
    balancePaise: number;
    orderId: string | null;
    payments: Array<{ id: string; amountPaise: number }>;
    noteHistory: Array<{ body: string }>;
  };
};

describe("banquet bookings", () => {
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

  async function hallId(): Promise<string> {
    const hall = await prisma.table.findFirstOrThrow({ where: { name: "Hall" } });
    return hall.id;
  }

  async function createEnquiry(
    token: string,
    startsAt: string,
    endsAt: string,
    name = "Asha",
  ) {
    const response = await app.inject({
      method: "POST",
      url: "/bookings",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        tableId: await hallId(),
        customerName: name,
        customerPhone: "9999999999",
        eventType: "Wedding",
        startsAt,
        endsAt,
        guestCount: 100,
        packagePerPlatePaise: 80000,
        notes: "Need stage",
      },
    });
    return response;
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

  it("creates a future enquiry, confirms it, and rejects overlaps with buffer", async () => {
    const token = await login("front_desk", "1006");
    const created = await createEnquiry(
      token,
      "2027-02-10T10:00:00.000Z",
      "2027-02-10T16:00:00.000Z",
    );
    expect(created.statusCode).toBe(201);
    const booking = (created.json() as BookingBody).booking;
    expect(booking.status).toBe("enquiry");

    const confirmed = await app.inject({
      method: "POST",
      url: `/bookings/${booking.id}/confirm`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(confirmed.statusCode).toBe(200);
    expect((confirmed.json() as BookingBody).booking.status).toBe("confirmed");

    const overlap = await createEnquiry(
      token,
      "2027-02-10T16:10:00.000Z",
      "2027-02-10T18:00:00.000Z",
      "Ravi",
    );
    expect(overlap.statusCode).toBe(409);
  });

  it("requires an open shift for advances and updates the balance", async () => {
    const desk = await login("front_desk", "1006");
    const cashier = await login("cashier", "1003");
    const created = await createEnquiry(
      desk,
      "2027-03-01T10:00:00.000Z",
      "2027-03-01T15:00:00.000Z",
      "Neha",
    );
    const id = (created.json() as BookingBody).booking.id;

    const blocked = await app.inject({
      method: "POST",
      url: `/bookings/${id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { amountPaise: 100000, method: "cash" },
    });
    expect(blocked.statusCode).toBe(409);

    await openShift(cashier);
    const paid = await app.inject({
      method: "POST",
      url: `/bookings/${id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { amountPaise: 100000, method: "upi", reference: "UPI1" },
    });
    expect(paid.statusCode).toBe(200);
    expect((paid.json() as BookingBody).booking.advancePaise).toBe(100000);
    expect((paid.json() as BookingBody).booking.balancePaise).toBe(7900000);
  });

  it("requires approval to change a confirmed booking price", async () => {
    const token = await login("manager", "1002");
    const created = await createEnquiry(
      token,
      "2027-04-01T10:00:00.000Z",
      "2027-04-01T14:00:00.000Z",
      "Kiran",
    );
    const id = (created.json() as BookingBody).booking.id;
    await app.inject({
      method: "POST",
      url: `/bookings/${id}/confirm`,
      headers: { authorization: `Bearer ${token}` },
    });

    const denied = await app.inject({
      method: "PATCH",
      url: `/bookings/${id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { packagePerPlatePaise: 90000 },
    });
    expect(denied.statusCode).toBe(403);

    const allowed = await app.inject({
      method: "PATCH",
      url: `/bookings/${id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        packagePerPlatePaise: 90000,
        reason: "Menu upgrade",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it("keeps cancelled booking data and refunds advances only with approval", async () => {
    const desk = await login("manager", "1002");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const created = await createEnquiry(
      desk,
      "2027-05-01T10:00:00.000Z",
      "2027-05-01T14:00:00.000Z",
      "Meera",
    );
    const id = (created.json() as BookingBody).booking.id;
    const paid = await app.inject({
      method: "POST",
      url: `/bookings/${id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { amountPaise: 50000, method: "cash" },
    });
    const paymentId = (paid.json() as BookingBody).booking.payments[0]?.id;

    const cancelled = await app.inject({
      method: "POST",
      url: `/bookings/${id}/cancel`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { reason: "Customer cancelled" },
    });
    expect(cancelled.statusCode).toBe(200);
    const stored = await prisma.booking.findUniqueOrThrow({ where: { id } });
    expect(stored.status).toBe("cancelled");
    expect(stored.customerName).toBe("Meera");

    const refund = await app.inject({
      method: "POST",
      url: `/bookings/${id}/refunds`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: {
        bookingPaymentId: paymentId,
        amountPaise: 50000,
        reason: "Cancelled event",
        approverUserId: await staffId("manager"),
        managerPin: "1002",
      },
    });
    expect(refund.statusCode).toBe(200);
  });

  it("bills event-day extras with the advance deducted and queues prints", async () => {
    const manager = await login("manager", "1002");
    const cashier = await login("cashier", "1003");
    await openShift(cashier);
    const created = await createEnquiry(
      manager,
      "2027-06-01T10:00:00.000Z",
      "2027-06-01T16:00:00.000Z",
      "Pooja",
    );
    const id = (created.json() as BookingBody).booking.id;
    await app.inject({
      method: "POST",
      url: `/bookings/${id}/confirm`,
      headers: { authorization: `Bearer ${manager}` },
    });
    await app.inject({
      method: "POST",
      url: `/bookings/${id}/payments`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { amountPaise: 200000, method: "cash" },
    });

    const eventOrder = await app.inject({
      method: "POST",
      url: `/bookings/${id}/event-order`,
      headers: { authorization: `Bearer ${cashier}` },
    });
    expect(eventOrder.statusCode).toBe(200);
    const orderId = (eventOrder.json() as { orderId: string }).orderId;
    const extra = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Veg Banquet Plate" },
    });
    const added = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${cashier}` },
      payload: { menuItemId: extra.id, quantity: 2 },
    });
    expect(added.statusCode).toBe(200);

    const billed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${cashier}` },
    });
    expect(billed.statusCode).toBe(201);
    const bill = billed.json() as {
      bill: {
        billNumber: string;
        remainingPaise: number;
        taxBreakup: unknown[];
        advanceDeductedPaise: number;
      };
    };
    expect(bill.bill.billNumber).toBeTruthy();
    expect(bill.bill.taxBreakup.length).toBeGreaterThan(0);
    expect(bill.bill.advanceDeductedPaise).toBe(200000);
    expect(bill.bill.remainingPaise).toBeGreaterThan(0);

    const outbox = await prisma.outboxEvent.findFirst({
      where: { eventType: "bill_created" },
    });
    expect(outbox).not.toBeNull();

    const sheet = await app.inject({
      method: "POST",
      url: `/bookings/${id}/print-sheet`,
      headers: { authorization: `Bearer ${manager}` },
    });
    const receipt = await app.inject({
      method: "POST",
      url: `/bookings/${id}/print-receipt`,
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(sheet.statusCode).toBe(200);
    expect(receipt.statusCode).toBe(200);
    const jobs = await prisma.printJob.findMany({
      where: { jobType: { in: ["event_sheet", "booking_receipt"] } },
    });
    expect(jobs.length).toBeGreaterThanOrEqual(2);
  });

  it("reports advances and exports booking rows", async () => {
    const manager = await login("manager", "1002");
    const report = await app.inject({
      method: "GET",
      url: "/bookings/report?from=2027-02-01&to=2027-06-30",
      headers: { authorization: `Bearer ${manager}` },
    });
    expect(report.statusCode).toBe(200);
    const body = report.json() as {
      bookings: unknown[];
      advanceReceivedPaise: number;
    };
    expect(body.bookings.length).toBeGreaterThan(0);
    expect(body.advanceReceivedPaise).toBeGreaterThan(0);

    const outlet = await prisma.outlet.findFirstOrThrow();
    const exportedBookings = await collectExport(
      prisma,
      outlet.id,
      "2027-02-01",
      "2027-06-30",
      ["bookings"],
    );
    expect(exportedBookings.bookings.length).toBeGreaterThan(0);

    const today = kolkataToday();
    const exportedPayments = await collectExport(
      prisma,
      outlet.id,
      today,
      today,
      ["booking_payments"],
    );
    expect(exportedPayments.booking_payments.length).toBeGreaterThan(0);
  });
});
