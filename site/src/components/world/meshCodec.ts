// Decoder for the compact memoji mesh written by scripts/pack-memoji.mjs.
// Format notes live in that script.

export interface DecodedMesh {
  positions: Float32Array;
  indices: Uint16Array;
}

/** Whether this browser can inflate the packed mesh itself. */
export const canDecodePackedMesh = typeof DecompressionStream !== "undefined";

async function inflate(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buf, 0, 2);
  // A server may already have removed the gzip layer (Content-Encoding).
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

export function decodePackedMesh(raw: ArrayBuffer): DecodedMesh {
  const view = new DataView(raw);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (magic !== "MJM1") throw new Error("memoji mesh: bad header");
  const vc = view.getUint32(4, true);
  const tc = view.getUint32(8, true);
  const min = [0, 1, 2].map((c) => view.getFloat32(12 + c * 4, true));
  const max = [0, 1, 2].map((c) => view.getFloat32(24 + c * 4, true));

  const bytes = new Uint8Array(raw);
  const posN = vc * 3;
  const idxN = tc * 3;
  const posLo = 36;
  const posHi = posLo + posN;
  const idxLo = posHi + posN;
  const idxHi = idxLo + idxN;
  if (bytes.length < idxHi + idxN) throw new Error("memoji mesh: truncated");

  const positions = new Float32Array(posN);
  for (let c = 0; c < 3; c++) {
    const scale = (max[c] - min[c]) / 65535;
    let q = 0;
    for (let i = 0; i < vc; i++) {
      const k = c * vc + i;
      q = (q + (bytes[posLo + k] | (bytes[posHi + k] << 8))) & 0xffff;
      positions[i * 3 + c] = min[c] + q * scale;
    }
  }

  const indices = new Uint16Array(idxN);
  const u16 = (k: number) => bytes[idxLo + k] | (bytes[idxHi + k] << 8);
  let a = 0;
  for (let t = 0; t < tc; t++) {
    a += u16(t);
    indices[t * 3] = a;
    indices[t * 3 + 1] = a + u16(tc + t);
    indices[t * 3 + 2] = a + u16(2 * tc + t);
  }
  return { positions, indices };
}

export async function loadPackedMesh(url: string): Promise<DecodedMesh> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`memoji mesh: HTTP ${res.status}`);
  return decodePackedMesh(await inflate(await res.arrayBuffer()));
}
