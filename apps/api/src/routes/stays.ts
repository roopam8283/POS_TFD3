import type { FastifyInstance, FastifyReply } from "fastify";
import type { Prisma } from "@pos/db";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { isPaise, isTaxRateBps } from "../money.js";
import { requireStayPayment, requireStayStaff } from "../plugins/auth.js";
import { writeOutbox } from "../orders/outbox.js";
import { requireOpenShift } from "../shifts/cash.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { assertDayOpen } from "../day-end/closed.js";
import { financialYearLabel } from "../billing/financial-year.js";
import { nextBillNumber } from "../billing/bill-number.js";
import { enqueueBillJob } from "../print/enqueue.js";
import { OrderRuleError } from "../orders/state.js";
import {
  folioTotals,
  netAdvancePaise,
  replaceRoomNightLines,
} from "../stays/folio.js";

type Tx = Prisma.TransactionClient;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LAST_FOUR = /^\d{4}$/;
const FULL_ID_KEYS = [
  "idNumber",
  "fullId",
  "aadhaar",
  "aadhaarNumber",
  "passportNumber",
  "documentNumber",
];

const idParamsSchema = z.object({ id: z.string().uuid() });
const lineParamsSchema = z.object({
  id: z.string().uuid(),
  lineId: z.string().uuid(),
});

const checkInSchema = z.object({
  roomId: z.string().uuid(),
  guestName: z.string().trim().min(1),
  guestPhone: z.string().trim().regex(/^\d{10}$/),
  idType: z.string().trim().min(1),
  idLastFour: z.string().regex(LAST_FOUR),
  guestCount: z.number().int().positive(),
  expectedCheckOutDate: z.string().regex(DATE),
  tariffPaise: z.number(),
  guestGstin: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine((value) => value === "" || /^[0-9A-Z]{15}$/.test(value))
    .optional(),
});

const advanceSchema = z.object({
  amountPaise: z.number().int().positive(),
  method: z.enum(["cash", "upi", "card"]),
  reference: z.string().trim().max(80).optional(),
});

const extraSchema = z.object({
  description: z.string().trim().min(1),
  amountPaise: z.number().int().positive(),
  taxRateBps: z.number(),
});

const discountSchema = z.object({
  type: z.enum(["flat", "percent"]),
  value: z.number().int().nonnegative(),
  reason: z.string().trim().min(1),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
});

const datesSchema = z.object({
  expectedCheckOutDate: z.string().regex(DATE),
  reason: z.string().trim().min(1).optional(),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
});

const removeSchema = z.object({
  reason: z.string().trim().min(1),
  ...approvalFields,
});

const checkoutSchema = z.object({
  method: z.enum(["cash", "upi", "card"]).optional(),
  amountPaise: z.number().int().nonnegative().optional(),
  tenderedPaise: z.number().int().positive().optional(),
  reference: z.string().trim().max(80).optional(),
});

const refundSchema = z.object({
  amountPaise: z.number().int().positive(),
  method: z.enum(["cash", "upi", "card"]).default("cash"),
  reason: z.string().trim().min(1).optional(),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
});

const creditSchema = z.object({
  amountPaise: z.number().int().positive(),
  reason: z.string().trim().min(1).optional(),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
});

function actorOrThrow(user: AuthUser | null): AuthUser {
  if (!user) {
    throw new Error("Missing authenticated user");
  }
  return user;
}

