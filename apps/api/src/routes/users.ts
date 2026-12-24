import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../types.js";
import { hashPin, isValidPin } from "../auth/pin.js";
import { revokeUserSessions } from "../auth/session.js";
import { requireManager } from "../plugins/auth.js";

const pinBodySchema = z.object({
  pin: z.string(),
});

const idParamsSchema = z.object({
  id: z.string().uuid(),
});

export async function registerUserRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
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
      if (user.role === "owner" && user.isActive) {
        const activeOwners = await deps.prisma.user.count({
          where: { outletId: actor.outletId, role: "owner", isActive: true },
        });
        if (activeOwners <= 1) {
          return reply.code(409).send({ error: "Cannot deactivate the last owner" });
        }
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
      if (!isValidPin(body.data.pin)) {
        return reply.code(400).send({ error: "PIN must be at least 4 digits" });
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
}
