import type { FastifyInstance, FastifyReply } from "fastify";
import type { Order, OrderItem, Prisma } from "@pos/db";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { requireKotSender, requireOrderTaker } from "../plugins/auth.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { enqueueKotJobs } from "../print/enqueue.js";
import {
  OrderRuleError,
  assertEditable,
  assertTransition,
} from "../orders/state.js";
import { writeOutbox } from "../orders/outbox.js";
import { orderTotals } from "../orders/totals.js";
import { postRoomServiceOrder } from "../stays/folio.js";

const OCCUPIED_STATUSES = ["open", "kot_sent", "served", "billed"] as const;

const idParamsSchema = z.object({ id: z.string().uuid() });
const itemParamsSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
});

const createOrderSchema = z.object({
  id: z.string().uuid().optional(),
  zoneId: z.string().uuid(),
  tableId: z.string().uuid().optional(),
  roomId: z.string().uuid().optional(),
  guestName: z.string().trim().max(80).optional(),
});

const addItemSchema = z.object({
  menuItemId: z.string().uuid(),
  quantity: z.number().int().positive(),
  note: z.string().trim().max(200).optional(),
});

const patchItemSchema = z.object({
  quantity: z.number().int().min(0).optional(),
  note: z.string().trim().max(200).nullable().optional(),
  reason: z.string().trim().min(1).optional(),
  approverUserId: z.string().uuid().optional(),
  managerPin: z.string().optional(),
});

const voidSchema = z.object({
  reason: z.string().trim().min(1),
  ...approvalFields,
});

const reasonSchema = z.object({
  reason: z.string().trim().min(1).optional(),
  approverUserId: z.string().uuid().optional(),
  managerPin: z.string().optional(),
});

const transferSchema = z.object({
  tableId: z.string().uuid(),
});

const mergeSchema = z.object({
  sourceOrderId: z.string().uuid(),
});

const splitSchema = z.object({
  itemIds: z.array(z.string().uuid()).min(1),
});

const listQuerySchema = z.object({
  zoneId: z.string().uuid().optional(),
});

type Tx = Prisma.TransactionClient;
type OrderWithItems = Order & {
  items: OrderItem[];
  room?: { number: string } | null;
};

function actorOrThrow(user: AuthUser | null): AuthUser {
  if (!user) {
    throw new Error("Missing authenticated user");
  }
  return user;
}

async function requireOrdersRole(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireOrderTaker(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

function sendRuleError(reply: FastifyReply, error: unknown): boolean {
  if (error instanceof OrderRuleError || error instanceof ApprovalError) {
    void reply.code(error.statusCode).send({ error: error.message });
    return true;
  }
  return false;
}

function serializeOrder(order: OrderWithItems) {
  return {
    id: order.id,
    outletId: order.outletId,
    zoneId: order.zoneId,
    tableId: order.tableId,
    roomId: order.roomId,
    stayId: order.stayId,
    roomNumber: order.room?.number ?? null,
    openedByUserId: order.openedByUserId,
    orderNumber: order.orderNumber,
    guestName: order.guestName,
    status: order.status,
    items: order.items.map((item) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      taxRateBps: item.taxRateBps,
      batchNumber: item.batchNumber,
      sentToKitchen: item.sentToKitchen,
      note: item.note,
    })),
    totals: orderTotals(order.items),
  };
}

async function loadOrder(
  tx: Tx | AppDeps["prisma"],
  outletId: string,
  orderId: string,
): Promise<OrderWithItems> {
  const order = await tx.order.findFirst({
    where: { id: orderId, outletId },
    include: {
      items: { orderBy: { createdAt: "asc" } },
      room: { select: { number: true } },
    },
  });
  if (!order) {
    throw new OrderRuleError(404, "Order not found");
  }
  return order;
}

async function nextOrderNumber(tx: Tx, outletId: string): Promise<string> {
  const rows = await tx.order.findMany({
    where: { outletId },
    select: { orderNumber: true },
  });
  let max = 0;
  for (const row of rows) {
    const value = Number(row.orderNumber);
    if (Number.isInteger(value) && value > max) {
      max = value;
    }
  }
  return String(max + 1);
}

async function tableIsOccupied(
  tx: Tx,
  tableId: string,
  exceptOrderId?: string,
): Promise<boolean> {
  const existing = await tx.order.findFirst({
    where: {
      tableId,
      status: { in: [...OCCUPIED_STATUSES] },
      id: exceptOrderId ? { not: exceptOrderId } : undefined,
    },
    select: { id: true },
  });
  return existing !== null;
}

