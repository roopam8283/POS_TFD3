import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { calculateBill } from "../src/billing/calculate";
import { loadConfig } from "../src/config";
import { collectExport } from "../src/export/build";
import { businessDate } from "../src/day-end/business-date";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };
type StayBody = {
  stay: {
    id: string;
    status: string;
    guestName: string;
    idType: string;
    idLastFour: string;
    tariffPaise: number;
    taxRateBps: number;
    expectedCheckOutDate: string;
    billId: string | null;
    folioLocked: boolean;
    advancePaise: number;
    remainingPaise: number;
    lines: Array<{
      id: string;
      kind: string;
      description: string;
      quantity: number;
      unitPricePaise: number;
      taxRateBps: number;
      removed: boolean;
    }>;
    unpostedOrders: Array<{ id: string; status: string }>;
  };
};

function addDays(dateLabel: string, days: number): string {
  const start = new Date(`${dateLabel}T00:00:00+05:30`);
  const next = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  return businessDate(next);
}

describe("room stays and folios", () => {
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

  async function roomByNumber(number: string) {
    return prisma.room.findFirstOrThrow({ where: { number } });
  }

  async function vacantRoom(number: string) {
    const room = await roomByNumber(number);
    await prisma.stay.updateMany({
      where: { roomId: room.id, status: "in_house" },
      data: { status: "checked_out", folioLocked: true },
    });
    if (room.status !== "vacant") {
      return prisma.room.update({
        where: { id: room.id },
        data: { status: "vacant" },
      });
    }
    return room;
  }

  async function checkIn(
    token: string,
    roomNumber: string,
    extras: Record<string, unknown> = {},
  ) {
    const room = await roomByNumber(roomNumber);
    const today = businessDate();
    return app.inject({
      method: "POST",
      url: "/stays",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        roomId: room.id,
        guestName: "Meera",
        guestPhone: "9876543210",
        idType: "aadhaar",
        idLastFour: "4321",
        guestCount: 2,
        expectedCheckOutDate: addDays(today, 1),
        tariffPaise: room.tariffPaise,
        ...extras,
      },
    });
  }

  async function managerApproval() {
    return {
      approverUserId: await staffId("manager"),
      managerPin: "1002",
      reason: "Approved stay change",
    };
  }

  it("checks in with last four ID digits only and occupies the room", async () => {
    const desk = await login("front_desk", "1006");
    await vacantRoom("201");
    await vacantRoom("202");
    const created = await checkIn(desk, "201");
    expect(created.statusCode).toBe(201);
    const stay = (created.json() as StayBody).stay;
    expect(stay.idLastFour).toBe("4321");
    expect(stay.idType).toBe("aadhaar");
    expect(JSON.stringify(created.json())).not.toContain("123412341234");

    const stored = await prisma.stay.findUniqueOrThrow({ where: { id: stay.id } });
    expect(stored.idLastFour).toBe("4321");
    expect("idNumber" in stored).toBe(false);

    const room = await roomByNumber("201");
    expect(room.status).toBe("occupied");

    const second = await checkIn(desk, "201", { guestName: "Other" });
    expect(second.statusCode).toBe(409);

    const fullId = await checkIn(desk, "202", { idNumber: "123412341234" });
    expect(fullId.statusCode).toBe(400);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "stay_checked_in", entityId: stay.id },
    });
    const outbox = await prisma.outboxEvent.findFirst({
      where: { eventType: "stay.checked_in" },
    });
    expect(audit).not.toBeNull();
    expect(outbox).not.toBeNull();
  });

  it("posts one room-night line per night with room-type tax", async () => {
    const desk = await login("front_desk", "1006");
    const room = await vacantRoom("202");
    const today = businessDate();
    const created = await checkIn(desk, "202", {
      expectedCheckOutDate: addDays(today, 2),
      tariffPaise: room.tariffPaise,
    });
    expect(created.statusCode).toBe(201);
    const stay = (created.json() as StayBody).stay;
    const nights = stay.lines.filter((line) => line.kind === "room_night");
    expect(nights).toHaveLength(2);
    expect(nights[0]?.unitPricePaise).toBe(room.tariffPaise);
    expect(nights[0]?.taxRateBps).toBe(room.taxRateBps);
  });

  it("requires an open shift for stay advances and lets front desk take them", async () => {
    const desk = await login("front_desk", "1006");
    const waiter = await login("waiter", "1004");
    await vacantRoom("201");
    const created = await checkIn(desk, "201", { guestName: "Advance Guest" });
    const stayId = (created.json() as StayBody).stay.id;

    const noShift = await app.inject({
      method: "POST",
      url: `/stays/${stayId}/advances`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { amountPaise: 50000, method: "cash" },
    });
    expect(noShift.statusCode).toBe(409);

    const waiterPay = await app.inject({
      method: "POST",
      url: `/stays/${stayId}/advances`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { amountPaise: 50000, method: "cash" },
    });
    expect(waiterPay.statusCode).toBe(403);

    await openShift(desk);
    const paid = await app.inject({
      method: "POST",
      url: `/stays/${stayId}/advances`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { amountPaise: 50000, method: "upi", reference: "UPI-STAY" },
    });
    expect(paid.statusCode).toBe(200);
    expect((paid.json() as StayBody).stay.advancePaise).toBe(50000);
  });

  it("posts room service once when served and refuses a post after checkout", async () => {
    const desk = await login("front_desk", "1006");
    const waiter = await login("waiter", "1004");
    await vacantRoom("201");
    const created = await checkIn(desk, "201", { guestName: "Food Guest" });
    const stay = (created.json() as StayBody).stay;
    const room = await roomByNumber("201");
    const zone = await prisma.zone.findFirstOrThrow({ where: { code: "rooms" } });
    const dal = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Dal Tadka" },
    });

    const orderCreated = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id, roomId: room.id },
    });
    expect(orderCreated.statusCode).toBe(201);
    const orderId = (orderCreated.json() as { order: { id: string } }).order.id;

    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: dal.id, quantity: 1 },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/send`,
      headers: { authorization: `Bearer ${waiter}` },
    });

    const billed = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/bill`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    expect(billed.statusCode).toBe(409);

    const beforeServe = await app.inject({
      method: "GET",
      url: `/stays/${stay.id}`,
      headers: { authorization: `Bearer ${desk}` },
    });
    expect((beforeServe.json() as StayBody).stay.unpostedOrders).toHaveLength(1);

    const blockedCheckout = await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/checkout`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { method: "cash", amountPaise: 1 },
    });
    expect(blockedCheckout.statusCode).toBe(409);

    const served = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/serve`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    expect(served.statusCode).toBe(200);

    const servedAgain = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/serve`,
      headers: { authorization: `Bearer ${waiter}` },
    });
    expect(servedAgain.statusCode).toBe(200);

    const afterServe = await app.inject({
      method: "GET",
      url: `/stays/${stay.id}`,
      headers: { authorization: `Bearer ${desk}` },
    });
    const foodLines = (afterServe.json() as StayBody).stay.lines.filter(
      (line) => line.kind === "room_service" && !line.removed,
    );
    expect(foodLines).toHaveLength(1);
    expect((afterServe.json() as StayBody).stay.unpostedOrders).toHaveLength(0);

    const postedEvent = await prisma.outboxEvent.findFirst({
      where: { eventType: "stay.folio_posted" },
    });
    expect(postedEvent).not.toBeNull();
  });

  it("requires manager approval for discounts and date changes", async () => {
    const desk = await login("front_desk", "1006");
    await vacantRoom("202");
    const created = await checkIn(desk, "202", { guestName: "Date Guest" });
    const stayId = (created.json() as StayBody).stay.id;

    const discount = await app.inject({
      method: "POST",
      url: `/stays/${stayId}/discount`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { type: "flat", value: 10000, reason: "Loyal guest" },
    });
    expect(discount.statusCode).toBe(403);

    const approvedDiscount = await app.inject({
      method: "POST",
      url: `/stays/${stayId}/discount`,
      headers: { authorization: `Bearer ${desk}` },
      payload: {
        type: "flat",
        value: 10000,
        ...(await managerApproval()),
      },
    });
    expect(approvedDiscount.statusCode).toBe(200);

    const dates = await app.inject({
      method: "PATCH",
      url: `/stays/${stayId}/dates`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { expectedCheckOutDate: addDays(businessDate(), 3) },
    });
    expect(dates.statusCode).toBe(403);

    const approvedDates = await app.inject({
      method: "PATCH",
      url: `/stays/${stayId}/dates`,
      headers: { authorization: `Bearer ${desk}` },
      payload: {
        expectedCheckOutDate: addDays(businessDate(), 3),
        ...(await managerApproval()),
      },
    });
    expect(approvedDates.statusCode).toBe(200);
    const nights = (approvedDates.json() as StayBody).stay.lines.filter(
      (line) => line.kind === "room_night" && !line.removed,
    );
    expect(nights).toHaveLength(3);
  });

  it("checks out with one bill, deducts the advance, prints, and locks the folio", async () => {
    const desk = await login("front_desk", "1006");
    await openShift(desk);
    const room = await vacantRoom("201");
    if (room.status !== "vacant") {
      await prisma.stay.updateMany({
        where: { roomId: room.id, status: "in_house" },
        data: { status: "checked_out" },
      });
      await prisma.room.update({
        where: { id: room.id },
        data: { status: "vacant" },
      });
    }

    await vacantRoom("201");
    const created = await checkIn(desk, "201", { guestName: "Checkout Guest" });
    expect(created.statusCode).toBe(201);
    const stay = (created.json() as StayBody).stay;

    await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/advances`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { amountPaise: 50000, method: "cash" },
    });
    await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/extras`,
      headers: { authorization: `Bearer ${desk}` },
      payload: {
        description: "Laundry",
        amountPaise: 20000,
        taxRateBps: 1800,
      },
    });

    const loaded = await app.inject({
      method: "GET",
      url: `/stays/${stay.id}`,
      headers: { authorization: `Bearer ${desk}` },
    });
    const current = (loaded.json() as StayBody).stay;
    const calc = calculateBill(
      current.lines
        .filter((line) => !line.removed)
        .map((line) => ({
          quantity: line.quantity,
          unitPricePaise: line.unitPricePaise,
          taxRateBps: line.taxRateBps,
        })),
      {
        pricesIncludeTax: false,
        roundToWholeRupee: true,
        taxPartAName: "CGST",
        taxPartBName: "SGST",
      },
    );
    const remaining = calc.totalPaise - 50000;

    const checkout = await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/checkout`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { method: "cash", amountPaise: remaining, tenderedPaise: remaining },
    });
    expect(checkout.statusCode).toBe(200);
    const closed = (checkout.json() as StayBody).stay;
    expect(closed.status).toBe("checked_out");
    expect(closed.folioLocked).toBe(true);
    expect(closed.billId).toBeTruthy();

    const bill = await prisma.bill.findUniqueOrThrow({
      where: { id: closed.billId! },
    });
    expect(bill.advanceDeductedPaise).toBe(50000);
    expect(bill.status).toBe("paid");
    expect(bill.totalPaise).toBe(calc.totalPaise);

    const printJob = await prisma.printJob.findFirst({
      where: { jobType: "bill" },
      orderBy: { createdAt: "desc" },
    });
    expect(printJob).not.toBeNull();

    const afterRoom = await roomByNumber("201");
    expect(afterRoom.status).toBe("cleaning");

    const extraAfter = await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/extras`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { description: "Late extra", amountPaise: 1000, taxRateBps: 0 },
    });
    expect(extraAfter.statusCode).toBe(409);

    const refundDenied = await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/refunds`,
      headers: { authorization: `Bearer ${desk}` },
      payload: { amountPaise: 1000, method: "cash", reason: "Correction" },
    });
    expect(refundDenied.statusCode).toBe(403);

    const refund = await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/refunds`,
      headers: { authorization: `Bearer ${desk}` },
      payload: {
        amountPaise: 1000,
        method: "cash",
        ...(await managerApproval()),
      },
    });
    expect(refund.statusCode).toBe(200);

    const credit = await app.inject({
      method: "POST",
      url: `/stays/${stay.id}/credit-notes`,
      headers: { authorization: `Bearer ${desk}` },
      payload: {
        amountPaise: 500,
        ...(await managerApproval()),
      },
    });
    expect(credit.statusCode).toBe(200);

    const waiter = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({ where: { code: "rooms" } });
    const lateOrder = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id, roomId: afterRoom.id },
    });
    expect(lateOrder.statusCode).toBe(409);
  });

  it("exports stays and folio lines without full ID numbers", async () => {
    const desk = await login("front_desk", "1006");
    await vacantRoom("202");
    const created = await checkIn(desk, "202", { guestName: "Export Guest" });
    expect(created.statusCode).toBe(201);

    const today = businessDate();
    const outlet = await prisma.outlet.findFirstOrThrow({
      where: { code: "tfd-1" },
    });
    const data = await collectExport(prisma, outlet.id, today, today, [
      "stays",
      "folios",
    ]);
    const stays = data.stays as Array<Record<string, unknown>>;
    const folios = data.folios as Array<Record<string, unknown>>;
    expect(stays.some((row) => row.guest_name === "Export Guest")).toBe(true);
    expect(stays.every((row) => !("id_number" in row))).toBe(true);
    expect(stays.some((row) => row.id_last_four === "4321")).toBe(true);
    expect(folios.length).toBeGreaterThan(0);
    expect(JSON.stringify(data)).not.toContain("123412341234");
  });
});
