import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const dbPackage = path.join(repoRoot, "packages/db");
const rootEnv = path.join(repoRoot, ".env");

if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

if (!process.env.UPLOAD_DIR || process.env.UPLOAD_DIR.trim() === "") {
  process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), "pos-tfd-uploads-"));
}

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://roopamjangra@localhost:5432/pos_test";

function databaseName(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname.replace(/^\//, "");
}

/** Drop and recreate the test database so migrations run on a clean schema. */
export function recreateTestDatabase(): void {
  const name = databaseName(TEST_DATABASE_URL);
  execFileSync("psql", [
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}' AND pid <> pg_backend_pid();`,
  ]);
  execFileSync("dropdb", ["--if-exists", name]);
  execFileSync("createdb", [name]);
}

/** Apply Prisma migrations to the given database URL. */
export function migrateDatabase(databaseUrl: string): void {
  execSync("npx prisma migrate deploy", {
    cwd: dbPackage,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
}

/** Run the seed script against the given database URL. */
export function runSeed(databaseUrl: string): string {
  return execSync("npm run seed -w @pos/db", {
    cwd: repoRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
}
