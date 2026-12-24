import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { orderTotals } from "../src/orders/totals";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };
type OrderBody = {
  order: {
    id: string;
    status: string;
    tableId: string | null;
    items: Array<{
      id: string;
      itemName: string;
      quantity: number;
      unitPricePaise: number;
      taxRateBps: number;
      sentToKitchen: boolean;
    }>;
    totals: { subtotalPaise: number; taxPaise: number; totalPaise: number };
  };
};

describe("orders", () => {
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
    expect(response.statusCode).toBe(200);
    return (response.json() as { token: string }).token;
  }

  async function openTableOrder(token: string, tableName: string) {
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const table = await prisma.table.findFirstOrThrow({
      where: { name: tableName },
    });
    const response = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id, tableId: table.id },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as OrderBody;
  }

  it("keeps totals in integer paise", async () => {
    const token = await login("waiter", "1004");
    const created = await openTableOrder(token, "T1");
    const dal = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Dal Tadka" },
    });

    const added = await app.inject({
      method: "POST",
      url: `/orders/${created.order.id}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: dal.id, quantity: 2 },
    });
    expect(added.statusCode).toBe(200);
    const body = added.json() as OrderBody;
    const expected = orderTotals([
      { quantity: 2, unitPricePaise: 18000, taxRateBps: 500 },
    ]);
    expect(body.order.totals).toEqual(expected);
    expect(Number.isInteger(body.order.totals.totalPaise)).toBe(true);
    expect(body.order.items[0]?.unitPricePaise).toBe(18000);
  });

  it("does not change an existing order item after a menu price edit", async () => {
    const waiter = await login("waiter", "1004");
    const manager = await login("manager", "1002");
    const created = await openTableOrder(waiter, "T2");
    const dal = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Dal Tadka" },
    });
    const added = await app.inject({
      method: "POST",
      url: `/orders/${created.order.id}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: dal.id, quantity: 1 },
    });
    const itemId = (added.json() as OrderBody).order.items[0]?.id;

    const patched = await app.inject({
      method: "PATCH",
      url: `/manager/items/${dal.id}`,
      headers: { authorization: `Bearer ${manager}` },
      payload: { pricePaise: 19900 },
    });
    expect(patched.statusCode).toBe(200);

    const stored = await prisma.orderItem.findUniqueOrThrow({
      where: { id: itemId },
    });
    expect(stored.unitPricePaise).toBe(18000);
    expect(stored.itemName).toBe("Dal Tadka");

    await app.inject({
      method: "PATCH",
      url: `/manager/items/${dal.id}`,
      headers: { authorization: `Bearer ${manager}` },
      payload: { pricePaise: 18000 },
    });
  });

  it("rejects invalid state transitions and cancel after send", async () => {
    const token = await login("cashier", "1003");
    const created = await openTableOrder(token, "T3");
    const roti = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Tandoori Roti" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${created.order.id}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: roti.id, quantity: 1 },
    });

    const serveTooSoon = await app.inject({
      method: "POST",
      url: `/orders/${created.order.id}/serve`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(serveTooSoon.statusCode).toBe(409);

    const sent = await app.inject({
      method: "POST",
      url: `/orders/${created.order.id}/send`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(sent.statusCode).toBe(200);
    expect((sent.json() as OrderBody).order.status).toBe("kot_sent");

    const cancel = await app.inject({
      method: "POST",
      url: `/orders/${created.order.id}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(cancel.statusCode).toBe(409);
  });

  it("transfers, merges, and splits without losing items or totals", async () => {
    const token = await login("waiter", "1004");
    await prisma.order.updateMany({
      where: { status: { in: ["open", "kot_sent", "served", "billed"] } },
      data: { status: "cancelled" },
    });
    const dal = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Dal Tadka" },
    });
    const roti = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Tandoori Roti" },
    });

    const transferable = await openTableOrder(token, "T1");
    await app.inject({
      method: "POST",
      url: `/orders/${transferable.order.id}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: dal.id, quantity: 1 },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${transferable.order.id}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: roti.id, quantity: 2 },
    });
    const t2 = await prisma.table.findFirstOrThrow({ where: { name: "T2" } });

    const transferred = await app.inject({
      method: "POST",
      url: `/orders/${transferable.order.id}/transfer`,
      headers: { authorization: `Bearer ${token}` },
      payload: { tableId: t2.id },
    });
    expect(transferred.statusCode).toBe(200);
    expect((transferred.json() as OrderBody).order.tableId).toBe(t2.id);

    const source = await openTableOrder(token, "T3");
    await app.inject({
      method: "POST",
      url: `/orders/${source.order.id}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: roti.id, quantity: 1 },
    });
    const merged = await app.inject({
      method: "POST",
      url: `/orders/${transferable.order.id}/merge`,
      headers: { authorization: `Bearer ${token}` },
      payload: { sourceOrderId: source.order.id },
    });
    expect(merged.statusCode).toBe(200);
    const mergedBody = merged.json() as OrderBody;
    expect(mergedBody.order.items).toHaveLength(3);
    expect(mergedBody.order.totals.totalPaise).toBe(
      orderTotals(mergedBody.order.items).totalPaise,
    );

    const splitItem = mergedBody.order.items.find(
      (item) => item.itemName === "Tandoori Roti",
    );
    const split = await app.inject({
      method: "POST",
      url: `/orders/${transferable.order.id}/split`,
      headers: { authorization: `Bearer ${token}` },
      payload: { itemIds: [splitItem?.id] },
    });
    expect(split.statusCode).toBe(200);
    const splitBody = split.json() as OrderBody & {
      newOrder: OrderBody["order"];
    };
    expect(splitBody.order.items).toHaveLength(2);
    expect(splitBody.newOrder.items).toHaveLength(1);
    expect(
      splitBody.order.totals.totalPaise + splitBody.newOrder.totals.totalPaise,
    ).toBe(mergedBody.order.totals.totalPaise);
  });

  it("rejects a sold-out item", async () => {
    const waiter = await login("waiter", "1004");
    const manager = await login("manager", "1002");
    const chicken = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Butter Chicken" },
    });
    await app.inject({
      method: "PATCH",
      url: `/manager/items/${chicken.id}`,
      headers: { authorization: `Bearer ${manager}` },
      payload: { isSoldOut: true },
    });

    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "ground_dining" },
    });
    const table = await prisma.table.findFirstOrThrow({
      where: { name: "T4" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id, tableId: table.id },
    });
    const orderId = (created.json() as OrderBody).order.id;
    const added = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: chicken.id, quantity: 1 },
    });
    expect(added.statusCode).toBe(409);

    await app.inject({
      method: "PATCH",
      url: `/manager/items/${chicken.id}`,
      headers: { authorization: `Bearer ${manager}` },
      payload: { isSoldOut: false },
    });
  });

  it("writes an outbox event with each change", async () => {
    const token = await login("waiter", "1004");
    const before = await prisma.outboxEvent.count();
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id },
    });
    expect(created.statusCode).toBe(201);
    const orderId = (created.json() as OrderBody).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: chai.id, quantity: 1 },
    });
    const after = await prisma.outboxEvent.count();
    expect(after).toBeGreaterThanOrEqual(before + 2);
    const events = await prisma.outboxEvent.findMany({
      where: { eventType: { in: ["order.created", "order.item_added"] } },
    });
    expect(events.length).toBeGreaterThanOrEqual(2);
  });

  it("requires a reason to reduce a sent item and writes audit_log", async () => {
    const token = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "banquet" },
    });
    const table = await prisma.table.findFirstOrThrow({
      where: { name: "Hall" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id, tableId: table.id },
    });
    const orderId = (created.json() as OrderBody).order.id;
    const plate = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Veg Banquet Plate" },
    });
    const added = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: plate.id, quantity: 2 },
    });
    const itemId = (added.json() as OrderBody).order.items[0]?.id;
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/send`,
      headers: { authorization: `Bearer ${token}` },
    });

    const missingReason = await app.inject({
      method: "PATCH",
      url: `/orders/${orderId}/items/${itemId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { quantity: 1 },
    });
    expect(missingReason.statusCode).toBe(400);

    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const manager = (
      staffResponse.json() as { staff: Array<{ id: string; role: string }> }
    ).staff.find((row) => row.role === "manager");
    const reduced = await app.inject({
      method: "PATCH",
      url: `/orders/${orderId}/items/${itemId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        quantity: 1,
        reason: "Guest changed mind",
        approverUserId: manager?.id,
        managerPin: "1002",
      },
    });
    expect(reduced.statusCode).toBe(200);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "order_item_void", entityId: itemId },
    });
    expect(audit).not.toBeNull();
    expect(audit?.actorUserId).toBeTruthy();
    expect(audit?.detail).toMatchObject({
      reason: "Guest changed mind",
      oldValues: { quantity: 2 },
      newValues: { quantity: 1 },
    });
  });

  it("requires manager approval to delete a sent item", async () => {
    const token = await login("waiter", "1004");
    const zone = await prisma.zone.findFirstOrThrow({
      where: { code: "outdoor_stall" },
    });
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${token}` },
      payload: { zoneId: zone.id },
    });
    expect(created.statusCode).toBe(201);
    const orderId = (created.json() as OrderBody).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    const added = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${token}` },
      payload: { menuItemId: chai.id, quantity: 2 },
    });
    const itemId = (added.json() as OrderBody).order.items[0]?.id;
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/send`,
      headers: { authorization: `Bearer ${token}` },
    });

    const denied = await app.inject({
      method: "DELETE",
      url: `/orders/${orderId}/items/${itemId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: "Guest cancelled the plate" },
    });
    expect(denied.statusCode).toBe(403);

    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const manager = (
      staffResponse.json() as { staff: Array<{ id: string; role: string }> }
    ).staff.find((row) => row.role === "manager");
    const removed = await app.inject({
      method: "DELETE",
      url: `/orders/${orderId}/items/${itemId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        reason: "Guest cancelled the plate",
        approverUserId: manager?.id,
        managerPin: "1002",
      },
    });
    expect(removed.statusCode).toBe(200);
    expect((removed.json() as OrderBody).order.items).toHaveLength(0);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "order_item_void", entityId: itemId },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    expect(audit?.detail).toMatchObject({
      reason: "Guest cancelled the plate",
      oldValues: { quantity: 2 },
      newValues: { quantity: 0 },
    });
  });

  it("does not keep a void approval when the order is already paid", async () => {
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
    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id },
    });
    const orderId = (created.json() as OrderBody).order.id;
    const chai = await prisma.menuItem.findFirstOrThrow({
      where: { name: "Masala Chai" },
    });
    await app.inject({
      method: "POST",
      url: `/orders/${orderId}/items`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: { menuItemId: chai.id, quantity: 1 },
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

    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const manager = (
      staffResponse.json() as { staff: Array<{ id: string; role: string }> }
    ).staff.find((row) => row.role === "manager");
    const denied = await app.inject({
      method: "POST",
      url: `/orders/${orderId}/void`,
      headers: { authorization: `Bearer ${waiter}` },
      payload: {
        reason: "Too late",
        approverUserId: manager?.id,
        managerPin: "1002",
      },
    });
    expect(denied.statusCode).toBe(409);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "order_void", entityId: orderId },
    });
    expect(audit).toBeNull();
  });

  it("opens room service against an occupied room and refuses a vacant room", async () => {
    const waiter = await login("waiter", "1004");
    const desk = await login("front_desk", "1006");
    const zone = await prisma.zone.findFirstOrThrow({ where: { code: "rooms" } });
    const room = await prisma.room.findFirstOrThrow({ where: { number: "201" } });
    await prisma.stay.updateMany({
      where: { roomId: room.id, status: "in_house" },
      data: { status: "checked_out", folioLocked: true },
    });
    await prisma.room.update({
      where: { id: room.id },
      data: { status: "vacant" },
    });

    const vacant = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id, roomId: room.id },
    });
    expect(vacant.statusCode).toBe(409);

    const checkIn = await app.inject({
      method: "POST",
      url: "/stays",
      headers: { authorization: `Bearer ${desk}` },
      payload: {
        roomId: room.id,
        guestName: "Room Service Guest",
        guestPhone: "8888888888",
        idType: "passport",
        idLastFour: "2222",
        guestCount: 1,
        expectedCheckOutDate: "2026-12-26",
        tariffPaise: room.tariffPaise,
      },
    });
    expect(checkIn.statusCode).toBe(201);

    const created = await app.inject({
      method: "POST",
      url: "/orders",
      headers: { authorization: `Bearer ${waiter}` },
      payload: { zoneId: zone.id, roomId: room.id },
    });
    expect(created.statusCode).toBe(201);
    expect(
      (created.json() as { order: { roomId: string | null } }).order.roomId,
    ).toBe(room.id);
  });
});