function nextBatchNumber(items: OrderItem[]): number {
  if (items.length === 0) {
    return 1;
  }
  const unsent = items.filter((item) => !item.sentToKitchen);
  if (unsent.length > 0) {
    return Math.max(...unsent.map((item) => item.batchNumber));
  }
  return Math.max(...items.map((item) => item.batchNumber)) + 1;
}

async function applyItemPatch(
  tx: Tx,
  user: AuthUser,
  current: OrderWithItems,
  item: OrderItem,
  body: {
    quantity?: number;
    note?: string | null;
    reason?: string;
  },
  nextQuantity: number,
): Promise<OrderWithItems> {
  const reducing = nextQuantity < item.quantity;
  if (item.sentToKitchen && nextQuantity > item.quantity) {
    await tx.orderItem.create({
      data: {
        outletId: user.outletId,
        orderId: current.id,
        menuItemId: item.menuItemId,
        itemName: item.itemName,
        quantity: nextQuantity - item.quantity,
        unitPricePaise: item.unitPricePaise,
        taxRateBps: item.taxRateBps,
        batchNumber: nextBatchNumber(current.items),
        sentToKitchen: false,
        note: body.note === undefined ? item.note : body.note,
      },
    });
  } else if (nextQuantity === 0) {
    if (item.sentToKitchen && body.reason) {
      await writeSentItemAudit(tx, user, item, body.reason, item.quantity, 0);
    }
    await tx.orderItem.delete({ where: { id: item.id } });
    await writeOutbox(tx, user.outletId, "order.item_removed", {
      orderId: current.id,
      itemId: item.id,
    });
    return loadOrder(tx, user.outletId, current.id);
  } else {
    await tx.orderItem.update({
      where: { id: item.id },
      data: {
        quantity: nextQuantity,
        note: body.note === undefined ? item.note : body.note,
      },
    });
    if (item.sentToKitchen && reducing && body.reason) {
      await writeSentItemAudit(
        tx,
        user,
        item,
        body.reason,
        item.quantity,
        nextQuantity,
      );
    }
  }

  await writeOutbox(tx, user.outletId, "order.item_changed", {
    orderId: current.id,
    itemId: item.id,
    quantity: nextQuantity,
  });

  return loadOrder(tx, user.outletId, current.id);
}

async function writeSentItemAudit(
  tx: Tx,
  user: AuthUser,
  item: OrderItem,
  reason: string,
  oldQuantity: number,
  newQuantity: number,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      outletId: user.outletId,
      actorUserId: user.id,
      action: "order_sent_item_changed",
      entityType: "order_item",
      entityId: item.id,
      detail: {
        orderId: item.orderId,
        reason,
        oldQuantity,
        newQuantity,
        changedAt: new Date().toISOString(),
      },
    },
  });
}

