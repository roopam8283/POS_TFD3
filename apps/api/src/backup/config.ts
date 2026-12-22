import os from "node:os";
import path from "node:path";

export type BackupSettings = {
  databaseUrl: string;
  backupDir: string;
  exportDir: string;
  keyHex: string;
  keepDays: number;
  hour: number;
};

function readInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

export function exportDirectory(env: NodeJS.ProcessEnv = process.env): string {
  if (env.EXPORT_DIR && env.EXPORT_DIR !== "") {
    return env.EXPORT_DIR;
  }
  return path.join(os.homedir(), "POS_TFD_exports");
}

export function loadBackupSettings(
  env: NodeJS.ProcessEnv = process.env,
): BackupSettings {
  const databaseUrl = env.DATABASE_URL ?? "";
  if (databaseUrl === "") {
    throw new Error("DATABASE_URL is required");
  }
  const keyHex = env.BACKUP_KEY ?? "";
  if (keyHex === "") {
    throw new Error("BACKUP_KEY is required");
  }
  return {
    databaseUrl,
    backupDir:
      env.BACKUP_DIR && env.BACKUP_DIR !== ""
        ? env.BACKUP_DIR
        : path.join(os.homedir(), "POS_TFD_backups"),
    exportDir: exportDirectory(env),
    keyHex,
    keepDays: readInt(env, "BACKUP_KEEP_DAYS", 14),
    hour: readInt(env, "BACKUP_HOUR", 2),
  };
}

export function databaseName(databaseUrl: string): string {
  return new URL(databaseUrl).pathname.replace(/^\//, "");
}
