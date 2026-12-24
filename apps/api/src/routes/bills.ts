import type { FastifyInstance, FastifyReply } from "fastify";
import type { Bill, Order, OrderItem, Payment, Prisma, Refund } from "@pos/db";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { requireCashier, requireOrderTaker } from "../plugins/auth.js";
import { enqueueBillJob } from "../print/enqueue.js";
import { calculateBill } from "../billing/calculate.js";
import { financialYearLabel } from "../billing/financial-year.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { assertDayOpen } from "../day-end/closed.js";
import { requireOpenShift } from "../shifts/cash.js";
import { throwIfFault } from "../billing/transaction-fault.js";
import { writeOutbox } from "../orders/outbox.js";
import {
  OrderRuleError,
  assertTransition,
  canGenerateBill,
} from "../orders/state.js";

const idParamsSchema = z.object({ id: z.string().uuid() });

const discountSchema = z.object({
  type: z.enum(["flat", "percent"]),
  value: z.number().int().nonnegative(),
  reason: z.string().trim().min(1),
  ...approvalFields,
});

const paymentSchema = z.object({
  method: z.enum(["cash", "upi", "card"]),
  amountPaise: z.number().int().positive(),
  tenderedPaise: z.number().int().positive().optional(),
  reference: z.string().trim().max(80).optional(),
});

const refundSchema = z.object({
  amountPaise: z.number().int().positive(),
  method: z.enum(["cash", "upi", "card"]).default("cash"),
  reason: z.string().trim().min(1),
  ...approvalFields,
});

type Tx = Prisma.TransactionClient;
type OrderForBill = Order & { items: OrderItem[]; zone: { code: string } };
type BillWithDetails = Bill & {
  payments: Payment[];
  refunds: Refund[];
  order: Order & { items: OrderItem[] };
};

function sendRuleError(reply: FastifyReply, error: unknown): boolean {
  if (error instanceof OrderRuleError || error instanceof ApprovalError) {
    void reply.code(error.statusCode).send({ error: error.message });
    return true;
  }
  return false;
}

