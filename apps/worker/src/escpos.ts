import { encodeRaster, rupeeRaster, textRaster } from "./escpos-raster.js";

const ESC = 0x1b;
const GS = 0x1d;

export type EscPosOptions = {
  openDrawer?: boolean;
};

export type RenderPart =
  | { type: "text"; text: string; bold?: boolean; size?: "normal" | "double" | "double_height" }
  | { type: "raster"; kind: "rupee" | "text"; text?: string }
  | { type: "feed"; lines?: number };

export type RenderDocument = {
  parts: RenderPart[];
  copies: number;
};

function encodeText(text: string): Buffer {
  return Buffer.from(text.replace(/\r\n/g, "\n"), "ascii");
}

function sizeBytes(size: "normal" | "double" | "double_height" | undefined): Buffer {
  if (size === "double") {
    return Buffer.from([GS, 0x21, 0x11]);
  }
  if (size === "double_height") {
    return Buffer.from([GS, 0x21, 0x01]);
  }
  return Buffer.from([GS, 0x21, 0x00]);
}

/** Build ESC/POS bytes: init, text, optional drawer pulse, partial cut. */
export function encodeEscPos(text: string, options: EscPosOptions = {}): Buffer {
  const chunks: Buffer[] = [
    Buffer.from([ESC, 0x40]),
    Buffer.from([ESC, 0x61, 0x00]),
    encodeText(text),
    Buffer.from([0x0a, 0x0a, 0x0a]),
  ];

  if (options.openDrawer) {
    chunks.push(Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]));
  }

  chunks.push(Buffer.from([GS, 0x56, 0x01]));
  return Buffer.concat(chunks);
}

export function encodeDocument(
  document: RenderDocument,
  options: EscPosOptions = {},
): Buffer {
  const copies = Math.max(1, document.copies || 1);
  const chunks: Buffer[] = [Buffer.from([ESC, 0x40])];
  for (let copy = 0; copy < copies; copy += 1) {
    chunks.push(Buffer.from([ESC, 0x61, 0x00]));
    for (const part of document.parts) {
      if (part.type === "feed") {
        chunks.push(Buffer.from("\n".repeat(part.lines ?? 1)));
        continue;
      }
      if (part.type === "raster") {
        try {
          const image =
            part.kind === "rupee" ? rupeeRaster() : textRaster(part.text ?? "");
          chunks.push(encodeRaster(image));
          chunks.push(Buffer.from("\n"));
        } catch {
          chunks.push(encodeText(part.kind === "rupee" ? "Rs." : (part.text ?? "")));
        }
        continue;
      }
      chunks.push(sizeBytes(part.size));
      if (part.bold) {
        chunks.push(Buffer.from([ESC, 0x45, 0x01]));
      }
      chunks.push(encodeText(part.text));
      if (part.bold) {
        chunks.push(Buffer.from([ESC, 0x45, 0x00]));
      }
      chunks.push(sizeBytes("normal"));
    }
    chunks.push(Buffer.from([0x0a, 0x0a, 0x0a]));
    if (options.openDrawer && copy === 0) {
      chunks.push(Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]));
    }
    chunks.push(Buffer.from([GS, 0x56, 0x01]));
  }
  return Buffer.concat(chunks);
}

export function withBold(text: string): Buffer {
  return Buffer.concat([
    Buffer.from([ESC, 0x45, 0x01]),
    encodeText(text),
    Buffer.from([ESC, 0x45, 0x00]),
  ]);
}
