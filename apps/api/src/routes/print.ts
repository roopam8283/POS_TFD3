import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import {
  requireCashier,
  requireManager,
  requireOrderTaker,
} from "../plugins/auth.js";
import { enqueueBillJob } from "../print/enqueue.js";
import { writeOutbox } from "../orders/outbox.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
  type ApprovedManager,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { assertDayOpen } from "../day-end/closed.js";
import { OrderRuleError } from "../orders/state.js";

const idParamsSchema = z.object({ id: z.string().uuid() });
const reprintSchema = z.object({
  openDrawer: z.boolean().optional(),
  reason: z.string().trim().min(1).optional(),
  approverUserId: approvalFields.approverUserId.optional(),
  managerPin: approvalFields.managerPin.optional(),
});
const billReprintSchema = z.object({
  ...approvalFields,
  reason: z.string().trim().min(1),
});
const drawerSchema = z.object({
  ...approvalFields,
  reason: z.string().trim().min(1),
});

function serializeJob(job: {
  id: string;
  jobType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  isDuplicate: boolean;
  renderedText: string;
  createdAt: Date;
  printer: { name: string; station: string } | null;
}) {
  return {
    id: job.id,
    jobType: job.jobType,
    status: job.status,
    attempts: job.attempts,
    lastError: job.lastError,
    isDuplicate: job.isDuplicate,
    renderedText: job.renderedText,
    createdAt: job.createdAt.toISOString(),
    printerName: job.printer?.name ?? null,
    station: job.printer?.station ?? null,
  };
}

