import type { FastifyInstance, FastifyReply } from "fastify";
import type { RoomStatus } from "@pos/db";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { isPaise, isTaxRateBps } from "../money.js";
import { requireManager, requireOrderTaker } from "../plugins/auth.js";

const ROOM_STATUSES = [
  "vacant",
  "occupied",
  "cleaning",
  "out_of_service",
] as const;

const idParamsSchema = z.object({ id: z.string().uuid() });

const amenitySchema = z.string().trim().min(1).max(40);

const roomTypeCreateSchema = z.object({
  name: z.string().trim().min(1),
  taxRateBps: z.number(),
  hsnSac: z.string().trim().max(16).optional(),
  description: z.string().trim().max(500).optional(),
  amenities: z.array(amenitySchema).max(20).optional(),
  maxGuests: z.number().int().positive().max(20).optional(),
});

const roomTypePatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  taxRateBps: z.number().optional(),
  hsnSac: z.string().trim().max(16).optional(),
  description: z.string().trim().max(500).optional(),
  amenities: z.array(amenitySchema).max(20).optional(),
  maxGuests: z.number().int().positive().max(20).optional(),
});

const roomCreateSchema = z.object({
  number: z.string().trim().min(1),
  floor: z.string().trim().min(1),
  roomTypeId: z.string().uuid(),
  bedCount: z.number().int().positive(),
  tariffPaise: z.number(),
  status: z.enum(ROOM_STATUSES).optional(),
});

const roomPatchSchema = z.object({
  number: z.string().trim().min(1).optional(),
  floor: z.string().trim().min(1).optional(),
  roomTypeId: z.string().uuid().optional(),
  bedCount: z.number().int().positive().optional(),
  tariffPaise: z.number().optional(),
  status: z.enum(ROOM_STATUSES).optional(),
});