export async function registerOrderRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/orders",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const query = listQuerySchema.safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid zoneId" });
      }

      const orders = await deps.prisma.order.findMany({
        where: {
          outletId: user.outletId,
          zoneId: query.data.zoneId,
          status: { in: ["open", "kot_sent", "served"] },
        },
        include: {
          items: { orderBy: { createdAt: "asc" } },
          room: { select: { number: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return { orders: orders.map(serializeOrder) };
    },
  );

  app.post(
    "/orders",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = createOrderSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid order" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          if (body.data.id) {
            const existing = await tx.order.findFirst({
              where: { id: body.data.id, outletId: user.outletId },
              include: { items: true, room: { select: { number: true } } },
            });
            if (existing) {
              return existing;
            }
          }

          const zone = await tx.zone.findFirst({
            where: { id: body.data.zoneId, outletId: user.outletId },
          });
          if (!zone) {
            throw new OrderRuleError(404, "Zone not found");
          }

          const isStall = zone.code === "outdoor_stall";
          const isRooms = zone.code === "rooms";
          if (isStall && (body.data.tableId || body.data.roomId)) {
            throw new OrderRuleError(400, "Stall orders do not use a table");
          }
          if (isRooms) {
            if (!body.data.roomId || body.data.tableId) {
              throw new OrderRuleError(400, "Room is required");
            }
          } else if (!isStall && !body.data.tableId) {
            throw new OrderRuleError(400, "Table is required");
          }
          if (!isRooms && body.data.roomId) {
            throw new OrderRuleError(400, "Room is only used for room service");
          }

          let stayId: string | undefined;
          if (body.data.roomId) {
            const room = await tx.room.findFirst({
              where: {
                id: body.data.roomId,
                outletId: user.outletId,
                isActive: true,
              },
            });
            if (!room) {
              throw new OrderRuleError(404, "Room not found");
            }
            const stay = await tx.stay.findFirst({
              where: {
                outletId: user.outletId,
                roomId: room.id,
                status: "in_house",
              },
            });
            if (!stay || room.status !== "occupied") {
              throw new OrderRuleError(409, "Room has no in-house stay");
            }
            stayId = stay.id;
          }

          if (body.data.tableId) {
            const table = await tx.table.findFirst({
              where: {
                id: body.data.tableId,
                outletId: user.outletId,
                zoneId: zone.id,
              },
            });
            if (!table) {
              throw new OrderRuleError(404, "Table not found");
            }
            if (!table.isActive) {
              throw new OrderRuleError(409, "Table is inactive");
            }
            if (await tableIsOccupied(tx, table.id)) {
              throw new OrderRuleError(409, "Table is occupied");
            }
          }

          const created = await tx.order.create({
            data: {
              id: body.data.id,
              outletId: user.outletId,
              zoneId: zone.id,
              tableId: body.data.tableId,
              roomId: body.data.roomId,
              stayId,
              openedByUserId: user.id,
              orderNumber: await nextOrderNumber(tx, user.outletId),
              guestName: body.data.guestName,
              status: "open",
            },
            include: { items: true, room: { select: { number: true } } },
          });

          await writeOutbox(tx, user.outletId, "order.created", {
            orderId: created.id,
            orderNumber: created.orderNumber,
            zoneId: created.zoneId,
            tableId: created.tableId,
            openedByUserId: user.id,
          });

          return created;
        });

        return reply.code(201).send({ order: serializeOrder(order) });
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.get(
    "/orders/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid order id" });
      }
      try {
        const order = await loadOrder(deps.prisma, user.outletId, params.data.id);
        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.patch(
    "/orders/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = z
        .object({ guestName: z.string().trim().max(80) })
        .safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid order update" });
      }
      try {
        const order = await loadOrder(deps.prisma, user.outletId, params.data.id);
        if (order.status !== "open" && order.status !== "kot_sent" && order.status !== "served") {
          throw new OrderRuleError(409, "Order cannot be edited");
        }
        const updated = await deps.prisma.order.update({
          where: { id: order.id },
          data: { guestName: body.data.guestName || null },
          include: {
            items: { orderBy: { createdAt: "asc" } },
            room: { select: { number: true } },
          },
        });
        return { order: serializeOrder(updated) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/items",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = addItemSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid order item" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          assertEditable(current.status);

          const menuItem = await tx.menuItem.findFirst({
            where: { id: body.data.menuItemId, outletId: user.outletId },
            include: { zones: true, category: true },
          });
          if (!menuItem || !menuItem.isActive || !menuItem.category.isActive) {
            throw new OrderRuleError(409, "Item is not available");
          }
          if (menuItem.isSoldOut) {
            throw new OrderRuleError(409, "Item is sold out");
          }
          if (!menuItem.zones.some((zone) => zone.zoneId === current.zoneId)) {
            throw new OrderRuleError(409, "Item is not sold in this zone");
          }

          const note = body.data.note ?? null;
          const batchNumber = nextBatchNumber(current.items);
          const existing = current.items.find(
            (item) =>
              item.menuItemId === menuItem.id &&
              item.note === note &&
              !item.sentToKitchen &&
              item.batchNumber === batchNumber,
          );

          if (existing) {
            await tx.orderItem.update({
              where: { id: existing.id },
              data: { quantity: existing.quantity + body.data.quantity },
            });
          } else {
            await tx.orderItem.create({
              data: {
                outletId: user.outletId,
                orderId: current.id,
                menuItemId: menuItem.id,
                itemName: menuItem.name,
                quantity: body.data.quantity,
                unitPricePaise: menuItem.pricePaise,
                taxRateBps: menuItem.taxRateBps,
                batchNumber,
                sentToKitchen: false,
                note,
              },
            });
          }

          await writeOutbox(tx, user.outletId, "order.item_added", {
            orderId: current.id,
            menuItemId: menuItem.id,
            quantity: body.data.quantity,
          });

          return loadOrder(tx, user.outletId, current.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.patch(
    "/orders/:id/items/:itemId",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = itemParamsSchema.safeParse(request.params);
      const body = patchItemSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid order item update" });
      }

      try {
        const preview = await loadOrder(deps.prisma, user.outletId, params.data.id);
        const previewItem = preview.items.find(
          (row) => row.id === params.data.itemId,
        );
        const previewQty = body.data.quantity ?? previewItem?.quantity ?? 0;
        if (
          previewItem?.sentToKitchen &&
          previewQty < previewItem.quantity
        ) {
          if (!body.data.reason) {
            throw new OrderRuleError(400, "Reason is required");
          }
          if (!body.data.approverUserId || !body.data.managerPin) {
            throw new ApprovalError(403, "Manager approval required");
          }
          const approved = await verifyApproval(deps.prisma, deps.config, user, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "order_item_void",
          });
          const order = await deps.prisma.$transaction(async (tx) => {
            const current = await loadOrder(tx, user.outletId, params.data.id);
            assertEditable(current.status);
            const item = current.items.find((row) => row.id === params.data.itemId);
            if (!item) {
              throw new OrderRuleError(404, "Order item not found");
            }
            const nextQuantity = body.data.quantity ?? item.quantity;
            if (!item.sentToKitchen || nextQuantity >= item.quantity) {
              throw new OrderRuleError(409, "Order item changed");
            }
            await recordApproval(tx, user, approved, {
              approverUserId: body.data.approverUserId!,
              managerPin: body.data.managerPin!,
              action: "order_item_void",
              reason: body.data.reason!,
              entityType: "order_item",
              entityId: item.id,
              oldValues: { quantity: item.quantity },
              newValues: { quantity: nextQuantity },
            });
            return applyItemPatch(tx, user, current, item, body.data, nextQuantity);
          });
          return { order: serializeOrder(order) };
        }

        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          assertEditable(current.status);
          const item = current.items.find((row) => row.id === params.data.itemId);
          if (!item) {
            throw new OrderRuleError(404, "Order item not found");
          }

          const nextQuantity = body.data.quantity ?? item.quantity;
          const reducing = nextQuantity < item.quantity;
          if (item.sentToKitchen && reducing && !body.data.reason) {
            throw new OrderRuleError(400, "Reason is required");
          }
          if (item.sentToKitchen && reducing) {
            throw new ApprovalError(403, "Manager approval required");
          }

          return applyItemPatch(tx, user, current, item, body.data, nextQuantity);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.delete(
    "/orders/:id/items/:itemId",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = itemParamsSchema.safeParse(request.params);
      const body = reasonSchema.safeParse(request.body ?? {});
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid order item delete" });
      }

      try {
        const preview = await loadOrder(deps.prisma, user.outletId, params.data.id);
        const previewItem = preview.items.find(
          (row) => row.id === params.data.itemId,
        );
        if (previewItem?.sentToKitchen) {
          if (!body.data.reason) {
            throw new OrderRuleError(400, "Reason is required");
          }
          if (!body.data.approverUserId || !body.data.managerPin) {
            throw new ApprovalError(403, "Manager approval required");
          }
          const approved = await verifyApproval(deps.prisma, deps.config, user, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "order_item_void",
          });
          const order = await deps.prisma.$transaction(async (tx) => {
            const current = await loadOrder(tx, user.outletId, params.data.id);
            assertEditable(current.status);
            const item = current.items.find((row) => row.id === params.data.itemId);
            if (!item) {
              throw new OrderRuleError(404, "Order item not found");
            }
            if (!item.sentToKitchen) {
              throw new OrderRuleError(409, "Order item changed");
            }
            await recordApproval(tx, user, approved, {
              approverUserId: body.data.approverUserId!,
              managerPin: body.data.managerPin!,
              action: "order_item_void",
              reason: body.data.reason!,
              entityType: "order_item",
              entityId: item.id,
              oldValues: { quantity: item.quantity },
              newValues: { quantity: 0 },
            });
            await writeSentItemAudit(
              tx,
              user,
              item,
              body.data.reason!,
              item.quantity,
              0,
            );
            await tx.orderItem.delete({ where: { id: item.id } });
            await writeOutbox(tx, user.outletId, "order.item_removed", {
              orderId: current.id,
              itemId: item.id,
            });
            return loadOrder(tx, user.outletId, current.id);
          });
          return { order: serializeOrder(order) };
        }

        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          assertEditable(current.status);
          const item = current.items.find((row) => row.id === params.data.itemId);
          if (!item) {
            throw new OrderRuleError(404, "Order item not found");
          }
          if (item.sentToKitchen && !body.data.reason) {
            throw new OrderRuleError(400, "Reason is required");
          }
          if (item.sentToKitchen) {
            throw new ApprovalError(403, "Manager approval required");
          }
          await tx.orderItem.delete({ where: { id: item.id } });
          await writeOutbox(tx, user.outletId, "order.item_removed", {
            orderId: current.id,
            itemId: item.id,
          });
          return loadOrder(tx, user.outletId, current.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/send",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = request.authUser;
      if (!requireKotSender(actor) || !actor) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const user = actor;
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid order id" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          assertEditable(current.status);
          const unsent = current.items.filter((item) => !item.sentToKitchen);
          if (unsent.length === 0) {
            throw new OrderRuleError(409, "No new items to send");
          }
          if (current.status === "open") {
            assertTransition(current.status, "kot_sent");
            await tx.order.update({
              where: { id: current.id },
              data: { status: "kot_sent" },
            });
          }
          await tx.orderItem.updateMany({
            where: { id: { in: unsent.map((item) => item.id) } },
            data: { sentToKitchen: true },
          });

          const zone = await tx.zone.findUniqueOrThrow({
            where: { id: current.zoneId },
          });
          const table = current.tableId
            ? await tx.table.findUnique({ where: { id: current.tableId } })
            : null;
          const room = current.roomId
            ? await tx.room.findUnique({ where: { id: current.roomId } })
            : null;
          await enqueueKotJobs(tx, {
            outletId: user.outletId,
            orderId: current.id,
            orderNumber: current.orderNumber,
            tableOrToken: room
              ? `Room ${room.number}`
              : table
                ? `Table ${table.name}`
                : `Token ${current.orderNumber}`,
            staffName: user.name,
            zoneCode: zone.code,
            items: unsent.map((item) => ({
              quantity: item.quantity,
              itemName: item.itemName,
              note: item.note,
              menuItemId: item.menuItemId,
            })),
          });

          await writeOutbox(tx, user.outletId, "order.sent", {
            orderId: current.id,
            itemIds: unsent.map((item) => item.id),
            batchNumber: unsent[0]?.batchNumber ?? 1,
          });
          return loadOrder(tx, user.outletId, current.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/serve",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid order id" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          if (current.stayId && current.status === "served") {
            return current;
          }
          assertTransition(current.status, "served");
          await tx.order.update({
            where: { id: current.id },
            data: { status: "served" },
          });
          if (current.stayId) {
            const stay = await tx.stay.findFirst({
              where: { id: current.stayId, outletId: user.outletId },
            });
            if (!stay) {
              throw new OrderRuleError(404, "Stay not found");
            }
            const served = await loadOrder(tx, user.outletId, current.id);
            await postRoomServiceOrder(tx, stay, served);
            await writeOutbox(tx, user.outletId, "stay.folio_posted", {
              stayId: stay.id,
              orderId: current.id,
            });
          }
          await writeOutbox(tx, user.outletId, "order.served", {
            orderId: current.id,
          });
          return loadOrder(tx, user.outletId, current.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/cancel",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid order id" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          if (current.items.some((item) => item.sentToKitchen)) {
            throw new OrderRuleError(
              409,
              "Cannot cancel after items were sent to the kitchen",
            );
          }
          assertTransition(current.status, "cancelled");
          await tx.order.update({
            where: { id: current.id },
            data: { status: "cancelled" },
          });
          await writeOutbox(tx, user.outletId, "order.cancelled", {
            orderId: current.id,
          });
          return loadOrder(tx, user.outletId, current.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/void",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = voidSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid void" });
      }

      try {
        const current = await loadOrder(deps.prisma, user.outletId, params.data.id);
        if (!current.items.some((item) => item.sentToKitchen)) {
          throw new OrderRuleError(409, "Void is only for orders sent to the kitchen");
        }
        const approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "order_void",
        });

        const order = await deps.prisma.$transaction(async (tx) => {
          const latest = await loadOrder(tx, user.outletId, params.data.id);
          if (!latest.items.some((item) => item.sentToKitchen)) {
            throw new OrderRuleError(409, "Void is only for orders sent to the kitchen");
          }
          assertTransition(latest.status, "void");
          await recordApproval(tx, user, approved, {
            approverUserId: body.data.approverUserId,
            managerPin: body.data.managerPin,
            action: "order_void",
            reason: body.data.reason,
            entityType: "order",
            entityId: latest.id,
            oldValues: { status: latest.status },
            newValues: { status: "void" },
          });
          await tx.order.update({
            where: { id: latest.id },
            data: { status: "void" },
          });
          await writeOutbox(tx, user.outletId, "order.voided", {
            orderId: latest.id,
          });
          return loadOrder(tx, user.outletId, latest.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/transfer",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = transferSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid transfer" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          assertEditable(current.status);
          if (!current.tableId) {
            throw new OrderRuleError(409, "Stall orders cannot be transferred");
          }
          const table = await tx.table.findFirst({
            where: {
              id: body.data.tableId,
              outletId: user.outletId,
              zoneId: current.zoneId,
            },
          });
          if (!table) {
            throw new OrderRuleError(404, "Table not found");
          }
          if (!table.isActive) {
            throw new OrderRuleError(409, "Table is inactive");
          }
          if (await tableIsOccupied(tx, table.id, current.id)) {
            throw new OrderRuleError(409, "Table is occupied");
          }
          await tx.order.update({
            where: { id: current.id },
            data: { tableId: table.id },
          });
          await writeOutbox(tx, user.outletId, "order.transferred", {
            orderId: current.id,
            fromTableId: current.tableId,
            toTableId: table.id,
          });
          return loadOrder(tx, user.outletId, current.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/merge",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = mergeSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid merge" });
      }

      try {
        const order = await deps.prisma.$transaction(async (tx) => {
          const target = await loadOrder(tx, user.outletId, params.data.id);
          const source = await loadOrder(
            tx,
            user.outletId,
            body.data.sourceOrderId,
          );
          if (target.id === source.id) {
            throw new OrderRuleError(400, "Cannot merge an order into itself");
          }
          assertEditable(target.status);
          assertEditable(source.status);
          if (target.zoneId !== source.zoneId) {
            throw new OrderRuleError(409, "Orders must be in the same zone");
          }

          await tx.orderItem.updateMany({
            where: { orderId: source.id },
            data: { orderId: target.id },
          });
          await tx.order.update({
            where: { id: source.id },
            data: { status: "cancelled" },
          });
          await writeOutbox(tx, user.outletId, "order.merged", {
            targetOrderId: target.id,
            sourceOrderId: source.id,
          });
          return loadOrder(tx, user.outletId, target.id);
        });

        return { order: serializeOrder(order) };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );

  app.post(
    "/orders/:id/split",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireOrdersRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = splitSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid split" });
      }

      try {
        const result = await deps.prisma.$transaction(async (tx) => {
          const current = await loadOrder(tx, user.outletId, params.data.id);
          assertEditable(current.status);
          const selected = current.items.filter((item) =>
            body.data.itemIds.includes(item.id),
          );
          if (selected.length !== body.data.itemIds.length) {
            throw new OrderRuleError(404, "Order item not found");
          }
          if (selected.length === current.items.length) {
            throw new OrderRuleError(409, "Split must leave items on the original order");
          }

          const created = await tx.order.create({
            data: {
              outletId: user.outletId,
              zoneId: current.zoneId,
              tableId: current.tableId,
              openedByUserId: user.id,
              orderNumber: await nextOrderNumber(tx, user.outletId),
              status: current.status === "open" ? "open" : current.status,
            },
          });
          await tx.orderItem.updateMany({
            where: { id: { in: selected.map((item) => item.id) } },
            data: { orderId: created.id },
          });
          await writeOutbox(tx, user.outletId, "order.split", {
            sourceOrderId: current.id,
            newOrderId: created.id,
            itemIds: selected.map((item) => item.id),
          });

          return {
            order: await loadOrder(tx, user.outletId, current.id),
            newOrder: await loadOrder(tx, user.outletId, created.id),
          };
        });

        return {
          order: serializeOrder(result.order),
          newOrder: serializeOrder(result.newOrder),
        };
      } catch (error) {
        if (sendRuleError(reply, error)) {
          return;
        }
        throw error;
      }
    },
  );
}
