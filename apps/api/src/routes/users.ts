import type { FastifyInstance, FastifyReply } from "fastify";
import type { Prisma, UserRole } from "@pos/db";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
  type ApprovalInput,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { hashPin, isAcceptableNewPin, NEW_PIN_ERROR } from "../auth/pin.js";
import { revokeUserSessions } from "../auth/session.js";
import { requireManager } from "../plugins/auth.js";

const STAFF_ROLES = [
  "owner",
  "manager",
  "cashier",
  "waiter",
  "kitchen",
  "front_desk",
] as const;

const ROLE_PREFIX: Record<(typeof STAFF_ROLES)[number], string> = {
  owner: "OWN",
  manager: "MGR",
  cashier: "CSH",
  waiter: "WTR",
  kitchen: "KIT",
  front_desk: "FDK",
};

const pinBodySchema = z.object({
  pin: z.string(),
});

const idParamsSchema = z.object({
  id: z.string().uuid(),
});

const ownerApprovalSchema = z.object({
  ...approvalFields,
});

const ownerPinSchema = z.object({
  pin: z.string(),
  ...approvalFields,
});

const ownerCreateSchema = z.object({
  name: z.string().trim().min(1),
  role: z.enum(STAFF_ROLES),
  pin: z.string(),
  ...approvalFields,
});

type StaffRow = {
  id: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  staffCode: string;
};

function publicStaff(user: StaffRow): StaffRow {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    staffCode: user.staffCode,
  };
}