const roomStatusSchema = z.object({
  status: z.enum(ROOM_STATUSES),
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

function canViewRooms(user: AuthUser): boolean {
  return (
    requireManager(user) ||
    user.role === "front_desk" ||
    requireOrderTaker(user)
  );
}

function canChangeRoomStatus(user: AuthUser): boolean {
  return requireManager(user) || user.role === "front_desk";
}

function serializeRoomType(roomType: {
  id: string;
  name: string;
  taxRateBps: number;
  hsnSac: string;
  description: string;
  amenities: string[];
  maxGuests: number;
}) {
  return {
    id: roomType.id,
    name: roomType.name,
    taxRateBps: roomType.taxRateBps,
    hsnSac: roomType.hsnSac,
    description: roomType.description,
    amenities: roomType.amenities,
    maxGuests: roomType.maxGuests,
  };
}

function serializeRoom(room: {
  id: string;
  roomTypeId: string;
  number: string;
  floor: string;
  bedCount: number;
  tariffPaise: number;
  taxRateBps: number;
  status: RoomStatus;
  isActive: boolean;
  roomType?: { name: string };
  stays?: Array<{
    id: string;
    guestName: string;
    expectedCheckOutDate: string;
  }>;
}) {
  const stay = room.stays?.[0] ?? null;
  return {
    id: room.id,
    roomTypeId: room.roomTypeId,
    roomTypeName: room.roomType?.name ?? null,
    number: room.number,
    floor: room.floor,
    bedCount: room.bedCount,
    tariffPaise: room.tariffPaise,
    taxRateBps: room.taxRateBps,
    status: room.status,
    isActive: room.isActive,
    stayId: stay?.id ?? null,
    guestName: stay?.guestName ?? null,
    expectedCheckOutDate: stay?.expectedCheckOutDate ?? null,
  };
}

const stayInclude = {
  roomType: { select: { name: true } },
  stays: {
    where: { status: "in_house" as const },
    select: { id: true, guestName: true, expectedCheckOutDate: true },
    take: 1,
  },
};

function isFrontDeskStatusChange(from: RoomStatus, to: RoomStatus): boolean {
  return (
    (from === "vacant" && to === "cleaning") ||
    (from === "cleaning" && to === "vacant")
  );
}

export async function registerRoomRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/manager/room-types",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const roomTypes = await deps.prisma.roomType.findMany({
        where: { outletId: user.outletId },
        orderBy: { name: "asc" },
      });
      return { roomTypes: roomTypes.map(serializeRoomType) };
    },
  );

  app.post(
    "/manager/room-types",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = roomTypeCreateSchema.safeParse(request.body);
      if (!body.success || !isTaxRateBps(body.data.taxRateBps)) {
        return reply.code(400).send({ error: "Invalid room type" });
      }

      try {
        const roomType = await deps.prisma.$transaction(async (tx) => {
          const created = await tx.roomType.create({
            data: {
              outletId: user.outletId,
              name: body.data.name,
              taxRateBps: body.data.taxRateBps,
              hsnSac: body.data.hsnSac ?? "",
              description: body.data.description ?? "",
              amenities: body.data.amenities ?? [],
              maxGuests: body.data.maxGuests ?? 2,
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "room_type_created",
              entityType: "room_type",
              entityId: created.id,
              detail: serializeRoomType(created),
            },
          });
          return created;
        });
        return reply.code(201).send({ roomType: serializeRoomType(roomType) });
      } catch {
        return reply.code(409).send({ error: "Room type already exists" });
      }
    },
  );

  app.patch(
    "/manager/room-types/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = roomTypePatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid room type update" });
      }
      if (
        body.data.taxRateBps !== undefined &&
        !isTaxRateBps(body.data.taxRateBps)
      ) {
        return reply.code(400).send({ error: "Invalid room type update" });
      }

      const existing = await deps.prisma.roomType.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Room type not found" });
      }

      try {
        const roomType = await deps.prisma.$transaction(async (tx) => {
          const updated = await tx.roomType.update({
            where: { id: existing.id },
            data: body.data,
          });
          if (
            body.data.taxRateBps !== undefined &&
            body.data.taxRateBps !== existing.taxRateBps
          ) {
            await tx.room.updateMany({
              where: { outletId: user.outletId, roomTypeId: existing.id },
              data: { taxRateBps: body.data.taxRateBps },
            });
          }
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "room_type_updated",
              entityType: "room_type",
              entityId: existing.id,
              detail: {
                oldValue: serializeRoomType(existing),
                newValue: serializeRoomType(updated),
              },
            },
          });
          return updated;
        });
        return { roomType: serializeRoomType(roomType) };
      } catch {
        return reply.code(409).send({ error: "Room type already exists" });
      }
    },
  );

  app.get(
    "/manager/rooms",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const rooms = await deps.prisma.room.findMany({
        where: { outletId: user.outletId },
        include: stayInclude,
        orderBy: { number: "asc" },
      });
      return { rooms: rooms.map(serializeRoom) };
    },
  );

  app.get(
    "/rooms",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!canViewRooms(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const rooms = await deps.prisma.room.findMany({
        where: { outletId: user.outletId, isActive: true },
        include: stayInclude,
        orderBy: { number: "asc" },
      });
      return { rooms: rooms.map(serializeRoom) };
    },
  );

  app.post(
    "/manager/rooms",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = roomCreateSchema.safeParse(request.body);
      if (!body.success || !isPaise(body.data.tariffPaise)) {
        return reply.code(400).send({ error: "Invalid room" });
      }

      const roomType = await deps.prisma.roomType.findFirst({
        where: { id: body.data.roomTypeId, outletId: user.outletId },
      });
      if (!roomType) {
        return reply.code(404).send({ error: "Room type not found" });
      }

      try {
        const room = await deps.prisma.$transaction(async (tx) => {
          const created = await tx.room.create({
            data: {
              outletId: user.outletId,
              roomTypeId: roomType.id,
              number: body.data.number,
              floor: body.data.floor,
              bedCount: body.data.bedCount,
              tariffPaise: body.data.tariffPaise,
              taxRateBps: roomType.taxRateBps,
              status: body.data.status ?? "vacant",
            },
            include: { roomType: { select: { name: true } } },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "room_created",
              entityType: "room",
              entityId: created.id,
              detail: serializeRoom(created),
            },
          });
          return created;
        });
        return reply.code(201).send({ room: serializeRoom(room) });
      } catch {
        return reply.code(409).send({ error: "Room already exists" });
      }
    },
  );

  app.patch(
    "/manager/rooms/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = roomPatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid room update" });
      }
      if (
        body.data.tariffPaise !== undefined &&
        !isPaise(body.data.tariffPaise)
      ) {
        return reply.code(400).send({ error: "Invalid room update" });
      }

      const existing = await deps.prisma.room.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
        include: { roomType: { select: { name: true } } },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Room not found" });
      }

      let taxRateBps = existing.taxRateBps;
      if (body.data.roomTypeId) {
        const roomType = await deps.prisma.roomType.findFirst({
          where: { id: body.data.roomTypeId, outletId: user.outletId },
        });
        if (!roomType) {
          return reply.code(404).send({ error: "Room type not found" });
        }
        taxRateBps = roomType.taxRateBps;
      }

      try {
        const room = await deps.prisma.$transaction(async (tx) => {
          const updated = await tx.room.update({
            where: { id: existing.id },
            data: { ...body.data, taxRateBps },
            include: { roomType: { select: { name: true } } },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "room_updated",
              entityType: "room",
              entityId: existing.id,
              detail: {
                oldValue: serializeRoom(existing),
                newValue: serializeRoom(updated),
              },
            },
          });
          return updated;
        });
        return { room: serializeRoom(room) };
      } catch {
        return reply.code(409).send({ error: "Room already exists" });
      }
    },
  );

  app.post(
    "/manager/rooms/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid room id" });
      }

      const existing = await deps.prisma.room.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
        include: { roomType: { select: { name: true } } },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Room not found" });
      }
      const activeStay = await deps.prisma.stay.findFirst({
        where: { roomId: existing.id, status: "in_house" },
      });
      if (existing.status === "occupied" || activeStay) {
        return reply
          .code(409)
          .send({ error: "Cannot deactivate an occupied room" });
      }

      const room = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.room.update({
          where: { id: existing.id },
          data: { isActive: false },
          include: { roomType: { select: { name: true } } },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_deactivated",
            entityType: "room",
            entityId: existing.id,
            detail: { oldValue: existing.isActive, newValue: false },
          },
        });
        return updated;
      });
      return { room: serializeRoom(room) };
    },
  );

  app.post(
    "/manager/rooms/:id/reactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid room id" });
      }

      const existing = await deps.prisma.room.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Room not found" });
      }

      const room = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.room.update({
          where: { id: existing.id },
          data: { isActive: true },
          include: { roomType: { select: { name: true } } },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_reactivated",
            entityType: "room",
            entityId: existing.id,
            detail: { oldValue: existing.isActive, newValue: true },
          },
        });
        return updated;
      });
      return { room: serializeRoom(room) };
    },
  );

  app.post(
    "/rooms/:id/status",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = actorOrThrow(request.authUser);
      if (!canChangeRoomStatus(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = roomStatusSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid room status" });
      }

      const existing = await deps.prisma.room.findFirst({
        where: { id: params.data.id, outletId: user.outletId, isActive: true },
        include: { roomType: { select: { name: true } } },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Room not found" });
      }

      if (body.data.status === "occupied") {
        return reply.code(409).send({
          error: "Check in a guest to occupy a room",
        });
      }

      if (
        user.role === "front_desk" &&
        !isFrontDeskStatusChange(existing.status, body.data.status)
      ) {
        return reply.code(403).send({
          error: "Front desk can only switch a room between vacant and cleaning",
        });
      }

      const room = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.room.update({
          where: { id: existing.id },
          data: { status: body.data.status },
          include: { roomType: { select: { name: true } } },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_status_changed",
            entityType: "room",
            entityId: existing.id,
            detail: { oldValue: existing.status, newValue: updated.status },
          },
        });
        return updated;
      });
      return { room: serializeRoom(room) };
    },
  );
}