async function requireDesk(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireStayStaff(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

async function requireMoney(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireStayPayment(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

function hasFullIdField(body: unknown): boolean {
  if (!body || typeof body !== "object") {
    return false;
  }
  return FULL_ID_KEYS.some((key) => key in (body as Record<string, unknown>));
}

function sendKnownError(reply: FastifyReply, error: unknown): boolean {
  if (error instanceof ApprovalError || error instanceof OrderRuleError) {
    void reply.code(error.statusCode).send({ error: error.message });
    return true;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    error instanceof Error
  ) {
    void reply.code(error.statusCode).send({ error: error.message });
    return true;
  }
  return false;
}

async function loadStay(db: Tx | AppDeps["prisma"], outletId: string, id: string) {
  return db.stay.findFirst({
    where: { id, outletId },
    include: {
      room: { select: { id: true, number: true, status: true } },
      lines: { orderBy: { createdAt: "asc" } },
      payments: { orderBy: { paidAt: "asc" } },
      refunds: { orderBy: { createdAt: "asc" } },
      creditNotes: { orderBy: { createdAt: "asc" } },
      roomServiceOrders: {
        where: {
          postedToFolioAt: null,
          status: { in: ["open", "kot_sent", "served"] },
        },
        select: { id: true, orderNumber: true, status: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

async function serializeStay(
  db: Tx | AppDeps["prisma"],
  stay: NonNullable<Awaited<ReturnType<typeof loadStay>>>,
) {
  const totals = await folioTotals(db, stay);
  const advancePaise = netAdvancePaise(stay.payments);
  return {
    id: stay.id,
    roomId: stay.roomId,
    roomNumber: stay.room.number,
    guestName: stay.guestName,
    guestPhone: stay.guestPhone,
    guestGstin: stay.guestGstin,
    idType: stay.idType,
    idLastFour: stay.idLastFour,
    guestCount: stay.guestCount,
    checkedInAt: stay.checkedInAt.toISOString(),
    expectedCheckOutDate: stay.expectedCheckOutDate,
    checkedOutAt: stay.checkedOutAt?.toISOString() ?? null,
    tariffPaise: stay.tariffPaise,
    taxRateBps: stay.taxRateBps,
    status: stay.status,
    folioLocked: stay.folioLocked,
    discountType: stay.discountType,
    discountValue: stay.discountValue,
    billId: stay.billId,
    checkoutOrderId: stay.checkoutOrderId,
    advancePaise,
    totalPaise: totals.totalPaise,
    remainingPaise: Math.max(0, totals.totalPaise - advancePaise),
    taxPaise: totals.taxPaise,
    discountPaise: totals.discountPaise,
    lines: stay.lines.map((line) => ({
      id: line.id,
      kind: line.kind,
      description: line.description,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      taxRateBps: line.taxRateBps,
      nightDate: line.nightDate,
      orderId: line.orderId,
      removed: line.removed,
    })),
    unpostedOrders: stay.roomServiceOrders,
    payments: stay.payments.map((payment) => ({
      id: payment.id,
      amountPaise: payment.amountPaise,
      method: payment.method,
      reference: payment.reference,
    })),
    refunds: stay.refunds,
    creditNotes: stay.creditNotes,
  };
}

async function nextOrderNumber(tx: Tx, outletId: string): Promise<string> {
  const rows = await tx.order.findMany({
    where: { outletId },
    select: { orderNumber: true },
  });
  let max = 0;
  for (const row of rows) {
    const value = Number(row.orderNumber);
    if (Number.isInteger(value) && value > max) {
      max = value;
    }
  }
  return String(max + 1);
}

async function requireApproval(
  deps: AppDeps,
  user: AuthUser,
  body: {
    approverUserId?: string;
    managerPin?: string;
    reason?: string;
  },
  action: string,
) {
  if (!body.approverUserId || !body.managerPin || !body.reason) {
    throw new ApprovalError(403, "Manager approval required");
  }
  return verifyApproval(deps.prisma, deps.config, user, {
    approverUserId: body.approverUserId,
    managerPin: body.managerPin,
    action,
  });
}

function assertFolioOpen(stay: { folioLocked: boolean; status: string }): void {
  if (stay.folioLocked || stay.status !== "in_house") {
    throw new OrderRuleError(409, "Folio is locked");
  }
}

export async function registerStayRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/stays",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const stays = await deps.prisma.stay.findMany({
        where: { outletId: user.outletId },
        include: {
          room: { select: { id: true, number: true, status: true } },
          lines: { orderBy: { createdAt: "asc" } },
          payments: true,
          refunds: true,
          creditNotes: true,
          roomServiceOrders: {
            where: {
              postedToFolioAt: null,
              status: { in: ["open", "kot_sent", "served"] },
            },
            select: { id: true, orderNumber: true, status: true },
          },
        },
        orderBy: { checkedInAt: "desc" },
      });
      return {
        stays: await Promise.all(stays.map((stay) => serializeStay(deps.prisma, stay))),
      };
    },
  );

  app.get(
    "/stays/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid stay id" });
      }
      const stay = await loadStay(deps.prisma, user.outletId, params.data.id);
      if (!stay) {
        return reply.code(404).send({ error: "Stay not found" });
      }
      return { stay: await serializeStay(deps.prisma, stay) };
    },
  );

  app.post(
    "/stays",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      if (hasFullIdField(request.body)) {
        return reply.code(400).send({ error: "Store only the last four ID digits" });
      }
      const body = checkInSchema.safeParse(request.body);
      if (!body.success || !isPaise(body.data.tariffPaise)) {
        return reply.code(400).send({ error: "Invalid check-in" });
      }

      try {
        const stay = await deps.prisma.$transaction(async (tx) => {
          const room = await tx.room.findFirst({
            where: {
              id: body.data.roomId,
              outletId: user.outletId,
              isActive: true,
            },
          });
          if (!room) {
            throw new OrderRuleError(404, "Room not found");
          }
          if (room.status !== "vacant") {
            throw new OrderRuleError(409, "Room is not vacant");
          }
          const active = await tx.stay.findFirst({
            where: { roomId: room.id, status: "in_house" },
          });
          if (active) {
            throw new OrderRuleError(409, "Room already has an active stay");
          }

          const created = await tx.stay.create({
            data: {
              outletId: user.outletId,
              roomId: room.id,
              createdByUserId: user.id,
              guestName: body.data.guestName,
              guestPhone: body.data.guestPhone,
              guestGstin: body.data.guestGstin || null,
              idType: body.data.idType,
              idLastFour: body.data.idLastFour,
              guestCount: body.data.guestCount,
              checkedInAt: new Date(),
              expectedCheckOutDate: body.data.expectedCheckOutDate,
              tariffPaise: body.data.tariffPaise,
              taxRateBps: room.taxRateBps,
            },
          });
          await replaceRoomNightLines(tx, created);
          await tx.room.update({
            where: { id: room.id },
            data: { status: "occupied" },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "stay_checked_in",
              entityType: "stay",
              entityId: created.id,
              detail: {
                roomId: room.id,
                guestName: created.guestName,
                idType: created.idType,
                idLastFour: created.idLastFour,
              },
            },
          });
          await writeOutbox(tx, user.outletId, "stay.checked_in", {
            stayId: created.id,
            roomId: room.id,
          });
          return loadStay(tx, user.outletId, created.id);
        });
        return reply.code(201).send({ stay: await serializeStay(deps.prisma, stay!) });
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/advances",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireMoney(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = advanceSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid advance" });
      }
      try {
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          assertFolioOpen(existing);
          await assertDayOpen(tx, user.outletId);
          let shift;
          try {
            shift = await requireOpenShift(tx, user.outletId, user.id);
          } catch {
            throw new OrderRuleError(409, "Open a shift before taking payment");
          }
          await tx.stayPayment.create({
            data: {
              outletId: user.outletId,
              stayId: existing.id,
              shiftId: shift.id,
              createdByUserId: user.id,
              amountPaise: body.data.amountPaise,
              method: body.data.method,
              reference: body.data.reference,
              paidAt: new Date(),
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "stay_advance",
              entityType: "stay",
              entityId: existing.id,
              detail: {
                amountPaise: body.data.amountPaise,
                method: body.data.method,
              },
            },
          });
          await writeOutbox(tx, user.outletId, "stay.advance", {
            stayId: existing.id,
            amountPaise: body.data.amountPaise,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/extras",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = extraSchema.safeParse(request.body);
      if (!params.success || !body.success || !isTaxRateBps(body.data.taxRateBps)) {
        return reply.code(400).send({ error: "Invalid extra charge" });
      }
      try {
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          assertFolioOpen(existing);
          await tx.folioLine.create({
            data: {
              outletId: user.outletId,
              stayId: existing.id,
              kind: "extra",
              description: body.data.description,
              quantity: 1,
              unitPricePaise: body.data.amountPaise,
              taxRateBps: body.data.taxRateBps,
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "stay_extra_added",
              entityType: "stay",
              entityId: existing.id,
              detail: body.data,
            },
          });
          await writeOutbox(tx, user.outletId, "stay.extra", {
            stayId: existing.id,
            amountPaise: body.data.amountPaise,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/discount",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = discountSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid discount" });
      }
      try {
        const approved = await requireApproval(
          deps,
          user,
          body.data,
          "stay_discount",
        );
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          assertFolioOpen(existing);
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId!,
            managerPin: body.data.managerPin!,
            action: "stay_discount",
            reason: body.data.reason,
            entityType: "stay",
            entityId: existing.id,
            oldValues: {
              discountType: existing.discountType,
              discountValue: existing.discountValue,
            },
            newValues: { discountType: body.data.type, discountValue: body.data.value },
          });
          await tx.stay.update({
            where: { id: existing.id },
            data: {
              discountType: body.data.type,
              discountValue: body.data.value,
              discountReason: body.data.reason,
            },
          });
          await writeOutbox(tx, user.outletId, "stay.discount", {
            stayId: existing.id,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.patch(
    "/stays/:id/dates",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = datesSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid date change" });
      }
      try {
        const approved = await requireApproval(
          deps,
          user,
          { ...body.data, reason: body.data.reason ?? "Date change" },
          "stay_dates",
        );
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          assertFolioOpen(existing);
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId!,
            managerPin: body.data.managerPin!,
            action: "stay_dates",
            reason: body.data.reason ?? "Date change",
            entityType: "stay",
            entityId: existing.id,
            oldValues: { expectedCheckOutDate: existing.expectedCheckOutDate },
            newValues: { expectedCheckOutDate: body.data.expectedCheckOutDate },
          });
          const updated = await tx.stay.update({
            where: { id: existing.id },
            data: { expectedCheckOutDate: body.data.expectedCheckOutDate },
          });
          await replaceRoomNightLines(tx, updated);
          await writeOutbox(tx, user.outletId, "stay.dates_changed", {
            stayId: existing.id,
            expectedCheckOutDate: body.data.expectedCheckOutDate,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/folio-lines/:lineId/remove",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = lineParamsSchema.safeParse(request.params);
      const body = removeSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid folio line removal" });
      }
      try {
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "stay_folio_remove",
        });
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          assertFolioOpen(existing);
          const line = existing.lines.find((row) => row.id === params.data.lineId);
          if (!line || line.removed) {
            throw new OrderRuleError(404, "Folio line not found");
          }
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "stay_folio_remove",
            reason: body.data.reason,
            entityType: "folio_line",
            entityId: line.id,
            oldValues: { removed: false },
            newValues: { removed: true },
          });
          await tx.folioLine.update({
            where: { id: line.id },
            data: { removed: true },
          });
          await writeOutbox(tx, user.outletId, "stay.folio_line_removed", {
            stayId: existing.id,
            lineId: line.id,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/checkout",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireMoney(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = checkoutSchema.safeParse(request.body ?? {});
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid checkout" });
      }
      try {
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          if (existing.status === "checked_out" && existing.billId) {
            return existing;
          }
          assertFolioOpen(existing);
          if (existing.roomServiceOrders.length > 0) {
            throw new OrderRuleError(
              409,
              "Serve or cancel unposted room-service orders before checkout",
            );
          }
          await assertDayOpen(tx, user.outletId);
          let shift;
          try {
            shift = await requireOpenShift(tx, user.outletId, user.id);
          } catch {
            throw new OrderRuleError(409, "Open a shift before taking payment");
          }

          const roomsZone = await tx.zone.findFirst({
            where: { outletId: user.outletId, code: "rooms" },
          });
          if (!roomsZone) {
            throw new OrderRuleError(404, "Rooms zone not found");
          }
          const nightItem = await tx.menuItem.findFirst({
            where: { outletId: user.outletId, name: "Room night" },
          });
          const extraItem = await tx.menuItem.findFirst({
            where: { outletId: user.outletId, name: "Room extra" },
          });
          if (!nightItem || !extraItem) {
            throw new OrderRuleError(500, "Room billing items are not seeded");
          }

          const order = await tx.order.create({
            data: {
              outletId: user.outletId,
              zoneId: roomsZone.id,
              roomId: existing.roomId,
              openedByUserId: user.id,
              orderNumber: await nextOrderNumber(tx, user.outletId),
              status: "served",
              discountType: existing.discountType,
              discountValue: existing.discountValue,
              discountReason: existing.discountReason,
            },
          });

          const lines = existing.lines.filter(
            (line) => !line.removed && line.kind !== "discount",
          );
          for (const line of lines) {
            const menuItemId =
              line.menuItemId ??
              (line.kind === "room_night" ? nightItem.id : extraItem.id);
            await tx.orderItem.create({
              data: {
                outletId: user.outletId,
                orderId: order.id,
                menuItemId,
                itemName: line.description,
                quantity: line.quantity,
                unitPricePaise: line.unitPricePaise,
                taxRateBps: line.taxRateBps,
                sentToKitchen: line.kind === "room_service",
              },
            });
          }

          const calc = await folioTotals(tx, existing);
          const advanceDeductedPaise = netAdvancePaise(existing.payments);
          if (advanceDeductedPaise > calc.totalPaise) {
            throw new OrderRuleError(409, "Advance exceeds bill total");
          }
          const remaining = calc.totalPaise - advanceDeductedPaise;
          if (remaining > 0) {
            if (
              body.data.amountPaise !== remaining ||
              !body.data.method
            ) {
              throw new OrderRuleError(
                409,
                "Checkout payment must equal the remaining balance",
              );
            }
          }

          const financialYear = financialYearLabel();
          const billNumber = await nextBillNumber(
            tx,
            user.outletId,
            financialYear,
            "rooms",
          );
          const bill = await tx.bill.create({
            data: {
              outletId: user.outletId,
              orderId: order.id,
              billNumber,
              financialYear,
              subtotalPaise: calc.subtotalPaise,
              discountPaise: calc.discountPaise,
              taxPaise: calc.taxPaise,
              roundingPaise: calc.roundingPaise,
              totalPaise: calc.totalPaise,
              taxBreakup: calc.taxBreakup,
              advanceDeductedPaise,
              zoneCode: "rooms",
              status: "paid",
            },
          });

          if (remaining > 0 && body.data.method) {
            let tenderedPaise: number | null = null;
            let changePaise: number | null = null;
            if (body.data.method === "cash") {
              tenderedPaise = body.data.tenderedPaise ?? remaining;
              if (tenderedPaise < remaining) {
                throw new OrderRuleError(400, "Tendered cash is less than the payment");
              }
              changePaise = tenderedPaise - remaining;
            }
            await tx.payment.create({
              data: {
                outletId: user.outletId,
                orderId: order.id,
                billId: bill.id,
                shiftId: shift.id,
                method: body.data.method,
                amountPaise: remaining,
                reference: body.data.reference,
                confirmedManually: body.data.method !== "cash",
                tenderedPaise,
                changePaise,
              },
            });
          }

          await tx.order.update({
            where: { id: order.id },
            data: { status: "paid" },
          });
          await tx.order.updateMany({
            where: {
              stayId: existing.id,
              postedToFolioAt: { not: null },
            },
            data: { status: "paid" },
          });
          await tx.stay.update({
            where: { id: existing.id },
            data: {
              status: "checked_out",
              folioLocked: true,
              checkedOutAt: new Date(),
              checkoutOrderId: order.id,
              billId: bill.id,
            },
          });
          await tx.room.update({
            where: { id: existing.roomId },
            data: { status: "cleaning" },
          });
          await enqueueBillJob(tx, {
            outletId: user.outletId,
            billId: bill.id,
            openDrawer: body.data.method === "cash",
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "stay_checked_out",
              entityType: "stay",
              entityId: existing.id,
              detail: {
                billId: bill.id,
                totalPaise: calc.totalPaise,
                advanceDeductedPaise,
              },
            },
          });
          await writeOutbox(tx, user.outletId, "stay.checked_out", {
            stayId: existing.id,
            billId: bill.id,
          });
          await writeOutbox(tx, user.outletId, "bill_paid", {
            billId: bill.id,
            orderId: order.id,
            totalPaise: calc.totalPaise,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/refunds",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireMoney(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = refundSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid refund" });
      }
      try {
        const approved = await requireApproval(
          deps,
          user,
          { ...body.data, reason: body.data.reason ?? "Stay refund" },
          "stay_refund",
        );
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          if (!existing.folioLocked) {
            throw new OrderRuleError(409, "Refunds after checkout only");
          }
          let shift;
          try {
            shift = await requireOpenShift(tx, user.outletId, user.id);
          } catch {
            throw new OrderRuleError(409, "Open a shift before taking payment");
          }
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId!,
            managerPin: body.data.managerPin!,
            action: "stay_refund",
            reason: body.data.reason ?? "Stay refund",
            entityType: "stay",
            entityId: existing.id,
            oldValues: { billId: existing.billId },
            newValues: { amountPaise: body.data.amountPaise },
          });
          await tx.stayRefund.create({
            data: {
              outletId: user.outletId,
              stayId: existing.id,
              shiftId: shift.id,
              createdByUserId: user.id,
              approvedByUserId: approved.id,
              amountPaise: body.data.amountPaise,
              method: body.data.method,
              reason: body.data.reason ?? "Stay refund",
            },
          });
          await writeOutbox(tx, user.outletId, "stay.refund", {
            stayId: existing.id,
            amountPaise: body.data.amountPaise,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/credit-notes",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireDesk(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = creditSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid credit note" });
      }
      try {
        const approved = await requireApproval(
          deps,
          user,
          { ...body.data, reason: body.data.reason ?? "Stay credit note" },
          "stay_credit_note",
        );
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          if (!existing.folioLocked) {
            throw new OrderRuleError(409, "Credit notes after checkout only");
          }
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId!,
            managerPin: body.data.managerPin!,
            action: "stay_credit_note",
            reason: body.data.reason ?? "Stay credit note",
            entityType: "stay",
            entityId: existing.id,
            oldValues: { billId: existing.billId },
            newValues: { amountPaise: body.data.amountPaise },
          });
          await tx.stayCreditNote.create({
            data: {
              outletId: user.outletId,
              stayId: existing.id,
              createdByUserId: user.id,
              approvedByUserId: approved.id,
              amountPaise: body.data.amountPaise,
              reason: body.data.reason ?? "Stay credit note",
            },
          });
          await writeOutbox(tx, user.outletId, "stay.credit_note", {
            stayId: existing.id,
            amountPaise: body.data.amountPaise,
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.patch(
    "/stays/:id/gstin",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireStayStaff(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = z
        .object({
          guestGstin: z
            .string()
            .trim()
            .transform((value) => value.toUpperCase())
            .refine((value) => value === "" || /^[0-9A-Z]{15}$/.test(value)),
        })
        .safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid GSTIN" });
      }
      try {
        const stay = await deps.prisma.$transaction(async (tx) => {
          const existing = await loadStay(tx, user.outletId, params.data.id);
          if (!existing) {
            throw new OrderRuleError(404, "Stay not found");
          }
          if (existing.folioLocked) {
            throw new OrderRuleError(409, "Folio is locked");
          }
          await tx.stay.update({
            where: { id: existing.id },
            data: { guestGstin: body.data.guestGstin || null },
          });
          return loadStay(tx, user.outletId, existing.id);
        });
        return { stay: await serializeStay(deps.prisma, stay!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/stays/:id/print",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireStayStaff(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid stay id" });
      }
      try {
        const job = await deps.prisma.$transaction(async (tx) => {
          const stay = await loadStay(tx, user.outletId, params.data.id);
          if (!stay?.billId) {
            throw new OrderRuleError(409, "Checkout bill is not ready");
          }
          return enqueueBillJob(tx, {
            outletId: user.outletId,
            billId: stay.billId,
            openDrawer: false,
          });
        });
        return { printJob: { id: job.id, status: job.status } };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );
}