function requireOwner(
  actor: AuthUser | null,
  reply: FastifyReply,
): AuthUser | null {
  if (!actor || actor.role !== "owner") {
    void reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return actor;
}

async function nextStaffCode(
  prisma: AppDeps["prisma"],
  outletId: string,
  role: (typeof STAFF_ROLES)[number],
): Promise<string> {
  const prefix = ROLE_PREFIX[role];
  const users = await prisma.user.findMany({
    where: { outletId, staffCode: { startsWith: prefix } },
    select: { staffCode: true },
  });
  let max = 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  for (const user of users) {
    const match = user.staffCode.match(pattern);
    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

async function lastActiveOwnerBlocked(
  prisma: AppDeps["prisma"] | Prisma.TransactionClient,
  outletId: string,
  user: { role: UserRole; isActive: boolean },
): Promise<boolean> {
  if (user.role !== "owner" || !user.isActive) {
    return false;
  }
  const activeOwners = await prisma.user.count({
    where: { outletId, role: "owner", isActive: true },
  });
  return activeOwners <= 1;
}

export async function registerUserRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  async function approveOwnerAction(
    actor: AuthUser,
    approval: { approverUserId: string; managerPin: string },
    input: Omit<ApprovalInput, "approverUserId" | "managerPin">,
    reply: FastifyReply,
  ) {
    if (approval.approverUserId !== actor.id) {
      await reply.code(403).send({ error: "Owner PIN required" });
      return null;
    }
    try {
      return await verifyApproval(deps.prisma, deps.config, actor, {
        approverUserId: approval.approverUserId,
        managerPin: approval.managerPin,
        action: input.action,
      });
    } catch (error) {
      if (error instanceof ApprovalError) {
        await reply.code(error.statusCode).send({ error: error.message });
        return null;
      }
      throw error;
    }
  }

  app.post(
    "/users/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = request.authUser;
      if (!requireManager(actor) || !actor) {
        return reply.code(403).send({ error: "Forbidden" });
      }

      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid user id" });
      }

      const user = await deps.prisma.user.findFirst({
        where: { id: params.data.id, outletId: actor.outletId },
      });
      if (!user) {
        return reply.code(404).send({ error: "User not found" });
      }
      if (user.role === "owner" && actor.role !== "owner") {
        return reply.code(403).send({ error: "Forbidden" });
      }
      if (await lastActiveOwnerBlocked(deps.prisma, actor.outletId, user)) {
        return reply.code(409).send({ error: "Cannot deactivate the last owner" });
      }

      await deps.prisma.user.update({
        where: { id: user.id },
        data: { isActive: false },
      });
      await revokeUserSessions(deps.prisma, user.id);

      return { ok: true };
    },
  );

  app.post(
    "/users/:id/pin",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = request.authUser;
      if (!requireManager(actor) || !actor) {
        return reply.code(403).send({ error: "Forbidden" });
      }

      const params = idParamsSchema.safeParse(request.params);
      const body = pinBodySchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid PIN reset request" });
      }
      if (!isAcceptableNewPin(body.data.pin)) {
        return reply.code(400).send({ error: NEW_PIN_ERROR });
      }

      const user = await deps.prisma.user.findFirst({
        where: { id: params.data.id, outletId: actor.outletId },
      });
      if (!user) {
        return reply.code(404).send({ error: "User not found" });
      }
      if (user.role === "owner" && actor.role !== "owner") {
        return reply.code(403).send({ error: "Forbidden" });
      }
      if (
        user.role === "manager" &&
        user.id !== actor.id &&
        actor.role !== "owner"
      ) {
        return reply.code(403).send({ error: "Forbidden" });
      }

      await deps.prisma.user.update({
        where: { id: user.id },
        data: {
          pinHash: await hashPin(body.data.pin),
          failedPinAttempts: 0,
          lockedUntil: null,
        },
      });
      await revokeUserSessions(deps.prisma, user.id);

      return { ok: true };
    },
  );

  app.get(
    "/owner/staff",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = requireOwner(request.authUser, reply);
      if (!actor) {
        return;
      }

      const staff = await deps.prisma.user.findMany({
        where: { outletId: actor.outletId },
        select: {
          id: true,
          name: true,
          role: true,
          isActive: true,
          staffCode: true,
        },
        orderBy: { name: "asc" },
      });
      return { staff: staff.map(publicStaff) };
    },
  );

  app.post(
    "/owner/staff",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = requireOwner(request.authUser, reply);
      if (!actor) {
        return;
      }
      const body = ownerCreateSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid staff member" });
      }
      if (!isAcceptableNewPin(body.data.pin)) {
        return reply.code(400).send({ error: NEW_PIN_ERROR });
      }

      const approved = await approveOwnerAction(
        actor,
        body.data,
        {
          action: "staff_create",
          reason: "Owner added staff",
          entityType: "user",
          oldValues: {},
          newValues: {
            name: body.data.name,
            role: body.data.role,
            isActive: true,
          },
        },
        reply,
      );
      if (!approved) {
        return;
      }

      const staffCode = await nextStaffCode(
        deps.prisma,
        actor.outletId,
        body.data.role,
      );
      const pinHash = await hashPin(body.data.pin);

      const created = await deps.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            outletId: actor.outletId,
            name: body.data.name,
            staffCode,
            role: body.data.role,
            pinHash,
          },
        });
        await recordApproval(tx, actor, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "staff_create",
          reason: "Owner added staff",
          entityType: "user",
          entityId: user.id,
          oldValues: {},
          newValues: {
            name: user.name,
            role: user.role,
            isActive: user.isActive,
            staffCode: user.staffCode,
          },
        });
        return user;
      });

      return reply.code(201).send({ user: publicStaff(created) });
    },
  );

  app.post(
    "/owner/staff/:id/pin",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = requireOwner(request.authUser, reply);
      if (!actor) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = ownerPinSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid PIN reset request" });
      }
      if (!isAcceptableNewPin(body.data.pin)) {
        return reply.code(400).send({ error: NEW_PIN_ERROR });
      }

      const user = await deps.prisma.user.findFirst({
        where: { id: params.data.id, outletId: actor.outletId },
      });
      if (!user) {
        return reply.code(404).send({ error: "User not found" });
      }

      const approved = await approveOwnerAction(
        actor,
        body.data,
        {
          action: "staff_pin_reset",
          reason: "Owner reset staff PIN",
          entityType: "user",
          entityId: user.id,
          oldValues: { role: user.role, isActive: user.isActive },
          newValues: { role: user.role, isActive: user.isActive },
        },
        reply,
      );
      if (!approved) {
        return;
      }

      const pinHash = await hashPin(body.data.pin);
      await deps.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            pinHash,
            failedPinAttempts: 0,
            lockedUntil: null,
          },
        });
        await revokeUserSessions(tx, user.id);
        await recordApproval(tx, actor, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "staff_pin_reset",
          reason: "Owner reset staff PIN",
          entityType: "user",
          entityId: user.id,
          oldValues: { role: user.role, isActive: user.isActive },
          newValues: { role: user.role, isActive: user.isActive },
        });
      });

      return { ok: true };
    },
  );

  app.post(
    "/owner/staff/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = requireOwner(request.authUser, reply);
      if (!actor) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = ownerApprovalSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid deactivate request" });
      }

      const user = await deps.prisma.user.findFirst({
        where: { id: params.data.id, outletId: actor.outletId },
      });
      if (!user) {
        return reply.code(404).send({ error: "User not found" });
      }
      if (await lastActiveOwnerBlocked(deps.prisma, actor.outletId, user)) {
        return reply.code(409).send({ error: "Cannot deactivate the last owner" });
      }

      const approved = await approveOwnerAction(
        actor,
        body.data,
        {
          action: "staff_deactivate",
          reason: "Owner deactivated staff",
          entityType: "user",
          entityId: user.id,
          oldValues: { role: user.role, isActive: user.isActive },
          newValues: { role: user.role, isActive: false },
        },
        reply,
      );
      if (!approved) {
        return;
      }

      await deps.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { isActive: false },
        });
        await revokeUserSessions(tx, user.id);
        await recordApproval(tx, actor, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "staff_deactivate",
          reason: "Owner deactivated staff",
          entityType: "user",
          entityId: user.id,
          oldValues: { role: user.role, isActive: user.isActive },
          newValues: { role: user.role, isActive: false },
        });
      });

      return { ok: true };
    },
  );

  app.post(
    "/owner/staff/:id/reactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const actor = requireOwner(request.authUser, reply);
      if (!actor) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = ownerApprovalSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid reactivate request" });
      }

      const user = await deps.prisma.user.findFirst({
        where: { id: params.data.id, outletId: actor.outletId },
      });
      if (!user) {
        return reply.code(404).send({ error: "User not found" });
      }

      const approved = await approveOwnerAction(
        actor,
        body.data,
        {
          action: "staff_reactivate",
          reason: "Owner reactivated staff",
          entityType: "user",
          entityId: user.id,
          oldValues: { role: user.role, isActive: user.isActive },
          newValues: { role: user.role, isActive: true },
        },
        reply,
      );
      if (!approved) {
        return;
      }

      await deps.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { isActive: true },
        });
        await recordApproval(tx, actor, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "staff_reactivate",
          reason: "Owner reactivated staff",
          entityType: "user",
          entityId: user.id,
          oldValues: { role: user.role, isActive: user.isActive },
          newValues: { role: user.role, isActive: true },
        });
      });

      return { ok: true };
    },
  );
}
