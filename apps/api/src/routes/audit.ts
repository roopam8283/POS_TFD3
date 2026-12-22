import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../types.js";
import { requireManager } from "../plugins/auth.js";

const querySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  userId: z.string().uuid().optional(),
  action: z.string().optional(),
});

export async function registerAuditRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/audit-log",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const query = querySchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid audit filters" });
      }

      const createdAt: { gte?: Date; lt?: Date } = {};
      if (query.data.from) {
        createdAt.gte = new Date(`${query.data.from}T00:00:00+05:30`);
      }
      if (query.data.to) {
        const end = new Date(`${query.data.to}T00:00:00+05:30`);
        createdAt.lt = new Date(end.getTime() + 24 * 60 * 60 * 1000);
      }

      const entries = await deps.prisma.auditLog.findMany({
        where: {
          outletId: user.outletId,
          ...(query.data.userId ? { actorUserId: query.data.userId } : {}),
          ...(query.data.action ? { action: query.data.action } : {}),
          ...(createdAt.gte || createdAt.lt ? { createdAt } : {}),
        },
        include: { actorUser: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      });

      return {
        entries: entries.map((entry) => ({
          id: entry.id,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          detail: entry.detail,
          createdAt: entry.createdAt.toISOString(),
          actor: entry.actorUser,
        })),
      };
    },
  );
}
