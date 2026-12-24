import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { requireShiftUser } from "../plugins/auth.js";
import { expectedCashPaise } from "../shifts/cash.js";
import { assertDayOpen } from "../day-end/closed.js";
import { OrderRuleError } from "../orders/state.js";

const openSchema = z.object({
  openingCashPaise: z.number().int().nonnegative(),
});

const closeSchema = z.object({
  countedCashPaise: z.number().int().nonnegative(),
});

const idParamsSchema = z.object({ id: z.string().uuid() });

async function requireShiftRole(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireShiftUser(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

function serializeShift(shift: {
  id: string;
  status: string;
  openingCashPaise: number;
  countedCashPaise: number | null;
  expectedCashPaise: number | null;
  differencePaise: number | null;
  openedAt: Date;
  closedAt: Date | null;
}) {
  return {
    id: shift.id,
    status: shift.status,
    openingCashPaise: shift.openingCashPaise,
    countedCashPaise: shift.countedCashPaise,
    expectedCashPaise: shift.expectedCashPaise,
    differencePaise: shift.differencePaise,
    openedAt: shift.openedAt.toISOString(),
    closedAt: shift.closedAt?.toISOString() ?? null,
  };
}

export async function registerShiftRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/shifts/current",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireShiftRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const shift = await deps.prisma.shift.findFirst({
        where: {
          outletId: user.outletId,
          cashierUserId: user.id,
          status: "open",
        },
      });
      if (!shift) {
        return { shift: null };
      }
      const expected = await expectedCashPaise(
        deps.prisma,
        shift.id,
        shift.openingCashPaise,
      );
      return {
        shift: {
          ...serializeShift(shift),
          expectedCashPaise: expected,
        },
      };
    },
  );

  app.post(
    "/shifts/open",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireShiftRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = openSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid opening cash" });
      }

      try {
        await assertDayOpen(deps.prisma, user.outletId);
        const existing = await deps.prisma.shift.findFirst({
          where: {
            outletId: user.outletId,
            cashierUserId: user.id,
            status: "open",
          },
        });
        if (existing) {
          return reply.code(409).send({ error: "A shift is already open" });
        }
        const shift = await deps.prisma.shift.create({
          data: {
            outletId: user.outletId,
            cashierUserId: user.id,
            openingCashPaise: body.data.openingCashPaise,
          },
        });
        return reply.code(201).send({ shift: serializeShift(shift) });
      } catch (error) {
        if (error instanceof OrderRuleError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post(
    "/shifts/:id/close",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await requireShiftRole(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = closeSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid shift close" });
      }

      const shift = await deps.prisma.shift.findFirst({
        where: {
          id: params.data.id,
          outletId: user.outletId,
          cashierUserId: user.id,
        },
      });
      if (!shift) {
        return reply.code(404).send({ error: "Shift not found" });
      }
      if (shift.status !== "open") {
        return reply.code(409).send({ error: "Shift is already closed" });
      }

      const expected = await expectedCashPaise(
        deps.prisma,
        shift.id,
        shift.openingCashPaise,
      );
      const differencePaise = body.data.countedCashPaise - expected;
      const closed = await deps.prisma.shift.update({
        where: { id: shift.id },
        data: {
          status: "closed",
          countedCashPaise: body.data.countedCashPaise,
          expectedCashPaise: expected,
          differencePaise,
          closedAt: new Date(),
        },
      });
      return { shift: serializeShift(closed) };
    },
  );
}
