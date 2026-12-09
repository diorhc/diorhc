// Packs public/models/memoji.glb into public/models/memoji.bin, a compact
// mesh the site decodes itself (src/components/world/meshCodec.ts).
//
//   node scripts/pack-memoji.mjs
//
// The model is positions + triangles only (normals and AO are computed in the
// browser), so the format stores just those:
// - positions quantized to 16 bits over the bounding box (max error ~1.5e-5 of
//   a ~2-unit head: far below a pixel), as per-axis deltas, bytes split into
//   planes so deflate finds the repeats;
// - triangles rotated to start at their smallest index (winding kept) and
//   sorted, stored as deltas. Triangle order doesn't change an opaque render.
// The whole file is gzipped; the browser inflates it with DecompressionStream.
//
// Layout (little-endian, before gzip):
//   "MJM1" | u32 vertexCount | u32 triangleCount | f32 min[3] | f32 max[3]
//   | u16 planes: position deltas (x…, y…, z…) — low bytes, then high bytes
//   | u16 planes: index streams (a−prevA…, b−a…, c−a…) — low, then high

import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/models/", import.meta.url));
const glb = readFileSync(root + "memoji.glb");

const jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
const binStart = 20 + jsonLen + 8;

const prim = gltf.meshes[0].primitives[0];
if (gltf.meshes.length !== 1 || gltf.meshes[0].primitives.length !== 1) {
  throw new Error("expected a single mesh primitive");
}
const accessorBytes = (i) => {
  const a = gltf.accessors[i];
  const v = gltf.bufferViews[a.bufferView];
  const off = binStart + (v.byteOffset || 0) + (a.byteOffset || 0);
  return glb.buffer.slice(glb.byteOffset + off, glb.byteOffset + off + v.byteLength);
};
const posAcc = gltf.accessors[prim.attributes.POSITION];
const idxAcc = gltf.accessors[prim.indices];
if (posAcc.componentType !== 5126 || idxAcc.componentType !== 5123) {
  throw new Error("expected float positions and uint16 indices");
}

const pos = new Float32Array(
  accessorBytes(prim.attributes.POSITION),
  0,
  posAcc.count * 3
);
const idx = new Uint16Array(accessorBytes(prim.indices), 0, idxAcc.count);
const vc = posAcc.count;
const tc = idxAcc.count / 3;
if (vc >= 32768) throw new Error("index deltas need vertexCount < 32768");

const min = posAcc.min;
const max = posAcc.max;

// Positions: quantize, per-axis streams, wrapping deltas.
const L = 65535;
const posStreams = new Uint16Array(vc * 3);
let maxErr = 0;
for (let c = 0; c < 3; c++) {
  const range = max[c] - min[c];
  let prev = 0;
  for (let i = 0; i < vc; i++) {
    const q = Math.round(((pos[i * 3 + c] - min[c]) / range) * L);
    maxErr = Math.max(maxErr, Math.abs(min[c] + (q / L) * range - pos[i * 3 + c]));
    posStreams[c * vc + i] = (q - prev) & 0xffff;
    prev = q;
  }
}

// Triangles: rotate (keeps winding), sort, delta.
const tris = [];
for (let t = 0; t < tc; t++) {
  let a = idx[t * 3],
    b = idx[t * 3 + 1],
    c = idx[t * 3 + 2];
  while (!(a <= b && a <= c)) [a, b, c] = [b, c, a];
  tris.push([a, b, c]);
}
tris.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
const idxStreams = new Uint16Array(tc * 3);
let prevA = 0;
tris.forEach(([a, b, c], t) => {
  idxStreams[t] = a - prevA;
  idxStreams[tc + t] = b - a;
  idxStreams[2 * tc + t] = c - a;
  prevA = a;
});

const planes = (u16) => {
  const out = new Uint8Array(u16.length * 2);
  for (let i = 0; i < u16.length; i++) {
    out[i] = u16[i] & 0xff;
    out[u16.length + i] = u16[i] >> 8;
  }
  return out;
};

const header = Buffer.alloc(36);
header.write("MJM1", 0, "ascii");
header.writeUInt32LE(vc, 4);
header.writeUInt32LE(tc, 8);
for (let c = 0; c < 3; c++) {
  header.writeFloatLE(min[c], 12 + c * 4);
  header.writeFloatLE(max[c], 24 + c * 4);
}

const raw = Buffer.concat([header, planes(posStreams), planes(idxStreams)]);
const packed = gzipSync(raw, { level: 9 });
writeFileSync(root + "memoji.bin", packed);

console.log(
  `memoji.bin: ${packed.length} B (glb ${glb.length} B), ` +
    `${vc} vertices, ${tc} triangles, max position error ${maxErr.toExponential(2)}`
);
