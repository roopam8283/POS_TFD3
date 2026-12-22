import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../types.js";
import { requireManager } from "../plugins/auth.js";

export async function registerBackupRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/backups/status",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const latest = await deps.prisma.backupRun.findFirst({
        where: { outletId: user.outletId },
        orderBy: { startedAt: "desc" },
      });
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const recentSuccess = await deps.prisma.backupRun.findFirst({
        where: {
          outletId: user.outletId,
          status: "success",
          finishedAt: { gte: dayAgo },
        },
      });
      let alert: "failed" | "missing" | null = null;
      if (latest?.status === "failed") {
        alert = "failed";
      } else if (!recentSuccess) {
        alert = "missing";
      }
      return {
        alert,
        keepDays: Number(process.env.BACKUP_KEEP_DAYS ?? 14),
        last: latest
          ? {
              id: latest.id,
              status: latest.status,
              startedAt: latest.startedAt.toISOString(),
              finishedAt: latest.finishedAt?.toISOString() ?? null,
              fileName: latest.fileName,
              sizeBytes: latest.sizeBytes,
              checksum: latest.checksum,
              error: latest.error,
            }
          : null,
      };
    },
  );
}
