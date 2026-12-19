import { prisma } from "@pos/db";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";

async function main(): Promise<void> {
  const app = await buildApp({ prisma, config: loadConfig() });
  await app.listen({ port, host });
}

void main();
