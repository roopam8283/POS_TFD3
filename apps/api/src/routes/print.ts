import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { requireCashier, requireManager } from "../plugins/auth.js";
import { enqueueBillJob } from "../print/enqueue.js";
import { writeOutbox } from "../orders/outbox.js";

const idParamsSchema = z.object({ id: z.string().uuid() });
const reprintSchema = z.object({
  openDrawer: z.boolean().optional(),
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

      const created = await deps.prisma.$transaction(async (tx) => {
        let renderedText = job.renderedText.includes("DUPLICATE")
          ? job.renderedText
          : `           DUPLICATE\n------------------------------------------\n${job.renderedText}`;
        let printerId = job.printerId;
        let openDrawer = Boolean(body.data.openDrawer);
        const payload = job.payload as { billId?: string };

        if ((job.jobType === "bill" || job.jobType === "reprint") && payload.billId) {
          const billJob = await enqueueBillJob(tx, {
            outletId: user.outletId,
            billId: payload.billId,
            openDrawer:
              openDrawer ||
              (requireManager(user) && Boolean(body.data.openDrawer)),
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
      const printer = await deps.prisma.printer.findFirst({
        where: { outletId: user.outletId, station: "counter", isActive: true },
      });
      const job = await deps.prisma.printJob.create({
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
      return { job: serializeJob(job) };
    },
  );
}
