import Fastify, { type FastifyInstance } from "fastify";
import { registerAuth } from "./plugins/auth.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerBackupRoutes } from "./routes/backups.js";
import { registerBillRoutes } from "./routes/bills.js";
import { registerExportRoutes } from "./routes/exports.js";
import { registerFloorRoutes } from "./routes/floor.js";
import { registerMenuRoutes } from "./routes/menu.js";
import { registerOrderRoutes } from "./routes/orders.js";
import { registerUserRoutes } from "./routes/users.js";
import type { AppDeps } from "./types.js";

/** Build the Fastify app with health, PIN login, menu, floor, order, and bill routes. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.get("/health", async () => {
    return { status: "OK" };
  });

  await registerAuth(app, deps.prisma);
  await registerAuthRoutes(app, deps);
  await registerUserRoutes(app, deps);
  await registerMenuRoutes(app, deps);
  await registerFloorRoutes(app, deps);
  await registerOrderRoutes(app, deps);
  await registerBillRoutes(app, deps);
  await registerBackupRoutes(app, deps);
  await registerExportRoutes(app, deps);

  return app;
}
