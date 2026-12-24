import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { isPaise, isTaxRateBps } from "../money.js";
import { requireManager } from "../plugins/auth.js";

const idParamsSchema = z.object({
  id: z.string().uuid(),
});

const categoryCreateSchema = z.object({
  name: z.string().trim().min(1),
  sortOrder: z.number().int().optional(),
  hsnSac: z.string().trim().max(16).optional(),
});

const categoryPatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  sortOrder: z.number().int().optional(),
  hsnSac: z.string().trim().max(16).optional(),
});

const itemCreateSchema = z.object({
  name: z.string().trim().min(1),
  categoryId: z.string().uuid(),
  pricePaise: z.number(),
  taxRateBps: z.number(),
  kitchenStation: z.string().trim().min(1),
  zoneIds: z.array(z.string().uuid()).min(1),
  isSoldOut: z.boolean().optional(),
});

const itemPatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  categoryId: z.string().uuid().optional(),
  pricePaise: z.number().optional(),
  taxRateBps: z.number().optional(),
  kitchenStation: z.string().trim().min(1).optional(),
  zoneIds: z.array(z.string().uuid()).min(1).optional(),
  isSoldOut: z.boolean().optional(),
});

const menuQuerySchema = z.object({
  zoneId: z.string().uuid(),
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

async function replaceItemZones(
  deps: AppDeps,
  outletId: string,
  menuItemId: string,
  zoneIds: string[],
): Promise<boolean> {
  const zones = await deps.prisma.zone.findMany({
    where: { outletId, id: { in: zoneIds } },
    select: { id: true },
  });
  if (zones.length !== zoneIds.length) {
    return false;
  }

  await deps.prisma.menuItemZone.deleteMany({ where: { menuItemId } });
  await deps.prisma.menuItemZone.createMany({
    data: zoneIds.map((zoneId) => ({
      outletId,
      menuItemId,
      zoneId,
    })),
  });
  return true;
}

export async function registerMenuRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/menu",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      const query = menuQuerySchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "zoneId is required" });
      }

      const zone = await deps.prisma.zone.findFirst({
        where: { id: query.data.zoneId, outletId: user.outletId },
      });
      if (!zone) {
        return reply.code(404).send({ error: "Zone not found" });
      }

      const categories = await deps.prisma.menuCategory.findMany({
        where: { outletId: user.outletId, isActive: true },
        orderBy: { sortOrder: "asc" },
        include: {
          items: {
            where: {
              isActive: true,
              zones: { some: { zoneId: zone.id } },
            },
            orderBy: { name: "asc" },
          },
        },
      });

      return {
        zone: { id: zone.id, name: zone.name, code: zone.code },
        categories: categories
          .filter((category) => category.items.length > 0)
          .map((category) => ({
            id: category.id,
            name: category.name,
            sortOrder: category.sortOrder,
            items: category.items.map((item) => ({
              id: item.id,
              name: item.name,
              pricePaise: item.pricePaise,
              taxRateBps: item.taxRateBps,
              kitchenStation: item.kitchenStation,
              isSoldOut: item.isSoldOut,
            })),
          })),
      };
    },
  );

  app.get(
    "/manager/menu",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }

      const categories = await deps.prisma.menuCategory.findMany({
        where: { outletId: user.outletId },
        orderBy: { sortOrder: "asc" },
        include: {
          items: {
            orderBy: { name: "asc" },
            include: { zones: { select: { zoneId: true } } },
          },
        },
      });

      return {
        categories: categories.map((category) => ({
          id: category.id,
          name: category.name,
          sortOrder: category.sortOrder,
          hsnSac: category.hsnSac,
          isActive: category.isActive,
          items: category.items.map((item) => ({
            id: item.id,
            name: item.name,
            categoryId: item.categoryId,
            pricePaise: item.pricePaise,
            taxRateBps: item.taxRateBps,
            kitchenStation: item.kitchenStation,
            isActive: item.isActive,
            isSoldOut: item.isSoldOut,
            zoneIds: item.zones.map((zone) => zone.zoneId),
          })),
        })),
      };
    },
  );

  app.post(
    "/manager/categories",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = categoryCreateSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid category" });
      }

      try {
        const category = await deps.prisma.$transaction(async (tx) => {
          const created = await tx.menuCategory.create({
            data: {
              outletId: user.outletId,
              name: body.data.name,
              sortOrder: body.data.sortOrder ?? 0,
              hsnSac: body.data.hsnSac ?? "",
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "menu_category_created",
              entityType: "menu_category",
              entityId: created.id,
              detail: {
                name: created.name,
                sortOrder: created.sortOrder,
                isActive: created.isActive,
              },
            },
          });
          return created;
        });
        return reply.code(201).send({ category });
      } catch {
        return reply.code(409).send({ error: "Category already exists" });
      }
    },
  );

  app.patch(
    "/manager/categories/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = categoryPatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid category update" });
      }

      const existing = await deps.prisma.menuCategory.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Category not found" });
      }

      try {
        const category = await deps.prisma.$transaction(async (tx) => {
          const updated = await tx.menuCategory.update({
            where: { id: existing.id },
            data: body.data,
          });
          if (body.data.name !== undefined && body.data.name !== existing.name) {
            await tx.auditLog.create({
              data: {
                outletId: user.outletId,
                actorUserId: user.id,
                action: "menu_category_renamed",
                entityType: "menu_category",
                entityId: existing.id,
                detail: {
                  oldValue: existing.name,
                  newValue: updated.name,
                },
              },
            });
          }
          if (
            body.data.sortOrder !== undefined &&
            body.data.sortOrder !== existing.sortOrder
          ) {
            await tx.auditLog.create({
              data: {
                outletId: user.outletId,
                actorUserId: user.id,
                action: "menu_category_reordered",
                entityType: "menu_category",
                entityId: existing.id,
                detail: {
                  oldValue: existing.sortOrder,
                  newValue: updated.sortOrder,
                },
              },
            });
          }
          return updated;
        });
        return { category };
      } catch {
        return reply.code(409).send({ error: "Category already exists" });
      }
    },
  );

  app.post(
    "/manager/categories/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid category id" });
      }

      const existing = await deps.prisma.menuCategory.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Category not found" });
      }

      const category = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.menuCategory.update({
          where: { id: existing.id },
          data: { isActive: false },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "menu_category_deactivated",
            entityType: "menu_category",
            entityId: existing.id,
            detail: {
              oldValue: existing.isActive,
              newValue: false,
            },
          },
        });
        return updated;
      });
      return { category };
    },
  );

  app.post(
    "/manager/categories/:id/reactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid category id" });
      }

      const existing = await deps.prisma.menuCategory.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Category not found" });
      }

      const category = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.menuCategory.update({
          where: { id: existing.id },
          data: { isActive: true },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "menu_category_reactivated",
            entityType: "menu_category",
            entityId: existing.id,
            detail: {
              oldValue: existing.isActive,
              newValue: true,
            },
          },
        });
        return updated;
      });
      return { category };
    },
  );

  app.post(
    "/manager/items",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = itemCreateSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid menu item" });
      }
      if (!isPaise(body.data.pricePaise) || !isTaxRateBps(body.data.taxRateBps)) {
        return reply
          .code(400)
          .send({ error: "pricePaise and taxRateBps must be integers" });
      }

      const category = await deps.prisma.menuCategory.findFirst({
        where: { id: body.data.categoryId, outletId: user.outletId },
      });
      if (!category) {
        return reply.code(404).send({ error: "Category not found" });
      }
      if (!category.isActive) {
        return reply.code(409).send({ error: "Category is inactive" });
      }

      try {
        const item = await deps.prisma.menuItem.create({
          data: {
            outletId: user.outletId,
            categoryId: body.data.categoryId,
            name: body.data.name,
            pricePaise: body.data.pricePaise,
            taxRateBps: body.data.taxRateBps,
            kitchenStation: body.data.kitchenStation,
            isSoldOut: body.data.isSoldOut ?? false,
          },
        });
        const zonesOk = await replaceItemZones(
          deps,
          user.outletId,
          item.id,
          body.data.zoneIds,
        );
        if (!zonesOk) {
          await deps.prisma.menuItem.delete({ where: { id: item.id } });
          return reply.code(400).send({ error: "Invalid zone ids" });
        }
        return reply.code(201).send({ item });
      } catch {
        return reply.code(409).send({ error: "Menu item already exists" });
      }
    },
  );

  app.patch(
    "/manager/items/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = itemPatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid menu item update" });
      }
      if (
        (body.data.pricePaise !== undefined && !isPaise(body.data.pricePaise)) ||
        (body.data.taxRateBps !== undefined && !isTaxRateBps(body.data.taxRateBps))
      ) {
        return reply
          .code(400)
          .send({ error: "pricePaise and taxRateBps must be integers" });
      }

      const existing = await deps.prisma.menuItem.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Menu item not found" });
      }

      if (body.data.categoryId) {
        const category = await deps.prisma.menuCategory.findFirst({
          where: { id: body.data.categoryId, outletId: user.outletId },
        });
        if (!category) {
          return reply.code(404).send({ error: "Category not found" });
        }
        if (!category.isActive) {
          return reply.code(409).send({ error: "Category is inactive" });
        }
      }

      const item = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.menuItem.update({
          where: { id: existing.id },
          data: {
            name: body.data.name,
            categoryId: body.data.categoryId,
            pricePaise: body.data.pricePaise,
            taxRateBps: body.data.taxRateBps,
            kitchenStation: body.data.kitchenStation,
            isSoldOut: body.data.isSoldOut,
          },
        });

        if (
          body.data.pricePaise !== undefined &&
          body.data.pricePaise !== existing.pricePaise
        ) {
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "menu_price_changed",
              entityType: "menu_item",
              entityId: existing.id,
              detail: {
                field: "pricePaise",
                oldValue: existing.pricePaise,
                newValue: body.data.pricePaise,
              },
            },
          });
        }

        if (
          body.data.taxRateBps !== undefined &&
          body.data.taxRateBps !== existing.taxRateBps
        ) {
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "menu_tax_changed",
              entityType: "menu_item",
              entityId: existing.id,
              detail: {
                field: "taxRateBps",
                oldValue: existing.taxRateBps,
                newValue: body.data.taxRateBps,
              },
            },
          });
        }

        if (
          body.data.categoryId !== undefined &&
          body.data.categoryId !== existing.categoryId
        ) {
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "menu_item_category_changed",
              entityType: "menu_item",
              entityId: existing.id,
              detail: {
                oldValue: existing.categoryId,
                newValue: body.data.categoryId,
              },
            },
          });
        }

        return updated;
      });

      if (body.data.zoneIds) {
        const zonesOk = await replaceItemZones(
          deps,
          user.outletId,
          item.id,
          body.data.zoneIds,
        );
        if (!zonesOk) {
          return reply.code(400).send({ error: "Invalid zone ids" });
        }
      }

      return { item };
    },
  );

  app.post(
    "/manager/items/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid menu item id" });
      }

      const existing = await deps.prisma.menuItem.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Menu item not found" });
      }

      const item = await deps.prisma.menuItem.update({
        where: { id: existing.id },
        data: { isActive: false },
      });
      return { item };
    },
  );
}
