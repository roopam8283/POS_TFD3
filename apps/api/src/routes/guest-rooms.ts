import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { recordPinFailure } from "../auth/lockout.js";
import { isValidPin, verifyPin } from "../auth/pin.js";
import { requireGuestView, requireManager } from "../plugins/auth.js";
import {
  availabilityBadge,
  countFreeTonight,
  tariffRangePaise,
} from "../rooms/availability.js";

const unlockSchema = z.object({
  pin: z.string(),
});

const guestSettingsSchema = z.object({
  guestShowPrice: z.boolean().optional(),
  guestShowAvailability: z.boolean().optional(),
  guestShowCount: z.boolean().optional(),
  guestShowRoomNumbers: z.boolean().optional(),
  guestPricesIncludeTax: z.boolean().optional(),
  guestPhone: z
    .string()
    .trim()
    .regex(/^$|^\d{10}$/)
    .optional(),
  guestNotice: z.string().trim().max(200).optional(),
  guestIdleMinutes: z.number().int().min(1).max(120).optional(),
});

function serializeGuestSettings(outlet: {
  guestShowPrice: boolean;
  guestShowAvailability: boolean;
  guestShowCount: boolean;
  guestShowRoomNumbers: boolean;
  guestPricesIncludeTax: boolean;
  guestPhone: string;
  guestNotice: string;
  guestIdleMinutes: number;
}) {
  return {
    guestShowPrice: outlet.guestShowPrice,
    guestShowAvailability: outlet.guestShowAvailability,
    guestShowCount: outlet.guestShowCount,
    guestShowRoomNumbers: outlet.guestShowRoomNumbers,
    guestPricesIncludeTax: outlet.guestPricesIncludeTax,
    guestPhone: outlet.guestPhone,
    guestNotice: outlet.guestNotice,
    guestIdleMinutes: outlet.guestIdleMinutes,
  };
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

function requireOwner(
  user: AuthUser | null,
  reply: FastifyReply,
): AuthUser | null {
  if (!user || user.role !== "owner") {
    void reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

export async function registerGuestRoomRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/guest-rooms",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!user || !requireGuestView(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }

      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      const roomTypes = await deps.prisma.roomType.findMany({
        where: { outletId: user.outletId },
        orderBy: { name: "asc" },
        include: {
          rooms: {
            include: {
              stays: {
                where: { status: "in_house" },
                select: { id: true },
                take: 1,
              },
            },
          },
          photos: {
            where: { isActive: true },
            orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }],
          },
        },
      });

      const roomTypesView = roomTypes.map((roomType) => {
        const activeRooms = roomType.rooms.filter((room) => room.isActive);
        const freeCount = countFreeTonight(
          roomType.rooms.map((room) => ({
            isActive: room.isActive,
            status: room.status,
            hasActiveStay: room.stays.length > 0,
          })),
        );
        const range = tariffRangePaise(activeRooms.map((room) => room.tariffPaise));
        const photos = roomType.photos.map((photo) => ({
          id: photo.id,
          caption: photo.caption,
          isCover: photo.isCover,
        }));

        return {
          id: roomType.id,
          name: roomType.name,
          description: roomType.description,
          amenities: roomType.amenities,
          maxGuests: roomType.maxGuests,
          price:
            outlet.guestShowPrice && range
              ? {
                  minPaise: range.minPaise,
                  maxPaise: range.maxPaise,
                  includesTax: outlet.guestPricesIncludeTax,
                }
              : null,
          availability: outlet.guestShowAvailability
            ? {
                badge: availabilityBadge(freeCount),
                freeCount: outlet.guestShowCount ? freeCount : null,
              }
            : null,
          roomNumbers: outlet.guestShowRoomNumbers
            ? activeRooms.map((room) => room.number)
            : [],
          photos,
        };
      });

      return {
        settings: serializeGuestSettings(outlet),
        roomTypes: roomTypesView,
      };
    },
  );

  app.post(
    "/guest-mode/unlock",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!user || !requireGuestView(user)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const body = unlockSchema.safeParse(request.body);
      if (!body.success || !isValidPin(body.data.pin)) {
        return reply.code(400).send({ error: "PIN must be at least 4 digits" });
      }

      const staff = await deps.prisma.user.findFirst({
        where: { id: user.id, outletId: user.outletId, isActive: true },
      });
      if (!staff) {
        return reply.code(401).send({ error: "Unauthorized" });
      }

      const now = new Date();
      if (staff.lockedUntil && staff.lockedUntil.getTime() > now.getTime()) {
        return reply.code(423).send({ error: "Account locked" });
      }

      const pinOk = await verifyPin(body.data.pin, staff.pinHash);
      if (!pinOk) {
        const failure = await recordPinFailure(
          deps.prisma,
          staff.id,
          deps.config.pinLockoutAttempts,
          deps.config.pinLockoutMinutes,
          now,
        );
        await deps.prisma.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "guest_mode_unlock_failed",
            entityType: "user",
            entityId: user.id,
            detail: { reason: "invalid_pin" },
          },
        });
        if (failure.locked) {
          return reply.code(423).send({ error: "Account locked" });
        }
        return reply.code(401).send({ error: "Invalid PIN" });
      }

      await deps.prisma.user.update({
        where: { id: staff.id },
        data: { failedPinAttempts: 0, lockedUntil: null },
      });
      return { ok: true };
    },
  );

  app.get(
    "/manager/guest-view-settings",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      return { settings: serializeGuestSettings(outlet) };
    },
  );

  app.patch(
    "/owner/guest-view-settings",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = guestSettingsSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid guest view settings" });
      }

      const existing = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      const outlet = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.outlet.update({
          where: { id: user.outletId },
          data: body.data,
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "guest_view_settings_updated",
            entityType: "outlet",
            entityId: user.outletId,
            detail: {
              oldValue: serializeGuestSettings(existing),
              newValue: serializeGuestSettings(updated),
            },
          },
        });
        return updated;
      });
      return { settings: serializeGuestSettings(outlet) };
    },
  );
}
