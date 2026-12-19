import Fastify, { type FastifyInstance } from "fastify";
import { registerAuth } from "./plugins/auth.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerUserRoutes } from "./routes/users.js";
import type { AppDeps } from "./types.js";

/** Build the Fastify app with health, PIN login, and session routes. */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.get("/health", async () => {
    return { status: "OK" };
  });

  await registerAuth(app, deps.prisma);
  await registerAuthRoutes(app, deps);
  await registerUserRoutes(app, deps);

  return app;
}
