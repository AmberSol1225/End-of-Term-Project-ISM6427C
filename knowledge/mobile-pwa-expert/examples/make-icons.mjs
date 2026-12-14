// Writes solid-colour PNG icons (192, 512, maskable 512) with no dependencies.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); }
function png(size, [r, g, b]) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + size * 3); for (let x = 0; x < size; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const dir = new URL("./site/icons/", import.meta.url);
writeFileSync(new URL("icon-192.png", dir), png(192, [196, 69, 54]));
writeFileSync(new URL("icon-512.png", dir), png(512, [196, 69, 54]));
writeFileSync(new URL("maskable-512.png", dir), png(512, [196, 69, 54]));
writeFileSync(new URL("apple-touch-icon.png", dir), png(180, [196, 69, 54]));
console.log("icons written");
