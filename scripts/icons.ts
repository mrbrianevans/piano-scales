// Generates the app icons (SVG and PNG) from one simple drawing: a few piano keys.
// Run with `bun scripts/icons.ts`; the output is committed under public/icons.
import { join } from "node:path";
import { deflateSync } from "node:zlib";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  color: string;
}

/** The icon on a 512 grid. `inset` shrinks the artwork for maskable icons' safe zone. */
function drawing(inset: number, rounded: boolean): Rect[] {
  const s = (v: number) => 256 + (v - 256) * (1 - inset);
  const rects: Rect[] = [{ x: 0, y: 0, w: 512, h: 512, r: rounded ? 104 : 0, color: "#1e2a3a" }];
  const whites = ["#f4f1ea", "#f4f1ea", "#6cb3ea", "#f4f1ea"];
  const keyW = 74;
  const gap = 10;
  const left = 256 - (4 * keyW + 3 * gap) / 2;
  whites.forEach((color, i) => {
    const x = left + i * (keyW + gap);
    rects.push({ x: s(x), y: s(120), w: keyW * (1 - inset), h: 272 * (1 - inset), r: 14, color });
  });
  for (const i of [1, 2]) {
    const x = left + i * (keyW + gap) - gap / 2 - 22;
    rects.push({
      x: s(x),
      y: s(120),
      w: 44 * (1 - inset),
      h: 160 * (1 - inset),
      r: 8,
      color: "#10161f",
    });
  }
  return rects;
}

function svg(rects: Rect[]): string {
  const body = rects
    .map(
      (r) =>
        `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${r.r}" fill="${r.color}"/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>\n`;
}

function hex(color: string): [number, number, number] {
  const n = Number.parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function inside(r: Rect, x: number, y: number): boolean {
  if (x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) return false;
  const cx = Math.min(Math.max(x, r.x + r.r), r.x + r.w - r.r);
  const cy = Math.min(Math.max(y, r.y + r.r), r.y + r.h - r.r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r.r ** 2;
}

/** Rasterises with 4x4 supersampling into RGBA. */
function raster(rects: Rect[], size: number): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  const scale = 512 / size;
  const colors = rects.map((r) => hex(r.color));
  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const x = (pxi + (sx + 0.5) / 4) * scale;
          const y = (py + (sy + 0.5) / 4) * scale;
          for (let i = rects.length - 1; i >= 0; i--) {
            if (!inside(rects[i]!, x, y)) continue;
            const [r, g, b] = colors[i]!;
            acc[0]! += r;
            acc[1]! += g;
            acc[2]! += b;
            acc[3]! += 255;
            break;
          }
        }
      }
      const o = (py * size + pxi) * 4;
      const a = acc[3]! / 16;
      px[o + 3] = Math.round(a);
      // Store straight (unpremultiplied) colour.
      for (let c = 0; c < 3; c++) px[o + c] = a ? Math.round((acc[c]! / 16) * (255 / a)) : 0;
    }
  }
  return px;
}

function png(rgba: Uint8Array, size: number): Uint8Array {
  const raw = new Uint8Array(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    raw.set(rgba.subarray(y * size * 4, (y + 1) * size * 4), y * (size * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, Bun.hash.crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, size);
  v.setUint32(4, size);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })), // zlib-wrapped, as PNG requires
    chunk("IEND", new Uint8Array()),
  ];
  return Bun.concatArrayBuffers(parts, Infinity, true);
}

const dir = join(import.meta.dir, "..", "public", "icons");
await Bun.write(join(dir, "icon.svg"), svg(drawing(0, true)));
for (const size of [192, 512]) {
  await Bun.write(join(dir, `icon-${size}.png`), png(raster(drawing(0, true), size), size));
  await Bun.write(join(dir, `maskable-${size}.png`), png(raster(drawing(0.2, false), size), size));
}
await Bun.write(join(dir, "apple-touch-icon.png"), png(raster(drawing(0.1, false), 180), 180));
console.log(`Icons written to ${dir}`);
