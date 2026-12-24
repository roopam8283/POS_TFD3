import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@pos/db";
import { hashSessionToken, readBearerToken } from "../auth/session.js";
import type { AuthUser } from "../types.js";

type SessionWithUser = {
  id: string;
  expiresAt: Date;
  user: {
    id: string;
    outletId: string;
    name: string;
    staffCode: string;
    role: AuthUser["role"];
    isActive: boolean;
  };
};

async function loadAuth(
  prisma: PrismaClient,
  request: FastifyRequest,
): Promise<{ user: AuthUser; sessionId: string } | null> {
  const token = readBearerToken(request.headers.authorization);
  if (!token) {
    return null;
  }

  const session = (await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: true },
  })) as SessionWithUser | null;

  if (!session) {
    return null;
  }
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {
      return undefined;
    });
    return null;
  }
  if (!session.user.isActive) {
    return null;
  }

  return {
    sessionId: session.id,
    user: {
      id: session.user.id,
      outletId: session.user.outletId,
      name: session.user.name,
      staffCode: session.user.staffCode,
      role: session.user.role,
    },
  };
}

/** Attach the current user from a hashed session token. */
export async function registerAuth(
  app: FastifyInstance,
  prisma: PrismaClient,
): Promise<void> {
  app.decorateRequest("authUser", null);
  app.decorateRequest("sessionId", null);

  app.decorate(
    "authenticate",
    async (request: FastifyRequest, reply: FastifyReply) => {
      const auth = await loadAuth(prisma, request);
      if (!auth) {
        await reply.code(401).send({ error: "Unauthorized" });
        return;
      }
      request.authUser = auth.user;
      request.sessionId = auth.sessionId;
    },
  );

  app.addHook("onRequest", async (request) => {
    const auth = await loadAuth(prisma, request);
    request.authUser = auth?.user ?? null;
    request.sessionId = auth?.sessionId ?? null;
  });
}

export function requireManager(user: AuthUser | null): boolean {
  return user?.role === "owner" || user?.role === "manager";
}

export function requireOrderTaker(user: AuthUser | null): boolean {
  return (
    user?.role === "owner" ||
    user?.role === "manager" ||
    user?.role === "cashier" ||
    user?.role === "waiter"
  );
}

export function requireBookingStaff(user: AuthUser | null): boolean {
  return (
    user?.role === "owner" ||
    user?.role === "manager" ||
    user?.role === "cashier" ||
    user?.role === "front_desk"
  );
}

export function requireCashier(user: AuthUser | null): boolean {
  return (
    user?.role === "owner" ||
    user?.role === "manager" ||
    user?.role === "cashier"
  );
}

export function requireStayStaff(user: AuthUser | null): boolean {
  return requireBookingStaff(user);
}

export function requireStayPayment(user: AuthUser | null): boolean {
  return requireStayStaff(user);
}

export function requireShiftUser(user: AuthUser | null): boolean {
  return requireCashier(user) || user?.role === "front_desk";
}

export function requireKotSender(user: AuthUser | null): boolean {
  return requireOrderTaker(user) || user?.role === "kitchen";
}

export function requireGuestView(user: AuthUser | null): boolean {
  return (
    user?.role === "owner" ||
    user?.role === "manager" ||
    user?.role === "waiter" ||
    user?.role === "front_desk"
  );
}
