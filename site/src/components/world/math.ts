// Scalar helpers shared by the WebGL world modules.

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic [0, 1) hash matching the GLSL dissolve hash for CPU/GPU parity. */
export function hash31(x: number, y: number, z: number): number {
  let p3x = (x * 0.1031) % 1;
  let p3y = (y * 0.1031) % 1;
  let p3z = (z * 0.1031) % 1;
  if (p3x < 0) p3x += 1;
  if (p3y < 0) p3y += 1;
  if (p3z < 0) p3z += 1;
  const dot = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += dot;
  p3y += dot;
  p3z += dot;
  const res = ((p3x + p3y) * p3z) % 1;
  return res < 0 ? res + 1 : res;
}
