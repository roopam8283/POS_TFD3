import type { FastifyInstance, FastifyReply } from "fastify";
import type { Booking, BookingStatus, Prisma } from "@pos/db";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { isPaise, isTaxRateBps } from "../money.js";
import {
  requireBookingStaff,
  requireCashier,
  requireManager,
} from "../plugins/auth.js";
import { bookingsOverlap, netAdvancePaise } from "../bookings/overlap.js";
import { writeOutbox } from "../orders/outbox.js";
import { requireOpenShift } from "../shifts/cash.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import {
  enqueueBookingReceiptJob,
  enqueueEventSheetJob,
  renderBookingReceipt,
  renderEventSheet,
} from "../print/enqueue.js";

type Tx = Prisma.TransactionClient;

const BLOCKING: BookingStatus[] = ["enquiry", "confirmed"];

const idParamsSchema = z.object({ id: z.string().uuid() });

const bookingCreateSchema = z.object({
  tableId: z.string().uuid(),
  customerName: z.string().trim().min(1),
  customerPhone: z.string().trim().regex(/^\d{10}$/),
  eventType: z.string().trim().min(1),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  guestCount: z.number().int().positive(),
  packagePerPlatePaise: z.number(),
  packageTaxRateBps: z.number().optional(),
  notes: z.string().optional(),
  specialRequests: z.string().optional(),
});

const bookingPatchSchema = z.object({
  tableId: z.string().uuid().optional(),
  customerName: z.string().trim().min(1).optional(),
  customerPhone: z.string().trim().regex(/^\d{10}$/).optional(),
  eventType: z.string().trim().min(1).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  guestCount: z.number().int().positive().optional(),
  packagePerPlatePaise: z.number().optional(),
  packageTaxRateBps: z.number().optional(),
  notes: z.string().optional(),
  specialRequests: z.string().optional(),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
  reason: z.string().trim().min(1).optional(),
});

const rangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const noteSchema = z.object({ body: z.string().trim().min(1) });

const paymentSchema = z.object({
  amountPaise: z.number().int().positive(),
  method: z.enum(["cash", "upi", "card"]),
  reference: z.string().trim().max(80).optional(),
  notes: z.string().optional(),
  paidAt: z.string().datetime().optional(),
});

const refundSchema = z.object({
  bookingPaymentId: z.string().uuid(),
  amountPaise: z.number().int().positive(),
  reason: z.string().trim().min(1),
  ...approvalFields,
});

const cancelSchema = z.object({
  reason: z.string().trim().min(1),
});

const guestsSchema = z.object({
  guestCount: z.number().int().positive(),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
  reason: z.string().trim().min(1).optional(),
});

const settingsSchema = z.object({
  banquetBufferMinutes: z.number().int().nonnegative(),
});

function actorOrThrow(user: AuthUser | null): AuthUser {
  if (!user) {
    throw new Error("Missing authenticated user");
  }
  return user;
}

