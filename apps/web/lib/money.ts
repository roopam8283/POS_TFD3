/** Convert a rupee string such as 180.50 into integer paise. */
export function rupeesToPaise(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [rupeesPart, paisePart = ""] = trimmed.split(".");
  return Number(rupeesPart) * 100 + Number(paisePart.padEnd(2, "0"));
}

/** Format integer paise as rupees with two decimals. */
export function paiseToRupees(pricePaise: number): string {
  const rupees = Math.trunc(pricePaise / 100);
  const paise = Math.abs(pricePaise % 100)
    .toString()
    .padStart(2, "0");
  return `${rupees}.${paise}`;
}

/** Display money as rupees with Indian thousands separators. */
export function formatRupees(pricePaise: number): string {
  const sign = pricePaise < 0 ? "-" : "";
  const absolute = Math.abs(pricePaise);
  const rupees = Math.trunc(absolute / 100);
  const paise = (absolute % 100).toString().padStart(2, "0");
  const grouped = new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(rupees);
  return `${sign}₹${grouped}.${paise}`;
}

/** Convert a GST percent string such as 5 or 2.5 into basis points. */
export function percentToBps(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [whole, fraction = ""] = trimmed.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function bpsToPercent(taxRateBps: number): string {
  const whole = Math.trunc(taxRateBps / 100);
  const fraction = Math.abs(taxRateBps % 100)
    .toString()
    .padStart(2, "0");
  return fraction === "00" ? String(whole) : `${whole}.${fraction.replace(/0$/, "")}`;
}
