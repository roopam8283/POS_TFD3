import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../types.js";
import { requireCashier, requireOrderTaker } from "../plugins/auth.js";
import { ApprovalError, approveAction } from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { writeOutbox } from "../orders/outbox.js";
import { assertDayOpen } from "../day-end/closed.js";
import { OrderRuleError } from "../orders/state.js";

const idParamsSchema = z.object({ id: z.string().uuid() });
const reprintSchema = z.object({
  ...approvalFields,
  reason: z.string().trim().min(1),
});
const drawerSchema = z.object({
  ...approvalFields,
  reason: z.string().trim().min(1),
});

export async function registerPrintRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.post(
    "/bills/:id/reprint",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireOrderTaker(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = reprintSchema.safeParse(request.body);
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
        if (bill.status === "paid") {
          await approveAction(deps.prisma, deps.config, user, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "bill_reprint",
            reason: body.data.reason,
            entityType: "bill",
            entityId: bill.id,
            oldValues: { status: bill.status, billNumber: bill.billNumber },
            newValues: { reprint: true, duplicate: true },
          });
        }

        const job = await deps.prisma.$transaction(async (tx) => {
          const created = await tx.printJob.create({
            data: {
              outletId: user.outletId,
              jobType: "reprint",
              payload: {
                billId: bill.id,
                billNumber: bill.billNumber,
                duplicate: true,
              },
              isDuplicate: true,
              status: "queued",
            },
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
        await approveAction(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "cash_drawer_open",
          reason: body.data.reason,
          entityType: "outlet",
          entityId: user.outletId,
          oldValues: { drawer: "closed" },
          newValues: { drawer: "open" },
        });
        const job = await deps.prisma.printJob.create({
          data: {
            outletId: user.outletId,
            jobType: "bill",
            payload: { drawerOnly: true },
            status: "queued",
          },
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
