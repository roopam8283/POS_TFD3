export const SLIP_WIDTH = 42;

export function moneyRs(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}Rs.${rupees}.${rest}`;
}

export function moneyPlain(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}${rupees}.${rest}`;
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

export function rule(width = SLIP_WIDTH, char = "-"): string {
  const glyph = char.slice(0, 1) || "-";
  return glyph.repeat(width);
}

export function duplicateBanner(isDuplicate: boolean): string[] {
  return isDuplicate ? [center("DUPLICATE"), rule()] : [];
}

export function padRight(text: string, width: number): string {
  if (text.length >= width) {
    return text.slice(0, width);
  }
  return `${text}${" ".repeat(width - text.length)}`;
}

export function padLeft(text: string, width: number): string {
  if (text.length >= width) {
    return text.slice(-width);
  }
  return `${" ".repeat(width - text.length)}${text}`;
}

export function wrapText(text: string, width: number): string[] {
  if (width <= 0) {
    return [text];
  }
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [""];
  }
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (word.length > width) {
      if (current) {
        lines.push(current);
        current = "";
      }
      for (let i = 0; i < word.length; i += width) {
        const chunk = word.slice(i, i + width);
        if (chunk.length === width) {
          lines.push(chunk);
        } else {
          current = chunk;
        }
      }
      continue;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length <= width) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}
