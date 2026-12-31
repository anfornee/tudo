import { readFile } from "node:fs/promises";
import { join } from "node:path";

// One immutable, deduplicated PNG pyramid, shared across rides. Each zoom's
// square is centered on the Mercator origin and stored in XYZ row order.
const levels = new Map<number, { radius: number; offset: number }>();
let indexSize = 0;
for (let zoom = 11; zoom <= 19; zoom++) {
  const radius = Math.ceil(2 ** zoom * 0.100001 / 360);
  levels.set(zoom, { radius, offset: indexSize });
  indexSize += (2 * radius) ** 2 * 8;
}

let archive: Promise<Buffer> | undefined;

export async function GET(_request: Request, { params }: RouteContext<"/night-city/v1/[z]/[x]/[y]">) {
  const { z, x, y } = await params;
  if (!/^1[1-9]$/.test(z) || !/^\d{1,6}$/.test(x) || !/^\d{1,6}\.png$/.test(y)) {
    return new Response(null, { status: 404 });
  }

  const level = levels.get(Number(z));
  if (!level) return new Response(null, { status: 404 });
  const origin = 2 ** (Number(z) - 1) - level.radius;
  const col = Number(x) - origin;
  const row = Number(y.slice(0, -4)) - origin;
  const width = 2 * level.radius;
  if (col < 0 || col >= width || row < 0 || row >= width) {
    return new Response(null, { status: 404 });
  }

  archive ??= readFile(join(process.cwd(), "data/night-city/v1.bin")).catch(error => {
    archive = undefined;
    throw error;
  });
  const data = await archive;
  const entry = level.offset + (row * width + col) * 8;
  const start = data.readUInt32LE(entry);
  const length = data.readUInt32LE(entry + 4);
  if (start < indexSize || !length || start + length > data.length) {
    return new Response(null, { status: 500 });
  }
  return new Response(new Uint8Array(data.subarray(start, start + length)), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Referrer-Policy": "no-referrer",
    },
  });
}
