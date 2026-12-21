import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../types.js";
import { requireManager } from "../plugins/auth.js";
import { businessDate } from "../day-end/business-date.js";
import { buildDayEndReport, dayEndBlockers } from "../day-end/report.js";
import { writeOutbox } from "../orders/outbox.js";

const dateQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function registerDayEndRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/day-end",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const query = dateQuerySchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid date" });
      }
      const dateLabel = query.data.date ?? businessDate();
      const closed = await deps.prisma.businessDay.findUnique({
        where: {
          outletId_businessDate: {
            outletId: user.outletId,
            businessDate: dateLabel,
          },
        },
      });
      const blockers = await dayEndBlockers(deps.prisma, user.outletId);
      const report = closed
        ? closed.report
        : await buildDayEndReport(deps.prisma, user.outletId, dateLabel);
      return {
        closed: Boolean(closed),
        report,
        blockers,
      };
    },
  );

  app.post(
    "/day-end/close",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const dateLabel = businessDate();
      const existing = await deps.prisma.businessDay.findUnique({
        where: {
          outletId_businessDate: {
            outletId: user.outletId,
            businessDate: dateLabel,
          },
        },
      });
      if (existing) {
        return reply.code(409).send({ error: "This business day is already closed" });
      }

      const blockers = await dayEndBlockers(deps.prisma, user.outletId);
      if (blockers.openOrders.length > 0 || blockers.openShifts.length > 0) {
        return reply.code(409).send({
          error: "Cannot close the day while orders or shifts are open",
          blockers,
        });
      }

      const closed = await deps.prisma.$transaction(async (tx) => {
        const report = await buildDayEndReport(tx, user.outletId, dateLabel);
        const row = await tx.businessDay.create({
          data: {
            outletId: user.outletId,
            businessDate: dateLabel,
            closedByUserId: user.id,
            report,
          },
        });
        await writeOutbox(tx, user.outletId, "day_closed", {
          businessDate: dateLabel,
          businessDayId: row.id,
        });
        return row;
      });

      return { closed: true, report: closed.report };
    },
  );

  app.post(
    "/day-end/print",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const dateLabel = businessDate();
      const closed = await deps.prisma.businessDay.findUnique({
        where: {
          outletId_businessDate: {
            outletId: user.outletId,
            businessDate: dateLabel,
          },
        },
      });
      const report = closed
        ? closed.report
        : await buildDayEndReport(deps.prisma, user.outletId, dateLabel);
      const job = await deps.prisma.printJob.create({
        data: {
          outletId: user.outletId,
          jobType: "day_end",
          payload: { businessDate: dateLabel, report },
          status: "queued",
        },
      });
      return { printJob: { id: job.id, status: job.status } };
    },
  );
}
