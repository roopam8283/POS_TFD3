import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { requireManager } from "../plugins/auth.js";

const OCCUPIED_STATUSES = ["open", "kot_sent", "served", "billed"] as const;

const idParamsSchema = z.object({ id: z.string().uuid() });

const tableCreateSchema = z.object({
  name: z.string().trim().min(1),
  zoneId: z.string().uuid(),
  seats: z.number().int().positive(),
});

const tablePatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  zoneId: z.string().uuid().optional(),
  seats: z.number().int().positive().optional(),
});

const tableBulkSchema = z.object({
  zoneId: z.string().uuid(),
  prefix: z.string().trim().min(1),
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  seats: z.number().int().positive(),
});

function actorOrThrow(user: AuthUser | null): AuthUser {
  if (!user) {
    throw new Error("Missing authenticated user");
  }
  return user;
}

async function forbidUnlessManager(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireManager(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

function serializeTable(table: {
  id: string;
  zoneId: string;
  name: string;
  seats: number;
  isActive: boolean;
}) {
  return {
    id: table.id,
    zoneId: table.zoneId,
    name: table.name,
    seats: table.seats,
    isActive: table.isActive,
  };
}

async function tableHasOpenOrder(
  deps: AppDeps,
  tableId: string,
): Promise<boolean> {
  const open = await deps.prisma.order.findFirst({
    where: { tableId, status: { in: [...OCCUPIED_STATUSES] } },
    select: { id: true },
  });
  return open !== null;
}

export async function registerTableRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/manager/tables",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const tables = await deps.prisma.table.findMany({
        where: { outletId: user.outletId },
        orderBy: [{ zoneId: "asc" }, { name: "asc" }],
      });
      return { tables: tables.map(serializeTable) };
    },
  );

  app.post(
    "/manager/tables",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = tableCreateSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid table" });
      }

      const zone = await deps.prisma.zone.findFirst({
        where: { id: body.data.zoneId, outletId: user.outletId },
      });
      if (!zone) {
        return reply.code(404).send({ error: "Zone not found" });
      }

      try {
        const table = await deps.prisma.$transaction(async (tx) => {
          const created = await tx.table.create({
            data: {
              outletId: user.outletId,
              zoneId: zone.id,
              name: body.data.name,
              seats: body.data.seats,
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "table_created",
              entityType: "table",
              entityId: created.id,
              detail: serializeTable(created),
            },
          });
          return created;
        });
        return reply.code(201).send({ table: serializeTable(table) });
      } catch {
        return reply.code(409).send({ error: "Table already exists" });
      }
    },
  );

  app.post(
    "/manager/tables/bulk",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = tableBulkSchema.safeParse(request.body);
      if (!body.success || body.data.from > body.data.to) {
        return reply.code(400).send({ error: "Invalid table range" });
      }
      if (body.data.to - body.data.from > 99) {
        return reply.code(400).send({ error: "Bulk add is limited to 100 tables" });
      }

      const zone = await deps.prisma.zone.findFirst({
        where: { id: body.data.zoneId, outletId: user.outletId },
      });
      if (!zone) {
        return reply.code(404).send({ error: "Zone not found" });
      }

      const names: string[] = [];
      for (let n = body.data.from; n <= body.data.to; n += 1) {
        names.push(`${body.data.prefix}${n}`);
      }

      const existing = await deps.prisma.table.findMany({
        where: {
          outletId: user.outletId,
          zoneId: zone.id,
          name: { in: names },
        },
        select: { name: true },
      });
      if (existing.length > 0) {
        return reply.code(409).send({ error: "Table already exists" });
      }

      const tables = await deps.prisma.$transaction(async (tx) => {
        const created = [];
        for (const name of names) {
          const table = await tx.table.create({
            data: {
              outletId: user.outletId,
              zoneId: zone.id,
              name,
              seats: body.data.seats,
            },
          });
          created.push(table);
        }
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "tables_bulk_created",
            entityType: "table",
            detail: {
              zoneId: zone.id,
              prefix: body.data.prefix,
              from: body.data.from,
              to: body.data.to,
              seats: body.data.seats,
              names,
            },
          },
        });
        return created;
      });

      return reply.code(201).send({ tables: tables.map(serializeTable) });
    },
  );

  app.patch(
    "/manager/tables/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = tablePatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid table update" });
      }

      const existing = await deps.prisma.table.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Table not found" });
      }

      if (body.data.zoneId) {
        const zone = await deps.prisma.zone.findFirst({
          where: { id: body.data.zoneId, outletId: user.outletId },
        });
        if (!zone) {
          return reply.code(404).send({ error: "Zone not found" });
        }
      }

      try {
        const table = await deps.prisma.$transaction(async (tx) => {
          const updated = await tx.table.update({
            where: { id: existing.id },
            data: body.data,
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "table_updated",
              entityType: "table",
              entityId: existing.id,
              detail: {
                oldValue: serializeTable(existing),
                newValue: serializeTable(updated),
              },
            },
          });
          return updated;
        });
        return { table: serializeTable(table) };
      } catch {
        return reply.code(409).send({ error: "Table already exists" });
      }
    },
  );

  app.post(
    "/manager/tables/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid table id" });
      }

      const existing = await deps.prisma.table.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Table not found" });
      }
      if (await tableHasOpenOrder(deps, existing.id)) {
        return reply
          .code(409)
          .send({ error: "Cannot deactivate a table with an open order" });
      }

      const table = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.table.update({
          where: { id: existing.id },
          data: { isActive: false },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "table_deactivated",
            entityType: "table",
            entityId: existing.id,
            detail: { oldValue: existing.isActive, newValue: false },
          },
        });
        return updated;
      });
      return { table: serializeTable(table) };
    },
  );

  app.post(
    "/manager/tables/:id/reactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!requireManager(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid table id" });
      }

      const existing = await deps.prisma.table.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Table not found" });
      }

      const table = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.table.update({
          where: { id: existing.id },
          data: { isActive: true },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "table_reactivated",
            entityType: "table",
            entityId: existing.id,
            detail: { oldValue: existing.isActive, newValue: true },
          },
        });
        return updated;
      });
      return { table: serializeTable(table) };
    },
  );
}
