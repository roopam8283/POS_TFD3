export const SLIP_WIDTH = 42;

export function moneyRs(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}Rs.${rupees}.${rest}`;
}

export function line(left: string, right: string, width = SLIP_WIDTH): string {
  const gap = Math.max(1, width - left.length - right.length);
  return `${left}${" ".repeat(gap)}${right}`;
}

export function center(text: string, width = SLIP_WIDTH): string {
  if (text.length >= width) {
    return text.slice(0, width);
  }
  const pad = Math.trunc((width - text.length) / 2);
  return `${" ".repeat(pad)}${text}`;
}

export function rule(width = SLIP_WIDTH): string {
  return "-".repeat(width);
}

export function duplicateBanner(isDuplicate: boolean): string[] {
  return isDuplicate ? [center("DUPLICATE"), rule()] : [];
}
