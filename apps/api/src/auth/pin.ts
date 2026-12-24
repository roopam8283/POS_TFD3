import bcrypt from "bcryptjs";

const PIN_PATTERN = /^\d{4,}$/;
const NEW_PIN_PATTERN = /^\d{4,6}$/;
const PIN_SALT_ROUNDS = 10;

/** PINs are numeric and at least 4 digits so the seeded test PINs still work. */
export function isValidPin(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

function isRepeatedDigits(pin: string): boolean {
  return pin.split("").every((digit) => digit === pin[0]);
}

function isSequentialDigits(pin: string): boolean {
  const digits = pin.split("").map((digit) => Number(digit));
  let ascending = true;
  let descending = true;
  for (let index = 1; index < digits.length; index += 1) {
    if (digits[index] !== digits[index - 1] + 1) {
      ascending = false;
    }
    if (digits[index] !== digits[index - 1] - 1) {
      descending = false;
    }
  }
  return ascending || descending;
}

/** New PINs are 4 to 6 digits and cannot be repeated or sequential. */
export function isAcceptableNewPin(pin: string): boolean {
  if (!NEW_PIN_PATTERN.test(pin)) {
    return false;
  }
  return !isRepeatedDigits(pin) && !isSequentialDigits(pin);
}

export const NEW_PIN_ERROR =
  "PIN must be 4 to 6 digits and not a trivial sequence";

export async function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, PIN_SALT_ROUNDS);
}

export async function verifyPin(pin: string, pinHash: string): Promise<boolean> {
  return bcrypt.compare(pin, pinHash);
}
