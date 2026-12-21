const ESC = 0x1b;
const GS = 0x1d;

export type EscPosOptions = {
  openDrawer?: boolean;
};

function encodeText(text: string): Buffer {
  return Buffer.from(text.replace(/\r\n/g, "\n"), "ascii");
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

export function withBold(text: string): Buffer {
  return Buffer.concat([
    Buffer.from([ESC, 0x45, 0x01]),
    encodeText(text),
    Buffer.from([ESC, 0x45, 0x00]),
  ]);
}