async function requireBillViewer(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireOrderTaker(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

async function requirePaymentRole(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireCashier(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

function serializeBill(bill: BillWithDetails) {
  const paidPaise = bill.payments.reduce(
    (sum, payment) => sum + payment.amountPaise,
    0,
  );
  return {
    id: bill.id,
    orderId: bill.orderId,
    billNumber: bill.billNumber,
    financialYear: bill.financialYear,
    status: bill.status,
    subtotalPaise: bill.subtotalPaise,
    discountPaise: bill.discountPaise,
    taxPaise: bill.taxPaise,
    roundingPaise: bill.roundingPaise,
    totalPaise: bill.totalPaise,
    taxBreakup: bill.taxBreakup,
    paidPaise,
    advanceDeductedPaise: bill.advanceDeductedPaise,
    remainingPaise: bill.totalPaise - paidPaise - bill.advanceDeductedPaise,
    items: bill.order.items.map((item) => ({
      id: item.id,
      itemName: item.itemName,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      taxRateBps: item.taxRateBps,
    })),
    payments: bill.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      amountPaise: payment.amountPaise,
      reference: payment.reference,
      confirmedManually: payment.confirmedManually,
      tenderedPaise: payment.tenderedPaise,
      changePaise: payment.changePaise,
    })),
    refunds: bill.refunds.map((refund) => ({
      id: refund.id,
      amountPaise: refund.amountPaise,
      reason: refund.reason,
    })),
    orderStatus: bill.order.status,
  };
}

async function loadBill(
  db: Tx | AppDeps["prisma"],
  outletId: string,
  billId: string,
): Promise<BillWithDetails> {
  const bill = await db.bill.findFirst({
    where: { id: billId, outletId },
    include: {
      payments: { orderBy: { createdAt: "asc" } },
      refunds: { orderBy: { createdAt: "asc" } },
      order: { include: { items: { orderBy: { createdAt: "asc" } } } },
    },
  });
  if (!bill) {
    throw new OrderRuleError(404, "Bill not found");
  }
  return bill;
}

async function nextBillNumber(
  tx: Tx,
  outletId: string,
  financialYear: string,
): Promise<string> {
  await tx.billSequence.upsert({
    where: {
      outletId_financialYear: { outletId, financialYear },
    },
    create: { outletId, financialYear, lastNumber: 0 },
    update: {},
  });

  const rows = await tx.$queryRaw<Array<{ last_number: number }>>`
    SELECT last_number
    FROM bill_sequences
    WHERE outlet_id = ${outletId}::uuid
      AND financial_year = ${financialYear}
    FOR UPDATE
  `;
  const lastNumber = rows[0]?.last_number ?? 0;
  const nextNumber = lastNumber + 1;
  await tx.billSequence.update({
    where: { outletId_financialYear: { outletId, financialYear } },
    data: { lastNumber: nextNumber },
  });
  return `${financialYear}-${nextNumber}`;
}

async function calculateForOrder(
  db: Tx | AppDeps["prisma"],
  order: OrderForBill,
) {
  const outlet = await db.outlet.findUniqueOrThrow({
    where: { id: order.outletId },
  });
  return calculateBill(
    order.items,
    {
      pricesIncludeTax: outlet.pricesIncludeTax,
      roundToWholeRupee: outlet.roundToWholeRupee,
      taxPartAName: outlet.taxPartAName,
      taxPartBName: outlet.taxPartBName,
    },
    order.discountType
      ? { type: order.discountType, value: order.discountValue }
      : null,
  );
}

export async function registerBillRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.post(
    "/orders/:id/bill",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBillViewer(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid order id" });
      }

      try {
        const bill = await deps.prisma.$transaction(async (tx) => {
          const existing = await tx.bill.findFirst({
            where: { orderId: params.data.id, outletId: user.outletId },
          });
          if (existing) {
            return loadBill(tx, user.outletId, existing.id);
          }

          await assertDayOpen(tx, user.outletId);
          const order = await tx.order.findFirst({
            where: { id: params.data.id, outletId: user.outletId },
            include: { items: true, zone: true },
          });
          if (!order) {
            throw new OrderRuleError(404, "Order not found");
          }
          if (order.items.length === 0) {
            throw new OrderRuleError(409, "Cannot bill an empty order");
          }
          if (order.stayId) {
            throw new OrderRuleError(
              409,
              "Room service settles on the stay folio",
            );
          }
          if (!canGenerateBill(order.status, order.zone.code)) {
            throw new OrderRuleError(409, "Order cannot be billed yet");
          }
          assertTransition(order.status, "billed");

          const calc = await calculateForOrder(tx, order);
          const financialYear = financialYearLabel();
          const billNumber = await nextBillNumber(
            tx,
            user.outletId,
            financialYear,
          );

          const booking = await tx.booking.findFirst({
            where: { orderId: order.id, outletId: user.outletId },
            include: { payments: true, refunds: true },
          });
          const advanceDeductedPaise = booking
            ? Math.max(
                0,
                booking.payments.reduce((sum, row) => sum + row.amountPaise, 0) -
                  booking.refunds.reduce((sum, row) => sum + row.amountPaise, 0),
              )
            : 0;
          if (advanceDeductedPaise > calc.totalPaise) {
            throw new OrderRuleError(409, "Advance exceeds bill total");
          }

          const created = await tx.bill.create({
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
            },
          });
          if (booking) {
            await tx.booking.update({
              where: { id: booking.id },
              data: { billId: created.id },
            });
          }
          await tx.order.update({
            where: { id: order.id },
            data: { status: "billed" },
          });
          throwIfFault("bill");
          await writeOutbox(tx, user.outletId, "bill_created", {
            billId: created.id,
            orderId: order.id,
            billNumber,
            totalPaise: calc.totalPaise,
          });
          return loadBill(tx, user.outletId, created.id);
        });

        return reply.code(201).send({ bill: serializeBill(bill) });
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.get(
    "/orders/:id/bill",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBillViewer(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid order id" });
      }
      const bill = await deps.prisma.bill.findFirst({
        where: { orderId: params.data.id, outletId: user.outletId },
      });
      if (!bill) {
        return reply.code(404).send({ error: "Bill not found" });
      }
      return { bill: serializeBill(await loadBill(deps.prisma, user.outletId, bill.id)) };
    },
  );

  app.get(
    "/bills/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBillViewer(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid bill id" });
      }
      try {
        return {
          bill: serializeBill(
            await loadBill(deps.prisma, user.outletId, params.data.id),
          ),
        };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/discount",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireBillViewer(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = discountSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid discount" });
      }

      try {
        const existing = await deps.prisma.order.findFirst({
          where: { id: params.data.id, outletId: user.outletId },
          include: { bill: true },
        });
        if (!existing) {
          throw new OrderRuleError(404, "Order not found");
        }
        await assertDayOpen(
          deps.prisma,
          user.outletId,
          existing.bill?.createdAt ?? existing.createdAt,
        );
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "bill_discount",
        });

        const bill = await deps.prisma.$transaction(async (tx) => {
          const order = await tx.order.findFirst({
            where: { id: params.data.id, outletId: user.outletId },
            include: { items: true, zone: true, bill: true },
          });
          if (!order) {
            throw new OrderRuleError(404, "Order not found");
          }
          if (order.status === "paid" || order.bill?.status === "paid") {
            throw new OrderRuleError(409, "Paid bills cannot be discounted");
          }
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "bill_discount",
            reason: body.data.reason,
            entityType: "order",
            entityId: order.id,
            oldValues: {
              discountType: order.discountType,
              discountValue: order.discountValue,
            },
            newValues: {
              discountType: body.data.type,
              discountValue: body.data.value,
            },
          });

          await tx.order.update({
            where: { id: order.id },
            data: {
              discountType: body.data.type,
              discountValue: body.data.value,
              discountReason: body.data.reason,
            },
          });

          if (order.bill && order.bill.status === "open") {
            const updatedOrder = { ...order, discountType: body.data.type, discountValue: body.data.value };
            const calc = await calculateForOrder(tx, updatedOrder);
            await tx.bill.update({
              where: { id: order.bill.id },
              data: {
                subtotalPaise: calc.subtotalPaise,
                discountPaise: calc.discountPaise,
                taxPaise: calc.taxPaise,
                roundingPaise: calc.roundingPaise,
                totalPaise: calc.totalPaise,
                taxBreakup: calc.taxBreakup,
              },
            });
            return loadBill(tx, user.outletId, order.bill.id);
          }
          return null;
        });

        return { ok: true, bill: bill ? serializeBill(bill) : null };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bills/:id/payments",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requirePaymentRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = paymentSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid payment" });
      }

      try {
        const bill = await deps.prisma.$transaction(async (tx) => {
          const current = await loadBill(tx, user.outletId, params.data.id);
          await assertDayOpen(tx, user.outletId, current.createdAt);
          let shift;
          try {
            shift = await requireOpenShift(tx, user.outletId, user.id);
          } catch {
            throw new OrderRuleError(409, "Open a shift before taking payment");
          }
          if (current.status !== "open") {
            throw new OrderRuleError(409, "Bill is already paid");
          }
          const paidPaise = current.payments.reduce(
            (sum, payment) => sum + payment.amountPaise,
            0,
          );
          if (
            paidPaise + body.data.amountPaise >
            current.totalPaise - current.advanceDeductedPaise
          ) {
            throw new OrderRuleError(409, "Payment exceeds bill total");
          }

          let tenderedPaise: number | null = null;
          let changePaise: number | null = null;
          if (body.data.method === "cash") {
            tenderedPaise = body.data.tenderedPaise ?? body.data.amountPaise;
            if (tenderedPaise < body.data.amountPaise) {
              throw new OrderRuleError(400, "Tendered cash is less than the payment");
            }
            changePaise = tenderedPaise - body.data.amountPaise;
          }

          await tx.payment.create({
            data: {
              outletId: user.outletId,
              orderId: current.orderId,
              billId: current.id,
              shiftId: shift.id,
              method: body.data.method,
              amountPaise: body.data.amountPaise,
              reference: body.data.reference,
              confirmedManually: body.data.method !== "cash",
              tenderedPaise,
              changePaise,
            },
          });
          throwIfFault("payment");
          await writeOutbox(tx, user.outletId, "payment_added", {
            billId: current.id,
            method: body.data.method,
            amountPaise: body.data.amountPaise,
          });
          return loadBill(tx, user.outletId, current.id);
        });

        return { bill: serializeBill(bill) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bills/:id/close",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requirePaymentRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid bill id" });
      }

      try {
        const bill = await deps.prisma.$transaction(async (tx) => {
          const current = await loadBill(tx, user.outletId, params.data.id);
          await assertDayOpen(tx, user.outletId, current.createdAt);
          if (current.status === "paid") {
            return current;
          }
          const paidPaise = current.payments.reduce(
            (sum, payment) => sum + payment.amountPaise,
            0,
          );
          if (paidPaise + current.advanceDeductedPaise !== current.totalPaise) {
            throw new OrderRuleError(
              409,
              "Payments must equal the bill total exactly",
            );
          }
          const booking = await tx.booking.findFirst({
            where: { billId: current.id, outletId: user.outletId },
          });
          if (booking) {
            await tx.booking.update({
              where: { id: booking.id },
              data: { status: "completed" },
            });
          }
          assertTransition(current.order.status, "paid");
          await tx.bill.update({
            where: { id: current.id },
            data: { status: "paid" },
          });
          await tx.order.update({
            where: { id: current.orderId },
            data: { status: "paid" },
          });
          throwIfFault("close");
          await writeOutbox(tx, user.outletId, "bill_paid", {
            billId: current.id,
            orderId: current.orderId,
            totalPaise: current.totalPaise,
          });
          return loadBill(tx, user.outletId, current.id);
        });

        return { bill: serializeBill(bill) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bills/:id/refunds",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requirePaymentRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = refundSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid refund" });
      }

      try {
        const currentBill = await loadBill(
          deps.prisma,
          user.outletId,
          params.data.id,
        );
        await assertDayOpen(deps.prisma, user.outletId, currentBill.createdAt);
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "bill_refund",
        });

        const bill = await deps.prisma.$transaction(async (tx) => {
          const current = await loadBill(tx, user.outletId, params.data.id);
          if (current.status !== "paid") {
            throw new OrderRuleError(409, "Refunds are only for paid bills");
          }
          const refunded = current.refunds.reduce(
            (sum, refund) => sum + refund.amountPaise,
            0,
          );
          if (refunded + body.data.amountPaise > current.totalPaise) {
            throw new OrderRuleError(409, "Refund exceeds bill total");
          }
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "bill_refund",
            reason: body.data.reason,
            entityType: "bill",
            entityId: current.id,
            oldValues: { refundedPaise: refunded },
            newValues: {
              amountPaise: body.data.amountPaise,
              method: body.data.method,
            },
          });
          const openShift = await tx.shift.findFirst({
            where: {
              outletId: user.outletId,
              cashierUserId: user.id,
              status: "open",
            },
          });
          await tx.refund.create({
            data: {
              outletId: user.outletId,
              billId: current.id,
              amountPaise: body.data.amountPaise,
              method: body.data.method,
              shiftId: openShift?.id,
              reason: body.data.reason,
              createdByUserId: approved.id,
            },
          });
          throwIfFault("refund");
          return loadBill(tx, user.outletId, current.id);
        });

        return { bill: serializeBill(bill) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/bills/:id/print",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requirePaymentRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid bill id" });
      }

      try {
        const job = await deps.prisma.$transaction(async (tx) => {
          const bill = await loadBill(tx, user.outletId, params.data.id);
          const created = await enqueueBillJob(tx, {
            outletId: user.outletId,
            billId: bill.id,
            openDrawer: bill.payments.some((payment) => payment.method === "cash"),
          });
          await writeOutbox(tx, user.outletId, "print_job_queued", {
            printJobId: created.id,
            billId: bill.id,
          });
          return created;
        });

        return { printJob: { id: job.id, status: job.status } };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );
}
