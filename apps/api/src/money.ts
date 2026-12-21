/** True when value is a non-negative integer number of paise. */
export function isPaise(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

/** True when value is a non-negative integer tax rate in basis points. */
export function isTaxRateBps(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}
