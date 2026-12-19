import type { PrismaClient, UserRole } from "@pos/db";
import type { AppConfig } from "./config.js";

export type AuthUser = {
  id: string;
  outletId: string;
  name: string;
  staffCode: string;
  role: UserRole;
};

export type AppDeps = {
  prisma: PrismaClient;
  config: AppConfig;
};

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (
      request: import("fastify").FastifyRequest,
      reply: import("fastify").FastifyReply,
    ) => Promise<void>;
  }

  interface FastifyRequest {
    authUser: AuthUser | null;
    sessionId: string | null;
  }
}
