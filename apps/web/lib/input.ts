export const PHONE_LENGTH = 10;
export const PIN_MAX_LENGTH = 6;
export const GSTIN_LENGTH = 15;
export const HSN_MAX_LENGTH = 8;
export const FSSAI_LENGTH = 14;
export const ID_LAST_FOUR_LENGTH = 4;

/** Keep only digits, up to maxLength. */
export function digitsOnly(value: string, maxLength: number): string {
  return value.replace(/\D/g, "").slice(0, maxLength);
}

/** Phone fields accept a 10-digit Indian mobile number. */
export function phoneInput(value: string): string {
  return digitsOnly(value, PHONE_LENGTH);
}

export function isPhoneNumber(value: string): boolean {
  return /^\d{10}$/.test(value.trim());
}

/** Staff PINs are 4 to 6 digits. */
export function pinInput(value: string): string {
  return digitsOnly(value, PIN_MAX_LENGTH);
}

/** Rupee amounts: digits with at most one decimal and two paise digits. */
export function moneyInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  if (dot === -1) {
    return cleaned;
  }
  const whole = cleaned.slice(0, dot);
  const fraction = cleaned.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return `${whole}.${fraction}`;
}

/** Tax and discount percents use the same shape as rupee amounts. */
export function percentInput(value: string): string {
  return moneyInput(value);
}

export function integerInput(value: string, maxLength = 6): string {
  return digitsOnly(value, maxLength);
}

export function gstinInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, GSTIN_LENGTH);
}

export function isGstin(value: string): boolean {
  const trimmed = value.trim().toUpperCase();
  return trimmed === "" || /^[0-9A-Z]{15}$/.test(trimmed);
}

export function hsnInput(value: string): string {
  return digitsOnly(value, HSN_MAX_LENGTH);
}

export function fssaiInput(value: string): string {
  return digitsOnly(value, FSSAI_LENGTH);
}

export function idLastFourInput(value: string): string {
  return digitsOnly(value, ID_LAST_FOUR_LENGTH);
}
