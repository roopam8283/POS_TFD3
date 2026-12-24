import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../types.js";
import { recordPinFailure } from "../auth/lockout.js";
import { isValidPin, verifyPin } from "../auth/pin.js";
import {
  createSessionToken,
  hashSessionToken,
  readBearerToken,
  sessionExpiryDate,
} from "../auth/session.js";

const loginBodySchema = z.object({
  userId: z.string().uuid(),
  pin: z.string(),
});

async function getOutletId(
  deps: AppDeps,
): Promise<string | null> {
  const outlet = await deps.prisma.outlet.findUnique({
    where: { code: deps.config.outletCode },
    select: { id: true },
  });
  return outlet?.id ?? null;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get("/auth/staff", async (_request, reply) => {
    const outletId = await getOutletId(deps);
    if (!outletId) {
      return reply.code(500).send({ error: "Outlet is not configured" });
    }

    const staff = await deps.prisma.user.findMany({
      where: { outletId, isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    });

    return { staff };
  });

  app.post("/auth/login", async (request, reply) => {
    const parsed = loginBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid login request" });
    }

    const { userId, pin } = parsed.data;
    if (!isValidPin(pin)) {
      return reply.code(400).send({ error: "PIN must be at least 4 digits" });
    }

    const outletId = await getOutletId(deps);
    if (!outletId) {
      return reply.code(500).send({ error: "Outlet is not configured" });
    }

    const now = new Date();
    const user = await deps.prisma.user.findFirst({
      where: { id: userId, outletId },
    });

    if (!user || !user.isActive) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      await deps.prisma.auditLog.create({
        data: {
          outletId,
          action: "login_failed",
          entityType: "user",
          entityId: user.id,
          detail: { reason: "locked" },
        },
      });
      return reply.code(423).send({ error: "Account locked" });
    }

    const pinOk = await verifyPin(pin, user.pinHash);
    if (!pinOk) {
      const failure = await recordPinFailure(
        deps.prisma,
        user.id,
        deps.config.pinLockoutAttempts,
        deps.config.pinLockoutMinutes,
        now,
      );
      await deps.prisma.auditLog.create({
        data: {
          outletId,
          action: "login_failed",
          entityType: "user",
          entityId: user.id,
          detail: { reason: "invalid_pin" },
        },
      });

      if (failure.locked) {
        return reply.code(423).send({ error: "Account locked" });
      }
      return reply.code(401).send({ error: "Invalid credentials" });
    }

    const token = createSessionToken();
    await deps.prisma.$transaction([
      deps.prisma.user.update({
        where: { id: user.id },
        data: { failedPinAttempts: 0, lockedUntil: null },
      }),
      deps.prisma.session.create({
        data: {
          outletId,
          userId: user.id,
          tokenHash: hashSessionToken(token),
          expiresAt: sessionExpiryDate(deps.config.sessionTtlHours, now),
        },
      }),
    ]);

    const outlet = await deps.prisma.outlet.findUniqueOrThrow({
      where: { id: outletId },
      select: { name: true },
    });

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        outletName: outlet.name,
      },
    };
  });

  app.get(
    "/auth/me",
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.authUser;
      if (!user) {
        return { error: "Unauthorized" };
      }
      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
        select: { name: true },
      });
      return {
        user: {
          id: user.id,
          name: user.name,
          role: user.role,
          outletName: outlet.name,
        },
      };
    },
  );

  app.post("/auth/logout", async (request) => {
    const token = readBearerToken(request.headers.authorization);
    if (token) {
      await deps.prisma.session.deleteMany({
        where: { tokenHash: hashSessionToken(token) },
      });
    }
    return { ok: true };
  });
}
