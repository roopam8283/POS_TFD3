import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { PrismaClient } from "@pos/db";
import { backupKeyFromHex, decryptBackup } from "./crypto.js";
import { databaseName, type BackupSettings } from "./config.js";
import { countRows, type BackupCounts } from "./run.js";

function liveDatabaseName(databaseUrl: string): string {
  return databaseName(databaseUrl);
}

function adminUrl(databaseUrl: string, name: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

/** Decrypt and restore into a new empty database. Never uses the live database. */
export async function restoreBackup(input: {
  settings: BackupSettings;
  filePath: string;
  targetDatabase: string;
  expectedCounts?: BackupCounts;
}): Promise<BackupCounts> {
  const live = liveDatabaseName(input.settings.databaseUrl);
  if (input.targetDatabase === live || input.targetDatabase === "pos_dev") {
    throw new Error("Refusing to restore over the live database");
  }
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(input.targetDatabase)) {
    throw new Error("Target database name is not valid");
  }

  const encrypted = readFileSync(input.filePath);
  const gzipped = decryptBackup(
    encrypted,
    backupKeyFromHex(input.settings.keyHex),
  );
  const dump = gunzipSync(gzipped);
  const dir = mkdtempSync(path.join(tmpdir(), "pos-restore-"));
  const dumpPath = path.join(dir, "restore.dump");
  writeFileSync(dumpPath, dump);

  const exists = execFileSync(
    "psql",
    [
      "-d",
      "postgres",
      "-tAc",
      `SELECT 1 FROM pg_database WHERE datname = '${input.targetDatabase}'`,
    ],
    { encoding: "utf8" },
  ).trim();
  if (exists === "1") {
    rmSync(dir, { recursive: true, force: true });
    throw new Error("Target database already exists");
  }

  execFileSync("createdb", [input.targetDatabase], { stdio: "pipe" });
  try {
    execFileSync(
      "pg_restore",
      [
        "--no-owner",
        "--dbname",
        adminUrl(input.settings.databaseUrl, input.targetDatabase),
        dumpPath,
      ],
      { stdio: "pipe" },
    );
  } catch (error) {
    execFileSync("dropdb", ["--if-exists", input.targetDatabase]);
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  rmSync(dir, { recursive: true, force: true });

  const targetUrl = adminUrl(input.settings.databaseUrl, input.targetDatabase);
  const counts = await countRows(targetUrl);
  if (input.expectedCounts) {
    assertCounts(counts, input.expectedCounts);
  } else {
    const source = new PrismaClient({
      datasources: { db: { url: input.settings.databaseUrl } },
    });
    const latest = await source.backupRun.findFirst({
      where: { fileName: path.basename(input.filePath), status: "success" },
      orderBy: { finishedAt: "desc" },
    });
    await source.$disconnect();
    if (latest?.counts) {
      assertCounts(counts, latest.counts as BackupCounts);
    }
  }
  return counts;
}

function assertCounts(actual: BackupCounts, expected: BackupCounts): void {
  if (
    actual.orders !== expected.orders ||
    actual.bills !== expected.bills ||
    actual.payments !== expected.payments
  ) {
    throw new Error(
      `Restored counts do not match the backup: ${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`,
    );
  }
}