async function requirePrintViewer(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireManager(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

async function approvePaidBillReprint(
  deps: AppDeps,
  user: AuthUser,
  bill: { id: string; status: string; billNumber: string },
  approval: {
    reason?: string;
    approverUserId?: string;
    managerPin?: string;
  },
): Promise<ApprovedManager | null> {
  if (bill.status !== "paid") {
    return null;
  }
  if (!approval.reason || !approval.approverUserId || !approval.managerPin) {
    throw new ApprovalError(400, "Manager approval required");
  }
  return verifyApproval(deps.prisma, deps.config, user, {
    approverUserId: approval.approverUserId,
    managerPin: approval.managerPin,
    action: "bill_reprint",
  });
}

async function recordPaidBillReprint(
  tx: Parameters<typeof recordApproval>[0],
  user: AuthUser,
  bill: { id: string; status: string; billNumber: string },
  approval: {
    reason?: string;
    approverUserId?: string;
    managerPin?: string;
  },
  approved: ApprovedManager | null,
): Promise<void> {
  if (!approved || !approval.reason || !approval.approverUserId || !approval.managerPin) {
    return;
  }
  if (bill.status !== "paid") {
    throw new OrderRuleError(409, "Bill is no longer paid");
  }
  await recordApproval(tx, user, approved, {
    approverUserId: approval.approverUserId,
    managerPin: approval.managerPin,
    action: "bill_reprint",
    reason: approval.reason,
    entityType: "bill",
    entityId: bill.id,
    oldValues: { status: bill.status, billNumber: bill.billNumber },
    newValues: { reprint: true, duplicate: true },
  });
}

export async function registerPrintRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/print-jobs",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requirePrintViewer(request.authUser, reply);
      if (!user) {
        return;
      }
      const jobs = await deps.prisma.printJob.findMany({
        where: { outletId: user.outletId },
        include: { printer: true },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return { jobs: jobs.map(serializeJob) };
    },
  );

  app.get(
    "/print-jobs/failed-count",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!user) {
        return reply.code(401).send({ error: "Unauthorized" });
      }
      const failedCount = await deps.prisma.printJob.count({
        where: { outletId: user.outletId, status: "failed" },
      });
      return { failedCount };
    },
  );

  app.post(
    "/print-jobs/:id/retry",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requirePrintViewer(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid job id" });
      }
      const job = await deps.prisma.printJob.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!job) {
        return reply.code(404).send({ error: "Print job not found" });
      }
      if (job.status !== "failed") {
        return reply.code(409).send({ error: "Only failed jobs can be retried" });
      }
      const updated = await deps.prisma.printJob.update({
        where: { id: job.id },
        data: { status: "queued", lastError: null },
        include: { printer: true },
      });
      return { job: serializeJob(updated) };
    },
  );

  app.post(
    "/print-jobs/:id/reprint",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireCashier(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = reprintSchema.safeParse(request.body ?? {});
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid reprint" });
      }

      const job = await deps.prisma.printJob.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!job) {
        return reply.code(404).send({ error: "Print job not found" });
      }

      try {
        const payload = job.payload as { billId?: string };
        let paidBill: { id: string; status: string; billNumber: string } | null =
          null;
        let approved: ApprovedManager | null = null;
        if (payload.billId) {
          const bill = await deps.prisma.bill.findFirst({
            where: { id: payload.billId, outletId: user.outletId },
          });
          if (bill) {
            await assertDayOpen(deps.prisma, user.outletId, bill.createdAt);
            paidBill = bill;
            approved = await approvePaidBillReprint(deps, user, bill, body.data);
          }
        }

        const created = await deps.prisma.$transaction(async (tx) => {
          if (paidBill) {
            const latest = await tx.bill.findFirst({
              where: { id: paidBill.id, outletId: user.outletId },
            });
            if (!latest) {
              throw new OrderRuleError(404, "Bill not found");
            }
            await recordPaidBillReprint(tx, user, latest, body.data, approved);
          }
          let renderedText = job.renderedText.includes("DUPLICATE")
            ? job.renderedText
            : `           DUPLICATE\n------------------------------------------\n${job.renderedText}`;
          let printerId = job.printerId;
          const openDrawer = false;

          if ((job.jobType === "bill" || job.jobType === "reprint") && payload.billId) {
            const billJob = await enqueueBillJob(tx, {
              outletId: user.outletId,
              billId: payload.billId,
              openDrawer: false,
              isDuplicate: true,
            });
            await tx.auditLog.create({
              data: {
                outletId: user.outletId,
                actorUserId: user.id,
                action: "print_reprint",
                entityType: "print_job",
                entityId: billJob.id,
                detail: { originalJobId: job.id },
              },
            });
            return tx.printJob.findUniqueOrThrow({
              where: { id: billJob.id },
              include: { printer: true },
            });
          }

          const reprint = await tx.printJob.create({
            data: {
              outletId: user.outletId,
              printerId,
              jobType: "reprint",
              payload: job.payload ?? {},
              renderedText,
              printerTarget: job.printerTarget,
              isDuplicate: true,
              openDrawer,
              status: "queued",
            },
            include: { printer: true },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "print_reprint",
              entityType: "print_job",
              entityId: reprint.id,
              detail: { originalJobId: job.id },
            },
          });
          await writeOutbox(tx, user.outletId, "print_job_queued", {
            printJobId: reprint.id,
          });
          return reprint;
        });

        return { job: serializeJob(created) };
      } catch (error) {
        if (error instanceof ApprovalError || error instanceof OrderRuleError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post(
    "/bills/:id/reprint",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireOrderTaker(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = billReprintSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid reprint" });
      }

      try {
        const bill = await deps.prisma.bill.findFirst({
          where: { id: params.data.id, outletId: user.outletId },
        });
        if (!bill) {
          return reply.code(404).send({ error: "Bill not found" });
        }
        await assertDayOpen(deps.prisma, user.outletId, bill.createdAt);
        const approved = await approvePaidBillReprint(deps, user, bill, body.data);

        const job = await deps.prisma.$transaction(async (tx) => {
          const latest = await tx.bill.findFirst({
            where: { id: bill.id, outletId: user.outletId },
          });
          if (!latest) {
            throw new OrderRuleError(404, "Bill not found");
          }
          await recordPaidBillReprint(tx, user, latest, body.data, approved);
          const created = await enqueueBillJob(tx, {
            outletId: user.outletId,
            billId: bill.id,
            openDrawer: false,
            isDuplicate: true,
          });
          await writeOutbox(tx, user.outletId, "print_job_queued", {
            printJobId: created.id,
            billId: bill.id,
          });
          return created;
        });
        return { printJob: { id: job.id, status: job.status } };
      } catch (error) {
        if (error instanceof ApprovalError || error instanceof OrderRuleError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post(
    "/print-jobs/drawer",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const body = drawerSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid drawer request" });
      }

      try {
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "cash_drawer_open",
        });
        const printer = await deps.prisma.printer.findFirst({
          where: { outletId: user.outletId, station: "counter", isActive: true },
        });
        const job = await deps.prisma.$transaction(async (tx) => {
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "cash_drawer_open",
            reason: body.data.reason,
            entityType: "outlet",
            entityId: user.outletId,
            oldValues: { drawer: "closed" },
            newValues: { drawer: "open" },
          });
          return tx.printJob.create({
            data: {
              outletId: user.outletId,
              printerId: printer?.id,
              jobType: "bill",
              payload: { drawerOnly: true },
              renderedText: "Cash drawer\n",
              printerTarget: printer?.ipAddress,
              openDrawer: true,
              status: "queued",
            },
            include: { printer: true },
          });
        });
        return { job: serializeJob(job) };
      } catch (error) {
        if (error instanceof ApprovalError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post(
    "/cash-drawer/open",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireCashier(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const body = drawerSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid drawer request" });
      }

      try {
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "cash_drawer_open",
        });
        const printer = await deps.prisma.printer.findFirst({
          where: { outletId: user.outletId, station: "counter", isActive: true },
        });
        const job = await deps.prisma.$transaction(async (tx) => {
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "cash_drawer_open",
            reason: body.data.reason,
            entityType: "outlet",
            entityId: user.outletId,
            oldValues: { drawer: "closed" },
            newValues: { drawer: "open" },
          });
          return tx.printJob.create({
            data: {
              outletId: user.outletId,
              printerId: printer?.id,
              jobType: "bill",
              payload: { drawerOnly: true },
              renderedText: "Cash drawer\n",
              printerTarget: printer?.ipAddress,
              openDrawer: true,
              status: "queued",
            },
          });
        });
        return { printJob: { id: job.id, status: job.status } };
      } catch (error) {
        if (error instanceof ApprovalError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }
    },
  );
}