async function requireBookings(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireBookingStaff(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

function kolkataDayStart(date: string): Date {
  return new Date(`${date}T00:00:00+05:30`);
}

function kolkataDayEnd(date: string): Date {
  return new Date(kolkataDayStart(date).getTime() + 24 * 60 * 60 * 1000);
}

function stamp(value: Date): string {
  return value.toISOString().replace("T", " ").slice(0, 16);
}

async function loadBooking(db: Tx | AppDeps["prisma"], outletId: string, id: string) {
  return db.booking.findFirst({
    where: { id, outletId },
    include: {
      table: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      noteRows: {
        include: { author: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
      payments: { orderBy: { paidAt: "asc" } },
      refunds: { orderBy: { createdAt: "asc" } },
    },
  });
}

function serializeBooking(
  booking: NonNullable<Awaited<ReturnType<typeof loadBooking>>>,
) {
  const advancePaise = netAdvancePaise(booking.payments, booking.refunds);
  const estimatePaise = booking.guestCount * booking.packagePerPlatePaise;
  return {
    id: booking.id,
    tableId: booking.tableId,
    hallName: booking.table.name,
    customerName: booking.customerName,
    customerPhone: booking.customerPhone,
    eventType: booking.eventType,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    guestCount: booking.guestCount,
    packagePerPlatePaise: booking.packagePerPlatePaise,
    packageTaxRateBps: booking.packageTaxRateBps,
    notes: booking.notes,
    specialRequests: booking.specialRequests,
    status: booking.status,
    orderId: booking.orderId,
    billId: booking.billId,
    createdBy: booking.createdBy,
    advancePaise,
    balancePaise: Math.max(0, estimatePaise - advancePaise),
    noteHistory: booking.noteRows.map((note) => ({
      id: note.id,
      body: note.body,
      createdAt: note.createdAt.toISOString(),
      author: note.author,
    })),
    payments: booking.payments.map((payment) => ({
      id: payment.id,
      amountPaise: payment.amountPaise,
      method: payment.method,
      reference: payment.reference,
      notes: payment.notes,
      paidAt: payment.paidAt.toISOString(),
    })),
    refunds: booking.refunds.map((refund) => ({
      id: refund.id,
      amountPaise: refund.amountPaise,
      reason: refund.reason,
      createdAt: refund.createdAt.toISOString(),
    })),
  };
}

async function assertHallFree(
  db: Tx | AppDeps["prisma"],
  outletId: string,
  tableId: string,
  startsAt: Date,
  endsAt: Date,
  exceptId?: string,
): Promise<void> {
  const outlet = await db.outlet.findUniqueOrThrow({ where: { id: outletId } });
  const others = await db.booking.findMany({
    where: {
      outletId,
      tableId,
      status: { in: BLOCKING },
      id: exceptId ? { not: exceptId } : undefined,
    },
  });
  const clash = others.find((row) =>
    bookingsOverlap(
      startsAt,
      endsAt,
      row.startsAt,
      row.endsAt,
      outlet.banquetBufferMinutes,
    ),
  );
  if (clash) {
    throw Object.assign(new Error("Hall is already booked for that time"), {
      statusCode: 409,
    });
  }
}

async function requireHall(
  db: Tx | AppDeps["prisma"],
  outletId: string,
  tableId: string,
) {
  const table = await db.table.findFirst({
    where: { id: tableId, outletId, isActive: true },
    include: { zone: true },
  });
  if (!table || table.zone.code !== "banquet") {
    throw Object.assign(new Error("Hall not found"), { statusCode: 404 });
  }
  return table;
}

function sendKnownError(reply: FastifyReply, error: unknown): boolean {
  if (error instanceof ApprovalError) {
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

async function packageMenuItem(tx: Tx, outletId: string, zoneId: string) {
  const existing = await tx.menuItem.findFirst({
    where: { outletId, name: "Banquet package" },
  });
  if (existing) {
    return existing;
  }
  const category = await tx.menuCategory.findFirst({
    where: { outletId, name: "Banquet" },
  });
  if (!category) {
    throw Object.assign(new Error("Banquet category is missing"), {
      statusCode: 500,
    });
  }
  const created = await tx.menuItem.create({
    data: {
      outletId,
      categoryId: category.id,
      name: "Banquet package",
      pricePaise: 0,
      taxRateBps: 500,
      kitchenStation: "banquet_prep",
    },
  });
  await tx.menuItemZone.create({
    data: { outletId, menuItemId: created.id, zoneId },
  });
  return created;
}

function needsConfirmedApproval(
  existing: Booking,
  patch: z.infer<typeof bookingPatchSchema>,
): boolean {
  if (existing.status !== "confirmed") {
    return false;
  }
  return (
    (patch.startsAt !== undefined &&
      new Date(patch.startsAt).getTime() !== existing.startsAt.getTime()) ||
    (patch.endsAt !== undefined &&
      new Date(patch.endsAt).getTime() !== existing.endsAt.getTime()) ||
    (patch.tableId !== undefined && patch.tableId !== existing.tableId) ||
    (patch.guestCount !== undefined && patch.guestCount !== existing.guestCount) ||
    (patch.packagePerPlatePaise !== undefined &&
      patch.packagePerPlatePaise !== existing.packagePerPlatePaise)
  );
}

export async function registerBookingRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/bookings",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const rows = await deps.prisma.booking.findMany({
        where: { outletId: user.outletId },
        include: {
          table: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
          noteRows: {
            include: { author: { select: { id: true, name: true } } },
            orderBy: { createdAt: "asc" },
          },
          payments: true,
          refunds: true,
        },
        orderBy: { startsAt: "asc" },
      });
      return { bookings: rows.map(serializeBooking) };
    },
  );

  app.get(
    "/bookings/calendar",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const query = rangeSchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid date range" });
      }
      const rows = await deps.prisma.booking.findMany({
        where: {
          outletId: user.outletId,
          startsAt: { lt: kolkataDayEnd(query.data.to) },
          endsAt: { gt: kolkataDayStart(query.data.from) },
        },
        include: {
          table: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
          noteRows: {
            include: { author: { select: { id: true, name: true } } },
          },
          payments: true,
          refunds: true,
        },
        orderBy: { startsAt: "asc" },
      });
      return { bookings: rows.map(serializeBooking) };
    },
  );

  app.get(
    "/bookings/report",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireManager(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const query = rangeSchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid date range" });
      }
      const rows = await deps.prisma.booking.findMany({
        where: {
          outletId: user.outletId,
          startsAt: {
            gte: kolkataDayStart(query.data.from),
            lt: kolkataDayEnd(query.data.to),
          },
        },
        include: {
          table: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
          noteRows: {
            include: { author: { select: { id: true, name: true } } },
          },
          payments: true,
          refunds: true,
        },
        orderBy: { startsAt: "asc" },
      });
      const bookings = rows.map(serializeBooking);
      return {
        bookings,
        advanceReceivedPaise: bookings.reduce(
          (sum, row) => sum + row.advancePaise,
          0,
        ),
        balanceOutstandingPaise: bookings
          .filter((row) => row.status !== "cancelled")
          .reduce((sum, row) => sum + row.balancePaise, 0),
      };
    },
  );

  app.get(
    "/manager/banquet-settings",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireManager(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      return { banquetBufferMinutes: outlet.banquetBufferMinutes };
    },
  );

  app.patch(
    "/manager/banquet-settings",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireManager(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const body = settingsSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid banquet settings" });
      }
      const outlet = await deps.prisma.outlet.update({
        where: { id: user.outletId },
        data: { banquetBufferMinutes: body.data.banquetBufferMinutes },
      });
      await deps.prisma.auditLog.create({
        data: {
          outletId: user.outletId,
          actorUserId: user.id,
          action: "banquet_settings_updated",
          entityType: "outlet",
          entityId: user.outletId,
          detail: { banquetBufferMinutes: outlet.banquetBufferMinutes },
        },
      });
      return { banquetBufferMinutes: outlet.banquetBufferMinutes };
    },
  );

  app.post(
    "/bookings",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = bookingCreateSchema.safeParse(request.body);
      if (
        !body.success ||
        !isPaise(body.data.packagePerPlatePaise) ||
        (body.data.packageTaxRateBps !== undefined &&
          !isTaxRateBps(body.data.packageTaxRateBps))
      ) {
        return reply.code(400).send({ error: "Invalid booking" });
      }
      const startsAt = new Date(body.data.startsAt);
      const endsAt = new Date(body.data.endsAt);
      if (!(endsAt.getTime() > startsAt.getTime())) {
        return reply.code(400).send({ error: "End must be after start" });
      }
      if (startsAt.getTime() <= Date.now()) {
        return reply.code(400).send({ error: "Booking start must be in the future" });
      }

      try {
        const booking = await deps.prisma.$transaction(async (tx) => {
          await requireHall(tx, user.outletId, body.data.tableId);
          await assertHallFree(
            tx,
            user.outletId,
            body.data.tableId,
            startsAt,
            endsAt,
          );
          const created = await tx.booking.create({
            data: {
              outletId: user.outletId,
              tableId: body.data.tableId,
              createdByUserId: user.id,
              customerName: body.data.customerName,
              customerPhone: body.data.customerPhone,
              eventType: body.data.eventType,
              startsAt,
              endsAt,
              guestCount: body.data.guestCount,
              packagePerPlatePaise: body.data.packagePerPlatePaise,
              packageTaxRateBps: body.data.packageTaxRateBps ?? 500,
              notes: body.data.notes ?? "",
              specialRequests: body.data.specialRequests ?? "",
              status: "enquiry",
            },
          });
          if (body.data.notes) {
            await tx.bookingNote.create({
              data: {
                outletId: user.outletId,
                bookingId: created.id,
                authorUserId: user.id,
                body: body.data.notes,
              },
            });
          }
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "booking_created",
              entityType: "booking",
              entityId: created.id,
              detail: { customerName: created.customerName, status: created.status },
            },
          });
          await writeOutbox(tx, user.outletId, "booking.created", {
            bookingId: created.id,
          });
          return loadBooking(tx, user.outletId, created.id);
        });
        return reply.code(201).send({ booking: serializeBooking(booking!) });
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.get(
    "/bookings/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid booking id" });
      }
      const booking = await loadBooking(deps.prisma, user.outletId, params.data.id);
      if (!booking) {
        return reply.code(404).send({ error: "Booking not found" });
      }
      return { booking: serializeBooking(booking) };
    },
  );

  app.patch(
    "/bookings/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = bookingPatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid booking update" });
      }
      const existing = await deps.prisma.booking.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Booking not found" });
      }
      if (existing.status === "cancelled" || existing.status === "completed") {
        return reply.code(409).send({ error: "Booking cannot be edited" });
      }

      try {
        let approved = null;
        if (needsConfirmedApproval(existing, body.data)) {
          if (!body.data.approverUserId || !body.data.managerPin || !body.data.reason) {
            return reply.code(403).send({ error: "Manager approval required" });
          }
          approved = await verifyApproval(deps.prisma, deps.config, user, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "booking_confirmed_edit",
          });
        }

        const startsAt = body.data.startsAt
          ? new Date(body.data.startsAt)
          : existing.startsAt;
        const endsAt = body.data.endsAt ? new Date(body.data.endsAt) : existing.endsAt;
        const tableId = body.data.tableId ?? existing.tableId;
        if (!(endsAt.getTime() > startsAt.getTime())) {
          return reply.code(400).send({ error: "End must be after start" });
        }

        const booking = await deps.prisma.$transaction(async (tx) => {
          await requireHall(tx, user.outletId, tableId);
          await assertHallFree(
            tx,
            user.outletId,
            tableId,
            startsAt,
            endsAt,
            existing.id,
          );
          const updated = await tx.booking.update({
            where: { id: existing.id },
            data: {
              tableId,
              customerName: body.data.customerName,
              customerPhone: body.data.customerPhone,
              eventType: body.data.eventType,
              startsAt,
              endsAt,
              guestCount: body.data.guestCount,
              packagePerPlatePaise: body.data.packagePerPlatePaise,
              packageTaxRateBps: body.data.packageTaxRateBps,
              notes: body.data.notes,
              specialRequests: body.data.specialRequests,
            },
          });
          if (approved) {
            await recordApproval(tx, user, approved, {
              approverUserId: body.data.approverUserId!,
              managerPin: body.data.managerPin!,
              action: "booking_confirmed_edit",
              reason: body.data.reason!,
              entityType: "booking",
              entityId: existing.id,
              oldValues: {
                startsAt: existing.startsAt.toISOString(),
                packagePerPlatePaise: existing.packagePerPlatePaise,
              },
              newValues: {
                startsAt: updated.startsAt.toISOString(),
                packagePerPlatePaise: updated.packagePerPlatePaise,
              },
            });
          } else {
            await tx.auditLog.create({
              data: {
                outletId: user.outletId,
                actorUserId: user.id,
                action: "booking_updated",
                entityType: "booking",
                entityId: existing.id,
                detail: { status: updated.status },
              },
            });
          }
          await writeOutbox(tx, user.outletId, "booking.updated", {
            bookingId: existing.id,
          });
          return loadBooking(tx, user.outletId, existing.id);
        });
        return { booking: serializeBooking(booking!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bookings/:id/confirm",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid booking id" });
      }
      try {
        const booking = await deps.prisma.$transaction(async (tx) => {
          const existing = await tx.booking.findFirst({
            where: { id: params.data.id, outletId: user.outletId },
          });
          if (!existing) {
            throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
          }
          if (existing.status !== "enquiry") {
            throw Object.assign(new Error("Only enquiries can be confirmed"), {
              statusCode: 409,
            });
          }
          await assertHallFree(
            tx,
            user.outletId,
            existing.tableId,
            existing.startsAt,
            existing.endsAt,
            existing.id,
          );
          await tx.booking.update({
            where: { id: existing.id },
            data: { status: "confirmed" },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "booking_confirmed",
              entityType: "booking",
              entityId: existing.id,
              detail: { oldValue: "enquiry", newValue: "confirmed" },
            },
          });
          await writeOutbox(tx, user.outletId, "booking.confirmed", {
            bookingId: existing.id,
          });
          return loadBooking(tx, user.outletId, existing.id);
        });
        return { booking: serializeBooking(booking!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bookings/:id/cancel",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = cancelSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid cancel" });
      }
      const existing = await deps.prisma.booking.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Booking not found" });
      }
      if (existing.status === "cancelled" || existing.status === "completed") {
        return reply.code(409).send({ error: "Booking cannot be cancelled" });
      }
      const booking = await deps.prisma.$transaction(async (tx) => {
        await tx.booking.update({
          where: { id: existing.id },
          data: { status: "cancelled" },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "booking_cancelled",
            entityType: "booking",
            entityId: existing.id,
            detail: { reason: body.data.reason },
          },
        });
        await writeOutbox(tx, user.outletId, "booking.cancelled", {
          bookingId: existing.id,
        });
        return loadBooking(tx, user.outletId, existing.id);
      });
      return { booking: serializeBooking(booking!) };
    },
  );

  app.post(
    "/bookings/:id/notes",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = noteSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid note" });
      }
      const existing = await deps.prisma.booking.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Booking not found" });
      }
      await deps.prisma.bookingNote.create({
        data: {
          outletId: user.outletId,
          bookingId: existing.id,
          authorUserId: user.id,
          body: body.data.body,
        },
      });
      await deps.prisma.auditLog.create({
        data: {
          outletId: user.outletId,
          actorUserId: user.id,
          action: "booking_note_added",
          entityType: "booking",
          entityId: existing.id,
          detail: { body: body.data.body },
        },
      });
      const booking = await loadBooking(deps.prisma, user.outletId, existing.id);
      return { booking: serializeBooking(booking!) };
    },
  );

  app.post(
    "/bookings/:id/payments",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireCashier(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = paymentSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid payment" });
      }
      try {
        const booking = await deps.prisma.$transaction(async (tx) => {
          const existing = await tx.booking.findFirst({
            where: { id: params.data.id, outletId: user.outletId },
          });
          if (!existing) {
            throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
          }
          if (existing.status === "cancelled") {
            throw Object.assign(new Error("Cancelled bookings cannot take payment"), {
              statusCode: 409,
            });
          }
          let shift;
          try {
            shift = await requireOpenShift(tx, user.outletId, user.id);
          } catch {
            throw Object.assign(new Error("Open a shift before taking payment"), {
              statusCode: 409,
            });
          }
          await tx.bookingPayment.create({
            data: {
              outletId: user.outletId,
              bookingId: existing.id,
              shiftId: shift.id,
              createdByUserId: user.id,
              amountPaise: body.data.amountPaise,
              method: body.data.method,
              reference: body.data.reference,
              notes: body.data.notes ?? "",
              paidAt: body.data.paidAt ? new Date(body.data.paidAt) : new Date(),
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "booking_payment_added",
              entityType: "booking",
              entityId: existing.id,
              detail: { amountPaise: body.data.amountPaise, method: body.data.method },
            },
          });
          await writeOutbox(tx, user.outletId, "booking.payment", {
            bookingId: existing.id,
            amountPaise: body.data.amountPaise,
          });
          return loadBooking(tx, user.outletId, existing.id);
        });
        return { booking: serializeBooking(booking!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bookings/:id/refunds",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireCashier(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = refundSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid refund" });
      }
      try {
        const existing = await deps.prisma.booking.findFirst({
          where: { id: params.data.id, outletId: user.outletId },
          include: { payments: true, refunds: true },
        });
        if (!existing) {
          return reply.code(404).send({ error: "Booking not found" });
        }
        if (existing.status !== "cancelled") {
          return reply
            .code(409)
            .send({ error: "Advance refunds are only allowed after cancellation" });
        }
        const payment = existing.payments.find(
          (row) => row.id === body.data.bookingPaymentId,
        );
        if (!payment) {
          return reply.code(404).send({ error: "Payment not found" });
        }
        const already = existing.refunds
          .filter((row) => row.bookingPaymentId === payment.id)
          .reduce((sum, row) => sum + row.amountPaise, 0);
        if (already + body.data.amountPaise > payment.amountPaise) {
          return reply.code(409).send({ error: "Refund exceeds payment" });
        }
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "booking_advance_refund",
        });
        const booking = await deps.prisma.$transaction(async (tx) => {
          let shift;
          try {
            shift = await requireOpenShift(tx, user.outletId, user.id);
          } catch {
            throw Object.assign(new Error("Open a shift before taking payment"), {
              statusCode: 409,
            });
          }
          await tx.bookingRefund.create({
            data: {
              outletId: user.outletId,
              bookingId: existing.id,
              bookingPaymentId: payment.id,
              shiftId: shift.id,
              createdByUserId: user.id,
              approvedByUserId: approved.id,
              amountPaise: body.data.amountPaise,
              method: payment.method,
              reason: body.data.reason,
            },
          });
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "booking_advance_refund",
            reason: body.data.reason,
            entityType: "booking",
            entityId: existing.id,
            oldValues: { advancePaise: payment.amountPaise },
            newValues: { refundPaise: body.data.amountPaise },
          });
          await writeOutbox(tx, user.outletId, "booking.refund", {
            bookingId: existing.id,
            amountPaise: body.data.amountPaise,
          });
          return loadBooking(tx, user.outletId, existing.id);
        });
        return { booking: serializeBooking(booking!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bookings/:id/event-order",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireCashier(user) && user.role !== "front_desk") {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid booking id" });
      }
      try {
        const result = await deps.prisma.$transaction(async (tx) => {
          const booking = await tx.booking.findFirst({
            where: { id: params.data.id, outletId: user.outletId },
            include: { table: { include: { zone: true } } },
          });
          if (!booking) {
            throw Object.assign(new Error("Booking not found"), { statusCode: 404 });
          }
          if (booking.status !== "confirmed") {
            throw Object.assign(new Error("Confirm the booking first"), {
              statusCode: 409,
            });
          }
          if (booking.orderId) {
            return { orderId: booking.orderId };
          }
          const occupied = await tx.order.findFirst({
            where: {
              tableId: booking.tableId,
              status: { in: ["open", "kot_sent", "served", "billed"] },
            },
          });
          if (occupied) {
            throw Object.assign(new Error("Hall is occupied"), { statusCode: 409 });
          }
          const order = await tx.order.create({
            data: {
              outletId: user.outletId,
              zoneId: booking.table.zoneId,
              tableId: booking.tableId,
              openedByUserId: user.id,
              orderNumber: await nextOrderNumber(tx, user.outletId),
              status: "open",
            },
          });
          const menuItem = await packageMenuItem(
            tx,
            user.outletId,
            booking.table.zoneId,
          );
          await tx.orderItem.create({
            data: {
              outletId: user.outletId,
              orderId: order.id,
              menuItemId: menuItem.id,
              itemName: "Banquet package",
              quantity: booking.guestCount,
              unitPricePaise: booking.packagePerPlatePaise,
              taxRateBps: booking.packageTaxRateBps,
              sentToKitchen: false,
            },
          });
          await tx.booking.update({
            where: { id: booking.id },
            data: { orderId: order.id },
          });
          await writeOutbox(tx, user.outletId, "booking.event_order", {
            bookingId: booking.id,
            orderId: order.id,
          });
          return { orderId: order.id };
        });
        return result;
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.patch(
    "/bookings/:id/guests",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = guestsSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid guest count" });
      }
      try {
        const existing = await deps.prisma.booking.findFirst({
          where: { id: params.data.id, outletId: user.outletId },
        });
        if (!existing) {
          return reply.code(404).send({ error: "Booking not found" });
        }
        let approved = null;
        if (
          existing.status === "confirmed" &&
          body.data.guestCount !== existing.guestCount
        ) {
          if (!body.data.approverUserId || !body.data.managerPin || !body.data.reason) {
            return reply.code(403).send({ error: "Manager approval required" });
          }
          approved = await verifyApproval(deps.prisma, deps.config, user, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "booking_guest_count",
          });
        }
        const booking = await deps.prisma.$transaction(async (tx) => {
          await tx.booking.update({
            where: { id: existing.id },
            data: { guestCount: body.data.guestCount },
          });
          if (existing.orderId) {
            const line = await tx.orderItem.findFirst({
              where: { orderId: existing.orderId, itemName: "Banquet package" },
            });
            if (line) {
              await tx.orderItem.update({
                where: { id: line.id },
                data: { quantity: body.data.guestCount },
              });
            }
          }
          if (approved) {
            await recordApproval(tx, user, approved, {
              approverUserId: body.data.approverUserId!,
              managerPin: body.data.managerPin!,
              action: "booking_guest_count",
              reason: body.data.reason!,
              entityType: "booking",
              entityId: existing.id,
              oldValues: { guestCount: existing.guestCount },
              newValues: { guestCount: body.data.guestCount },
            });
          }
          return loadBooking(tx, user.outletId, existing.id);
        });
        return { booking: serializeBooking(booking!) };
      } catch (error) {
        if (sendKnownError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bookings/:id/print-sheet",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid booking id" });
      }
      const booking = await loadBooking(deps.prisma, user.outletId, params.data.id);
      if (!booking) {
        return reply.code(404).send({ error: "Booking not found" });
      }
      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      const menuLines = booking.orderId
        ? (
            await deps.prisma.orderItem.findMany({
              where: { orderId: booking.orderId },
            })
          ).map((item) => `${item.quantity} x ${item.itemName}`)
        : [`${booking.guestCount} x Banquet package`];
      const renderedText = renderEventSheet({
        outletName: outlet.name,
        customerName: booking.customerName,
        eventType: booking.eventType,
        hallName: booking.table.name,
        startsAt: stamp(booking.startsAt),
        endsAt: stamp(booking.endsAt),
        guestCount: booking.guestCount,
        menuLines,
        notes: booking.noteRows.map(
          (note) => `${note.author.name}: ${note.body}`,
        ),
        specialRequests: booking.specialRequests,
      });
      const printJob = await deps.prisma.$transaction((tx) =>
        enqueueEventSheetJob(tx, {
          outletId: user.outletId,
          bookingId: booking.id,
          renderedText,
        }),
      );
      return { printJob };
    },
  );

  app.post(
    "/bookings/:id/print-receipt",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBookings(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid booking id" });
      }
      const booking = await loadBooking(deps.prisma, user.outletId, params.data.id);
      if (!booking) {
        return reply.code(404).send({ error: "Booking not found" });
      }
      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      const view = serializeBooking(booking);
      const renderedText = renderBookingReceipt({
        outletName: outlet.name,
        outletAddress: outlet.address,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        eventType: booking.eventType,
        hallName: booking.table.name,
        startsAt: stamp(booking.startsAt),
        guestCount: booking.guestCount,
        packagePerPlatePaise: booking.packagePerPlatePaise,
        advancePaise: view.advancePaise,
        balancePaise: view.balancePaise,
        payments: booking.payments.map((payment) => ({
          method: payment.method,
          amountPaise: payment.amountPaise,
          paidAt: stamp(payment.paidAt),
        })),
      });
      const printJob = await deps.prisma.$transaction((tx) =>
        enqueueBookingReceiptJob(tx, {
          outletId: user.outletId,
          bookingId: booking.id,
          renderedText,
        }),
      );
      return { printJob };
    },
  );
}
