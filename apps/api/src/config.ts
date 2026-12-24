import { homedir } from "node:os";
import path from "node:path";

export type AppConfig = {
  outletCode: string;
  sessionTtlHours: number;
  pinLockoutAttempts: number;
  pinLockoutMinutes: number;
  loginRateLimitIpMax: number;
  loginRateLimitIpWindowMs: number;
  loginRateLimitAccountMax: number;
  loginRateLimitAccountWindowMs: number;
  approvalRateLimitIpMax: number;
  approvalRateLimitIpWindowMs: number;
  approvalRateLimitAccountMax: number;
  approvalRateLimitAccountWindowMs: number;
  uploadDir: string;
};

function defaultUploadDir(): string {
  return path.join(homedir(), "POS_TFD_uploads");
}

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

/** Load API settings from environment variables. */
export function loadConfig(): AppConfig {
  const outletCode = process.env.OUTLET_CODE ?? "tfd-1";
  if (outletCode.trim() === "") {
    throw new Error("OUTLET_CODE must not be empty");
  }

  return {
    outletCode,
    sessionTtlHours: readPositiveInt("SESSION_TTL_HOURS", 12),
    pinLockoutAttempts: readPositiveInt("PIN_LOCKOUT_ATTEMPTS", 5),
    pinLockoutMinutes: readPositiveInt("PIN_LOCKOUT_MINUTES", 5),
    loginRateLimitIpMax: readPositiveInt("LOGIN_RATE_LIMIT_IP_MAX", 60),
    loginRateLimitIpWindowMs: readPositiveInt(
      "LOGIN_RATE_LIMIT_IP_WINDOW_MS",
      60_000,
    ),
    loginRateLimitAccountMax: readPositiveInt(
      "LOGIN_RATE_LIMIT_ACCOUNT_MAX",
      10,
    ),
    loginRateLimitAccountWindowMs: readPositiveInt(
      "LOGIN_RATE_LIMIT_ACCOUNT_WINDOW_MS",
      300_000,
    ),
    approvalRateLimitIpMax: readPositiveInt("APPROVAL_RATE_LIMIT_IP_MAX", 60),
    approvalRateLimitIpWindowMs: readPositiveInt(
      "APPROVAL_RATE_LIMIT_IP_WINDOW_MS",
      60_000,
    ),
    approvalRateLimitAccountMax: readPositiveInt(
      "APPROVAL_RATE_LIMIT_ACCOUNT_MAX",
      10,
    ),
    approvalRateLimitAccountWindowMs: readPositiveInt(
      "APPROVAL_RATE_LIMIT_ACCOUNT_WINDOW_MS",
      300_000,
    ),
    uploadDir:
      process.env.UPLOAD_DIR && process.env.UPLOAD_DIR.trim() !== ""
        ? process.env.UPLOAD_DIR
        : defaultUploadDir(),
  };
}
