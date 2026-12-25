import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { orderTotals } from "../orders/totals.js";

const OCCUPIED_STATUSES = ["open", "kot_sent", "served", "billed"] as const;

const tablesQuerySchema = z.object({
  zoneId: z.string().uuid().optional(),
});

function actorOrThrow(user: AuthUser | null): AuthUser {
  if (!user) {
    throw new Error("Missing authenticated user");
  }
  return user;
}

export async function registerFloorRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/zones",
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = actorOrThrow(request.authUser);
      const zones = await deps.prisma.zone.findMany({
        where: { outletId: user.outletId },
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true },
      });
      return { zones };
    },
  );

  app.get(
    "/tables",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      const query = tablesQuerySchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid zoneId" });
      }

      const tables = await deps.prisma.table.findMany({
        where: {
          outletId: user.outletId,
          zoneId: query.data.zoneId,
          isActive: true,
        },
        orderBy: { name: "asc" },
        include: {
          orders: {
            where: { status: { in: [...OCCUPIED_STATUSES] } },
            select: {
              id: true,
              createdAt: true,
              items: {
                select: {
                  quantity: true,
                  unitPricePaise: true,
                  taxRateBps: true,
                },
              },
            },
            orderBy: { createdAt: "asc" },
            take: 1,
          },
        },
      });

      return {
        tables: tables.map((table) => {
          const order = table.orders[0];
          return {
            id: table.id,
            zoneId: table.zoneId,
            name: table.name,
            status: order ? "occupied" : "free",
            orderId: order?.id ?? null,
            openedAt: order?.createdAt.toISOString() ?? null,
            totalPaise: order ? orderTotals(order.items).totalPaise : null,
          };
        }),
      };
    },
  );
}
