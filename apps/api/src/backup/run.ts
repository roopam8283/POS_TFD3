import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { PrismaClient } from "@pos/db";
import { backupKeyFromHex, encryptBackup } from "./crypto.js";
import { databaseName, type BackupSettings } from "./config.js";

export type BackupCounts = {
  orders: number;
  bills: number;
  payments: number;
};

export async function countRows(databaseUrl: string): Promise<BackupCounts> {
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const [orders, bills, payments] = await Promise.all([
      prisma.order.count(),
      prisma.bill.count(),
      prisma.payment.count(),
    ]);
    return { orders, bills, payments };
  } finally {
    await prisma.$disconnect();
  }
}

function dumpDatabase(databaseUrl: string): Buffer {
  const dumpPath = path.join(
    tmpdir(),
    `pos-backup-${Date.now()}-${process.pid}.dump`,
  );
  execFileSync(
    "pg_dump",
    ["--format=custom", "--file", dumpPath, "--no-owner", databaseUrl],
    { stdio: "pipe" },
  );
  const bytes = readFileSync(dumpPath);
  unlinkSync(dumpPath);
  return gzipSync(bytes);
}

/** Write one encrypted backup and record it. Returns the file path. */
export async function runBackup(settings: BackupSettings): Promise<{
  filePath: string;
  counts: BackupCounts;
  checksum: string;
}> {
  mkdirSync(settings.backupDir, { recursive: true });
  const prisma = new PrismaClient({
    datasources: { db: { url: settings.databaseUrl } },
  });
  const outlet = await prisma.outlet.findFirst({ orderBy: { createdAt: "asc" } });
  if (!outlet) {
    await prisma.$disconnect();
    throw new Error("No outlet found to record the backup");
  }

  const startedAt = new Date();
  const run = await prisma.backupRun.create({
    data: {
      outletId: outlet.id,
      status: "running",
      startedAt,
    },
  });

  try {
    const counts = await countRows(settings.databaseUrl);
    const encrypted = encryptBackup(
      dumpDatabase(settings.databaseUrl),
      backupKeyFromHex(settings.keyHex),
    );
    const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
    const fileName = `${databaseName(settings.databaseUrl)}-${stamp}.dump.gz.enc`;
    const filePath = path.join(settings.backupDir, fileName);
    writeFileSync(filePath, encrypted);
    const checksum = createHash("sha256").update(encrypted).digest("hex");
    await prisma.backupRun.update({
      where: { id: run.id },
      data: {
        status: "success",
        finishedAt: new Date(),
        fileName,
        sizeBytes: encrypted.length,
        checksum,
        counts,
      },
    });
    pruneOldBackups(settings.backupDir, settings.keepDays, startedAt);
    return { filePath, counts, checksum };
  } catch (error) {
    await prisma.backupRun.update({
      where: { id: run.id },
      data: {
        status: "failed",
        finishedAt: new Date(),
        error: error instanceof Error ? error.message : "Backup failed",
      },
    });
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

/** Delete encrypted backup files older than keepDays. */
export function pruneOldBackups(
  backupDir: string,
  keepDays: number,
  now: Date = new Date(),
): string[] {
  const cutoff = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  const removed: string[] = [];
  for (const name of readdirSync(backupDir)) {
    if (!name.endsWith(".dump.gz.enc")) {
      continue;
    }
    const filePath = path.join(backupDir, name);
    if (statSync(filePath).mtimeMs < cutoff) {
      unlinkSync(filePath);
      removed.push(name);
    }
  }
  return removed;
}
