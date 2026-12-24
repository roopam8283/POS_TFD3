import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type preHandlerHookHandler,
} from "fastify";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import { registerAuth } from "./plugins/auth.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerBackupRoutes } from "./routes/backups.js";
import { registerBillRoutes } from "./routes/bills.js";
import { registerBillTemplateRoutes } from "./routes/bill-template.js";
import { registerBookingRoutes } from "./routes/bookings.js";
import { registerDayEndRoutes } from "./routes/day-end.js";
import { registerExportRoutes } from "./routes/exports.js";
import { registerFloorRoutes } from "./routes/floor.js";
import { registerGuestRoomRoutes } from "./routes/guest-rooms.js";
import { registerMenuRoutes } from "./routes/menu.js";
import { registerOrderRoutes } from "./routes/orders.js";
import { registerPrintRoutes } from "./routes/print.js";
import { registerRoomPhotoRoutes } from "./routes/room-photos.js";
import { registerRoomRoutes } from "./routes/rooms.js";
import { ensureUploadDir } from "./photos/store.js";
import { MAX_PHOTO_BYTES } from "./photos/process.js";
import { registerStayRoutes } from "./routes/stays.js";
import { registerShiftRoutes } from "./routes/shifts.js";
import { registerTableRoutes } from "./routes/tables.js";
import { registerUserRoutes } from "./routes/users.js";
import type { AppDeps } from "./types.js";

const APPROVAL_ROUTES = new Set([
  "POST /exports",
  "POST /orders/:id/discount",
  "POST /bills/:id/refunds",
  "PATCH /orders/:id/items/:itemId",
  "DELETE /orders/:id/items/:itemId",
  "POST /orders/:id/void",
  "POST /print-jobs/:id/reprint",
  "POST /bills/:id/reprint",
  "POST /cash-drawer/open",
  "POST /print-jobs/drawer",
  "POST /owner/staff",
  "POST /owner/staff/:id/pin",
  "POST /owner/staff/:id/deactivate",
  "POST /owner/staff/:id/reactivate",
  "PATCH /bookings/:id",
  "PATCH /bookings/:id/guests",
  "POST /bookings/:id/refunds",
  "POST /stays/:id/discount",
  "PATCH /stays/:id/dates",
  "POST /stays/:id/folio-lines/:lineId/remove",
  "POST /stays/:id/refunds",
  "POST /stays/:id/credit-notes",
  "POST /owner/bill-template",
  "POST /owner/bill-template/restore",
  "POST /owner/bill-series",
]);

function bodyField(request: FastifyRequest, field: string): string {
  const body = request.body;
  if (!body || typeof body !== "object") {
    return "unknown";
  }
  const value = (body as Record<string, unknown>)[field];
  return typeof value === "string" && value !== "" ? value : "unknown";
}

function prependPreHandlers(
  current: preHandlerHookHandler | preHandlerHookHandler[] | undefined,
  extra: preHandlerHookHandler[],
): preHandlerHookHandler[] {
  const existing = current
    ? Array.isArray(current)
      ? current
      : [current]
    : [];
  return [...extra, ...existing];
}

/** Build the Fastify app with health, PIN login, menu, floor, order, and bill routes. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: MAX_PHOTO_BYTES + 64 * 1024,
    trustProxy: (address) =>
      address === "127.0.0.1" ||
      address === "::1" ||
      address === "::ffff:127.0.0.1",
  });

  app.setErrorHandler((error, _request, reply) => {
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    if (statusCode >= 500) {
      console.error(error);
      void reply.code(500).send({ error: "Internal Server Error" });
      return;
    }
    const message =
      error instanceof Error
        ? error.message
        : typeof error === "object" &&
            error !== null &&
            "error" in error &&
            typeof error.error === "string"
          ? error.error
          : "Request failed";
    void reply.code(statusCode).send({ error: message });
  });

  await ensureUploadDir(deps.config.uploadDir);

  await app.register(multipart, {
    throwFileSizeLimit: true,
    limits: {
      fieldNameSize: 100,
      fieldSize: 1024,
      fields: 8,
      fileSize: MAX_PHOTO_BYTES,
      files: 1,
      parts: 10,
    },
  });

  await app.register(rateLimit, {
    global: false,
    hook: "preHandler",
    errorResponseBuilder: () => ({ error: "Too many requests" }),
  });

  const loginIpLimit = app.createRateLimit({
    max: deps.config.loginRateLimitIpMax,
    timeWindow: deps.config.loginRateLimitIpWindowMs,
    keyGenerator: (request) => `login-ip:${request.ip}`,
  });
  const loginAccountLimit = app.createRateLimit({
    max: deps.config.loginRateLimitAccountMax,
    timeWindow: deps.config.loginRateLimitAccountWindowMs,
    keyGenerator: (request) => `login-account:${bodyField(request, "userId")}`,
  });
  const approvalIpLimit = app.createRateLimit({
    max: deps.config.approvalRateLimitIpMax,
    timeWindow: deps.config.approvalRateLimitIpWindowMs,
    keyGenerator: (request) => `approval-ip:${request.ip}`,
  });
  const approvalAccountLimit = app.createRateLimit({
    max: deps.config.approvalRateLimitAccountMax,
    timeWindow: deps.config.approvalRateLimitAccountWindowMs,
    keyGenerator: (request) =>
      `approval-account:${bodyField(request, "approverUserId")}`,
  });

  function limitBy(
    checks: Array<(request: FastifyRequest) => Promise<{ isAllowed: boolean; isExceeded?: boolean }>>,
  ): preHandlerHookHandler {
    return async (request, reply) => {
      for (const check of checks) {
        const result = await check(request);
        if (!result.isAllowed && result.isExceeded) {
          await reply.code(429).send({ error: "Too many requests" });
          return;
        }
      }
    };
  }

  const loginLimit = limitBy([loginIpLimit, loginAccountLimit]);
  const approvalLimit = limitBy([approvalIpLimit, approvalAccountLimit]);

  app.addHook("onRoute", (routeOptions) => {
    const methods = Array.isArray(routeOptions.method)
      ? routeOptions.method
      : [routeOptions.method];
    for (const method of methods) {
      const key = `${method} ${routeOptions.url}`;
      if (key === "POST /auth/login") {
        routeOptions.preHandler = prependPreHandlers(routeOptions.preHandler, [
          loginLimit,
        ]);
      }
      if (APPROVAL_ROUTES.has(key)) {
        routeOptions.preHandler = prependPreHandlers(routeOptions.preHandler, [
          approvalLimit,
        ]);
      }
    }
  });

  app.get("/health", async () => {
    return { status: "OK" };
  });

  await registerAuth(app, deps.prisma);
  await registerAuthRoutes(app, deps);
  await registerUserRoutes(app, deps);
  await registerMenuRoutes(app, deps);
  await registerFloorRoutes(app, deps);
  await registerTableRoutes(app, deps);
  await registerRoomRoutes(app, deps);
  await registerRoomPhotoRoutes(app, deps);
  await registerGuestRoomRoutes(app, deps);
  await registerStayRoutes(app, deps);
  await registerOrderRoutes(app, deps);
  await registerBookingRoutes(app, deps);
  await registerBillRoutes(app, deps);
  await registerBillTemplateRoutes(app, deps);
  await registerPrintRoutes(app, deps);
  await registerShiftRoutes(app, deps);
  await registerDayEndRoutes(app, deps);
  await registerAuditRoutes(app, deps);
  await registerBackupRoutes(app, deps);
  await registerExportRoutes(app, deps);

  return app;
}
