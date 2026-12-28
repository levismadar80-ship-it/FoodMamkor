/** Width and height of a picture file, read from its header, for the tests of our own screens. */
import fs from "node:fs";

/** @param {string} file a lossy WebP (the "VP8 " chunk's frame header) */
export function webpSize(file) {
  const b = fs.readFileSync(file);
  const chunk = b.toString("ascii", 12, 16);
  if (chunk !== "VP8 ") throw new Error(`${file}: expected a lossy WebP, found chunk "${chunk}"`);
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}
