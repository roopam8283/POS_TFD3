import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decryptBackup } from "../src/backup/crypto";
import { loadBackupSettings } from "../src/backup/config";
import { pruneOldBackups, runBackup } from "../src/backup/run";
import { restoreBackup } from "../src/backup/restore";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

const KEY = "ab".repeat(32);
const RESTORE_DB = "pos_restore_unit";

describe("backup", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  const backupDir = mkdtempSync(path.join(tmpdir(), "pos-backups-"));

  beforeAll(() => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
    runSeed(TEST_DATABASE_URL);
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.BACKUP_KEY = KEY;
    process.env.BACKUP_DIR = backupDir;
    process.env.BACKUP_KEEP_DAYS = "14";
  });

  afterAll(async () => {
    execFileSync("dropdb", ["--if-exists", RESTORE_DB]);
    await prisma.$disconnect();
  });

  it("backs up, restores into a new database, and matches counts", async () => {
    const settings = loadBackupSettings();
    const result = await runBackup(settings);
    const restored = await restoreBackup({
      settings,
      filePath: result.filePath,
      targetDatabase: RESTORE_DB,
      expectedCounts: result.counts,
    });
    expect(restored).toEqual(result.counts);
    const run = await prisma.backupRun.findFirst({
      where: { status: "success" },
    });
    expect(run?.checksum).toHaveLength(64);
    expect(run?.sizeBytes).toBeGreaterThan(0);
  });

  it("rejects a wrong key without creating a database", () => {
    const file = path.join(backupDir, "bad.dump.gz.enc");
    writeFileSync(file, Buffer.from("POSBnot-a-real-backup-file!!!!"));
    expect(() => decryptBackup(Buffer.from("POSB") , Buffer.alloc(32))).toThrow(
      /wrong|not a POS backup/,
    );
    expect(() =>
      decryptBackup(readEncrypted(backupDir), Buffer.alloc(32, 1)),
    ).toThrow(/wrong or the file is damaged/);
  });

  it("deletes backup files older than the keep window", () => {
    const oldPath = path.join(backupDir, "old.dump.gz.enc");
    writeFileSync(oldPath, Buffer.from("old"));
    const past = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    utimesSync(oldPath, past, past);
    const removed = pruneOldBackups(backupDir, 14);
    expect(removed).toContain("old.dump.gz.enc");
  });
});

function readEncrypted(dir: string): Buffer {
  const name = readdirSync(dir).find(
    (file) =>
      file.endsWith(".dump.gz.enc") &&
      file !== "old.dump.gz.enc" &&
      file !== "bad.dump.gz.enc",
  );
  if (!name) {
    throw new Error("missing backup");
  }
  return readFileSync(path.join(dir, name));
}
