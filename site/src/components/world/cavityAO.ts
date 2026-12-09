import { clamp } from "./math";

/**
 * Computes fast per-vertex topological Ambient Occlusion / cavity shading
 * directly from mesh curvature (2-pass triangle neighbor smoothing) and stores
 * it in the `color` vertex attribute.
 */
export function applyCavityAO(
  T: typeof import("three"),
  geometry: import("three").BufferGeometry
): Float32Array {
  geometry.computeVertexNormals();
  const posAttr = geometry.getAttribute("position");
  const normAttr = geometry.getAttribute("normal");
  const index = geometry.getIndex();
  const vCount = posAttr.count;

  if (!posAttr || !normAttr || !index) {
    const fallback = new Float32Array(vCount);
    fallback.fill(0.9);
    return fallback;
  }

  const idxArr = index.array;
  const sumX = new Float32Array(vCount);
  const sumY = new Float32Array(vCount);
  const sumZ = new Float32Array(vCount);
  const counts = new Uint16Array(vCount);

  for (let i = 0; i < idxArr.length; i += 3) {
    const a = idxArr[i];
    const b = idxArr[i + 1];
    const c = idxArr[i + 2];

    const ax = posAttr.getX(a),
      ay = posAttr.getY(a),
      az = posAttr.getZ(a);
    const bx = posAttr.getX(b),
      by = posAttr.getY(b),
      bz = posAttr.getZ(b);
    const cx = posAttr.getX(c),
      cy = posAttr.getY(c),
      cz = posAttr.getZ(c);

    sumX[a] += bx + cx;
    sumY[a] += by + cy;
    sumZ[a] += bz + cz;
    counts[a] += 2;
    sumX[b] += ax + cx;
    sumY[b] += ay + cy;
    sumZ[b] += az + cz;
    counts[b] += 2;
    sumX[c] += ax + bx;
    sumY[c] += ay + by;
    sumZ[c] += az + bz;
    counts[c] += 2;
  }

  let aoField = new Float32Array(vCount);
  for (let v = 0; v < vCount; v++) {
    const cnt = counts[v];
    if (cnt === 0) {
      aoField[v] = 0.85;
      continue;
    }
    const dx = posAttr.getX(v) - sumX[v] / cnt;
    const dy = posAttr.getY(v) - sumY[v] / cnt;
    const dz = posAttr.getZ(v) - sumZ[v] / cnt;
    const cavity = dx * normAttr.getX(v) + dy * normAttr.getY(v) + dz * normAttr.getZ(v);
    aoField[v] = clamp(0.84 + cavity * 14.0, 0.42, 1.12);
  }

  for (let pass = 0; pass < 2; pass++) {
    const accum = new Float32Array(vCount);
    const wCount = new Uint16Array(vCount);
    for (let i = 0; i < idxArr.length; i += 3) {
      const a = idxArr[i];
      const b = idxArr[i + 1];
      const c = idxArr[i + 2];
      accum[a] += aoField[b] + aoField[c];
      wCount[a] += 2;
      accum[b] += aoField[a] + aoField[c];
      wCount[b] += 2;
      accum[c] += aoField[a] + aoField[b];
      wCount[c] += 2;
    }
    const next = new Float32Array(vCount);
    for (let v = 0; v < vCount; v++) {
      next[v] =
        wCount[v] > 0 ? aoField[v] * 0.45 + (accum[v] / wCount[v]) * 0.55 : aoField[v];
    }
    aoField = next;
  }

  const colors = new Float32Array(vCount * 3);
  for (let v = 0; v < vCount; v++) {
    const c = clamp(aoField[v], 0.42, 1.12);
    colors[v * 3] = c;
    colors[v * 3 + 1] = c;
    colors[v * 3 + 2] = c;
  }
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  return aoField;
}
