import bcrypt from "bcryptjs";

const PIN_PATTERN = /^\d{4,}$/;
const PIN_SALT_ROUNDS = 10;

/** PINs are numeric and at least 4 digits so the seeded test PINs still work. */
export function isValidPin(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

export async function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, PIN_SALT_ROUNDS);
}

export async function verifyPin(pin: string, pinHash: string): Promise<boolean> {
  return bcrypt.compare(pin, pinHash);
}
