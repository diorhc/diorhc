import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";
import { useTheme } from "@/lib/store";
import { withBase } from "@/lib/utils";
import {
  getHeroSlot,
  getHeroStage,
  getWorldEnableRequested,
  heroSpinState,
  setAssemblyPercent,
  setBootComplete,
  setWorldFallback,
  setWorldReady,
  subscribeHeroSlot,
  subscribeWorldEnable,
  worldTelemetry,
} from "@/lib/worldBridge";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic [0, 1) hash matching the GLSL dissolve hash for CPU/GPU parity. */
function hash31(x: number, y: number, z: number): number {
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

/**
 * Computes fast per-vertex topological Ambient Occlusion / cavity shading
 * directly from mesh curvature (2-pass triangle neighbor smoothing) and stores
 * it in the `color` vertex attribute.
 */
function applyCavityAO(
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

    const ax = posAttr.getX(a), ay = posAttr.getY(a), az = posAttr.getZ(a);
    const bx = posAttr.getX(b), by = posAttr.getY(b), bz = posAttr.getZ(b);
    const cx = posAttr.getX(c), cy = posAttr.getY(c), cz = posAttr.getZ(c);

    sumX[a] += bx + cx; sumY[a] += by + cy; sumZ[a] += bz + cz; counts[a] += 2;
    sumX[b] += ax + cx; sumY[b] += ay + cy; sumZ[b] += az + cz; counts[b] += 2;
    sumX[c] += ax + bx; sumY[c] += ay + by; sumZ[c] += az + bz; counts[c] += 2;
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
    const cavity =
      dx * normAttr.getX(v) + dy * normAttr.getY(v) + dz * normAttr.getZ(v);
    aoField[v] = clamp(0.84 + cavity * 14.0, 0.42, 1.12);
  }

  for (let pass = 0; pass < 2; pass++) {
    const accum = new Float32Array(vCount);
    const wCount = new Uint16Array(vCount);
    for (let i = 0; i < idxArr.length; i += 3) {
      const a = idxArr[i];
      const b = idxArr[i + 1];
      const c = idxArr[i + 2];
      accum[a] += aoField[b] + aoField[c]; wCount[a] += 2;
      accum[b] += aoField[a] + aoField[c]; wCount[b] += 2;
      accum[c] += aoField[a] + aoField[b]; wCount[c] += 2;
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

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aNormal;
  attribute vec4 aRandom;
  attribute float aDelay;
  attribute float aAo;
  attribute vec3 aCorePos;
  attribute vec3 aTorusPos;
  attribute vec3 aRingPos;
  attribute vec2 aFormMeta;

  uniform float uMorph;
  uniform float uChapter;
  uniform float uProjectProgress;
  uniform float uCoreAngle;
  uniform float uCoreBoost;
  uniform vec2 uCoreOffset;
  uniform float uPage;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uHeroYaw;
  uniform float uHeroPitch;
  uniform vec3 uPivotPos;
  uniform float uPivotScale;
  uniform vec3 uPointerWorld;
  uniform float uImpulse;
  uniform vec2 uImpulseOrigin;
  uniform float uIsLight;

  varying float vAlpha;
  varying float vIgnite;
  varying float vMix;
  varying float vAo;

  vec3 rotateYX(vec3 v, float yaw, float pitch) {
    float cp = cos(pitch);
    float sp = sin(pitch);
    float y1 = v.y * cp - v.z * sp;
    float z1 = v.y * sp + v.z * cp;
    float x1 = v.x;

    float cy = cos(yaw);
    float sy = sin(yaw);
    return vec3(
      x1 * cy + z1 * sy,
      y1,
      -x1 * sy + z1 * cy
    );
  }

  vec3 shapeYouTube(vec4 rnd, float t) {
    if (rnd.w < 0.70) {
      float b1 = rnd.x;
      float b2 = rnd.y;
      if (b1 + b2 > 1.0) {
        b1 = 1.0 - b1;
        b2 = 1.0 - b2;
      }
      float b0 = 1.0 - b1 - b2;
      vec2 p2d = b0 * vec2(-1.1, -1.25) + b1 * vec2(-1.1, 1.25) + b2 * vec2(1.45, 0.0);
      return vec3(p2d, (rnd.z - 0.5) * 0.55);
    }
    float ang = rnd.x * 6.2831853;
    float r = 2.0 + floor(rnd.y * 3.0) * 0.62 + (rnd.z - 0.5) * 0.08;
    return vec3(cos(ang) * r, sin(ang) * r, sin(r * 4.0 - t * 2.6) * 0.24);
  }

  vec3 shapeTelegram(vec4 rnd, float t) {
    if (rnd.w < 0.72) {
      float b1 = rnd.x;
      float b2 = rnd.y;
      if (b1 + b2 > 1.0) {
        b1 = 1.0 - b1;
        b2 = 1.0 - b2;
      }
      float b0 = 1.0 - b1 - b2;
      float side = rnd.z > 0.5 ? 1.0 : -1.0;
      vec3 nose = vec3(1.9, 0.35, 0.0);
      vec3 keelTail = vec3(-1.45, -0.58, 0.0);
      vec3 wingTip = vec3(-1.65, -0.15, side * 1.48);
      vec3 pos = b0 * nose + b1 * keelTail + b2 * wingTip;
      pos = rotateYX(pos, 0.0, sin(t * 1.1) * 0.14);
      return pos;
    }
    float streamX = 1.6 - fract(rnd.x + t * 0.35) * 5.6;
    float streamSide = rnd.z > 0.5 ? 1.15 : -1.15;
    return vec3(streamX, -0.12 + (rnd.y - 0.5) * 0.45, streamSide + (rnd.w - 0.85) * 0.55);
  }

  vec3 shapeYtdl(vec4 rnd, float t) {
    if (rnd.w < 0.34) {
      return vec3((rnd.x - 0.5) * 0.76, 0.1 + rnd.y * 1.55, (rnd.z - 0.5) * 0.45);
    }
    if (rnd.w < 0.62) {
      float b1 = rnd.x;
      float b2 = rnd.y;
      if (b1 + b2 > 1.0) {
        b1 = 1.0 - b1;
        b2 = 1.0 - b2;
      }
      float b0 = 1.0 - b1 - b2;
      vec2 p2d = b0 * vec2(-1.25, 0.25) + b1 * vec2(1.25, 0.25) + b2 * vec2(0.0, -1.25);
      return vec3(p2d, (rnd.z - 0.5) * 0.45);
    }
    if (rnd.w < 0.74) {
      return vec3((rnd.x - 0.5) * 3.1, -1.62 + (rnd.y - 0.5) * 0.28, (rnd.z - 0.5) * 0.45);
    }
    float flowY = 2.4 - fract(rnd.y + t * 0.48) * 4.8;
    float ang = rnd.x * 6.2831853;
    float r = 2.1 + rnd.z * 1.25;
    return vec3(cos(ang) * r, flowY, sin(ang) * r * 0.65);
  }

  vec3 shapeDiscord(vec4 rnd, float t) {
    if (rnd.w < 0.76) {
      vec3 g = floor(rnd.xyz * vec3(7.0, 5.0, 5.0)) - vec3(3.0, 2.0, 2.0);
      return vec3(
        g.x * 0.62,
        g.y * 0.68 + sin(g.x * 0.9 + t * 1.8) * 0.18,
        g.z * 0.62
      );
    }
    float ang = rnd.x * 6.2831853 + t * 0.3;
    float rad = 2.9 + rnd.y * 1.3;
    return vec3(cos(ang) * rad, (rnd.z - 0.5) * 3.4, sin(ang) * rad * 0.75);
  }

  void main() {
    float p = smoothstep(aDelay, aDelay + 0.34, uMorph);

    if (p <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vIgnite = 0.0;
      vMix = aRandom.w;
      vAo = aAo;
      return;
    }

    // Exact surface vertex rotated & placed at current Hero sculpture world position
    vec3 rotPos = rotateYX(position, uHeroYaw, uHeroPitch);
    vec3 rotNorm = normalize(rotateYX(aNormal, uHeroYaw, uHeroPitch));
    vec3 startWorld = rotPos * uPivotScale + uPivotPos;

    // Helical burst & curl turbulence during peel phase
    float angle = p * (1.8 + aRandom.y * 1.65) + aRandom.x * 6.2831853;
    float burstMag = sin(p * 3.14159265) * (0.45 + aRandom.z * 0.95);
    vec3 swirlOffset = vec3(
      cos(angle) * burstMag + rotNorm.x * p * 0.65,
      sin(angle * 0.7 + aRandom.y * 3.1) * burstMag * 0.75 + (aRandom.x - 0.5) * p * 0.5,
      sin(angle) * burstMag + rotNorm.z * p * 0.65
    );

    // Chapter 1 (#about): Rotating 3D Orbital Titanium Core (sphere + counter-rotating rings)
    float ringSign = aFormMeta.x < 0.5 ? 0.45 : (aFormMeta.x < 1.5 ? 0.92 : (aFormMeta.x < 2.5 ? -0.92 : 0.18));
    float coreSpinYaw = uCoreAngle * ringSign;
    float coreSpinPitch = aFormMeta.x < 0.5 ? 0.22 : 0.0;
    vec3 coreLocal = rotateYX(aCorePos, coreSpinYaw, coreSpinPitch) * (1.0 + uCoreBoost * 0.08);
    coreLocal.xy += uCoreOffset;
    coreLocal.z -= 0.75;

    // Chapter 2 (#projects): 4 parametric per-project 3D sculptures driven by uProjectProgress
    vec3 yt = shapeYouTube(aRandom, uTime);
    vec3 tg = shapeTelegram(aRandom, uTime);
    vec3 dl = shapeYtdl(aRandom, uTime);
    vec3 dc = shapeDiscord(aRandom, uTime);
    float p01 = smoothstep(0.0, 1.0, clamp(uProjectProgress, 0.0, 1.0));
    float p12 = smoothstep(0.0, 1.0, clamp(uProjectProgress - 1.0, 0.0, 1.0));
    float p23 = smoothstep(0.0, 1.0, clamp(uProjectProgress - 2.0, 0.0, 1.0));
    vec3 projShape = mix(mix(mix(yt, tg, p01), dl, p12), dc, p23);
    vec3 projLocal = rotateYX(projShape, sin(uTime * 0.36) * 0.28, 0.14);
    projLocal.z -= 1.25;

    // Chapter 3 (#skills): 3D Toroidal Neural Reactor
    vec3 torusLocal = rotateYX(aTorusPos, uTime * 0.34, 0.42 + cos(uTime * 0.35) * 0.12);
    torusLocal.z -= 1.15;

    // Chapter 4-5 (#reviews & #contact): Wide Deep-Space Constellation Ring
    vec3 ringLocal = rotateYX(aRingPos, uTime * 0.09, 0.14);
    ringLocal.y += sin(uTime * 0.3 + aRandom.x * 6.28) * 0.18;

    float w01 = smoothstep(0.0, 1.0, clamp(uChapter, 0.0, 1.0));
    float w12 = smoothstep(0.0, 1.0, clamp(uChapter - 1.0, 0.0, 1.0));
    float w23 = smoothstep(0.0, 1.0, clamp(uChapter - 2.0, 0.0, 1.0));

    vec3 chapterTarget = mix(mix(mix(coreLocal, projLocal, w01), torusLocal, w12), ringLocal, w23);

    // Inter-section & inter-project 3D particle scatter-burst -> snap-assemble
    float projWeight = 1.0 - clamp(abs(uChapter - 1.0), 0.0, 1.0);
    float chapFrac = fract(clamp(uChapter, 0.0, 2.999));
    float chapScatter = pow(sin(chapFrac * 3.14159265), 1.35);
    float projFrac = fract(clamp(uProjectProgress, 0.0, 2.999));
    float projScatter = pow(sin(projFrac * 3.14159265), 1.45) * projWeight;
    float totalScatter = clamp(max(chapScatter, projScatter * 0.88), 0.0, 1.0);

    float scAngle = totalScatter * (2.1 + aRandom.y * 2.4) + aRandom.x * 6.2831853;
    vec3 scDir = normalize(vec3(
      cos(scAngle) * (0.7 + aRandom.z * 0.8),
      sin(aRandom.y * 6.2831853 + totalScatter * 2.2) * 0.9,
      sin(scAngle) * (0.7 + aRandom.x * 0.8)
    ));
    float scRadius = totalScatter * (1.35 + aRandom.z * 1.55);
    chapterTarget = rotateYX(chapterTarget, totalScatter * 0.75 * (aRandom.w > 0.5 ? 1.0 : -1.0), totalScatter * 0.32);
    chapterTarget += scDir * scRadius;

    float ease = smoothstep(0.0, 1.0, p);
    vec3 worldPos = mix(startWorld + swirlOffset, chapterTarget + swirlOffset * (1.0 - ease * 0.85), pow(ease, 0.88));

    // Tactile cursor repulsion & glow boost
    vec2 toPointer = worldPos.xy - uPointerWorld.xy;
    float distSq = dot(toPointer, toPointer) + 0.04;
    float influence = smoothstep(2.4, 0.0, sqrt(distSq)) * smoothstep(0.18, 0.7, p);
    worldPos.xy += normalize(toPointer + vec2(0.0001)) * influence * 0.42;
    worldPos.z += influence * 0.35;

    // Expanding 3D shockwave triggered by UI card / stack filter interactions
    float waveDist = length(worldPos.xy - uImpulseOrigin);
    float waveFront = (1.0 - uImpulse) * 7.5;
    float waveBand = exp(-pow(waveDist - waveFront, 2.0) * 0.55) * uImpulse * smoothstep(0.15, 0.65, p);
    worldPos.xy += normalize(worldPos.xy - uImpulseOrigin + vec2(0.0001)) * waveBand * 0.48;
    worldPos.z += waveBand * 0.65;

    vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    // Hot ignition flash right as particles peel off the titanium surface or Core boosts
    float ignite = sin(clamp(p * 1.4, 0.0, 1.0) * 3.14159265);
    float coreEnergy = (1.0 - w01) * uCoreBoost * 0.42 * (aFormMeta.x < 2.5 ? 1.0 : 0.2);
    vIgnite = clamp(ignite + influence * 0.65 + waveBand * 0.85 + coreEnergy + totalScatter * 0.68, 0.0, 1.0);
    vMix = aRandom.w;
    vAo = aAo;

    float fadeIn = smoothstep(0.0, 0.14, p);
    float settleAlpha = mix(0.96, mix(0.46, 0.56, uIsLight), smoothstep(0.45, 1.0, p));
    vAlpha = fadeIn * settleAlpha * (0.62 + aRandom.z * 0.38 + influence * 0.35 + waveBand * 0.35);

    float baseSize = mix(22.0, 11.2, ease) * (0.62 + aRandom.z * 0.78 + influence * 0.45 + waveBand * 0.55) * (1.0 + totalScatter * 0.35);
    gl_PointSize = clamp((baseSize * uPixelRatio) / max(-mvPos.z, 1.2), 1.4, 15.0);
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorLime;
  uniform vec3 uColorSilver;
  uniform vec3 uColorCyan;
  uniform vec3 uColorAmber;
  uniform float uAccentShift;
  uniform float uIsLight;

  varying float vAlpha;
  varying float vIgnite;
  varying float vMix;
  varying float vAo;

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float soft = smoothstep(0.5, 0.08, d);
    float core = pow(smoothstep(0.5, 0.0, d), 2.2);

    vec3 activeAccent = uAccentShift >= 0.0
      ? mix(uColorLime, uColorCyan, uAccentShift)
      : mix(uColorLime, uColorAmber, -uAccentShift);

    vec3 fieldCol = mix(uColorSilver, uColorCyan, smoothstep(0.58, 0.96, vMix));
    fieldCol = mix(fieldCol, activeAccent, smoothstep(0.62, 1.0, vMix));
    vec3 col = mix(fieldCol * (0.75 + vAo * 0.35), activeAccent * (uIsLight > 0.5 ? 1.0 : 1.45), vIgnite * 0.85);
    col += mix(vec3(0.18), vec3(0.0), uIsLight) * core;

    gl_FragColor = vec4(col, vAlpha * mix(soft, core, 0.35));
  }
`;

const AMBIENT_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aSeed;
  uniform float uTime;
  uniform float uPage;
  uniform float uPixelRatio;
  uniform vec3 uPointerWorld;
  varying float vAlpha;
  varying float vTint;

  void main() {
    vec3 p = position;
    p.y += sin(uTime * (0.28 + aSeed.x * 0.35) + aSeed.y * 6.2831) * 0.25 + uPage * 1.4 * aSeed.z;
    p.y = mod(p.y + 6.5, 13.0) - 6.5;
    p.x += cos(uTime * 0.22 + aSeed.z * 6.2831) * 0.2 + (uPointerWorld.x * -0.06 * aSeed.x);

    vec4 mvPos = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((7.5 + aSeed.y * 5.0) * uPixelRatio / max(-mvPos.z, 1.5), 1.2, 6.0);
    vAlpha = 0.16 + aSeed.x * 0.22;
    vTint = aSeed.z;
  }
`;

const AMBIENT_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vAlpha;
  varying float vTint;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float mask = smoothstep(0.5, 0.05, d);
    vec3 col = mix(uColorA, uColorB, step(0.8, vTint));
    gl_FragColor = vec4(col, vAlpha * mask);
  }
`;

const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChromatic: { value: 0 },
    uGrain: { value: 0.015 },
    uVignette: { value: 0.34 },
    uIsLight: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uChromatic;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uIsLight;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float rDist = length(centered);

      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      if (uChromatic > 0.00008) {
        vec2 dir = normalize(centered + vec2(0.0001));
        vec2 shift = (dir * rDist + vec2(0.0, 0.45)) * uChromatic;
        float r = texture2D(tDiffuse, clamp(vUv + shift, 0.0, 1.0)).r;
        float b = texture2D(tDiffuse, clamp(vUv - shift, 0.0, 1.0)).b;
        col = vec3(r, col.g, b);
      }

      if (uGrain > 0.0005) {
        float g = (hash12(vUv * 1200.0 + fract(uTime * 17.3) * 100.0) - 0.5) * uGrain;
        col += g;
      }

      float vig = smoothstep(0.32, 1.05, rDist * 1.28);
      if (uIsLight > 0.5) {
        col = mix(col, col * (1.0 - vig * uVignette), 0.7);
      } else {
        col *= (1.0 - vig * uVignette);
      }

      gl_FragColor = vec4(max(col, 0.0), base.a);
    }
  `,
};

const MONOLITH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MONOLITH_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uReveal;
  uniform float uOpacity;
  uniform float uTime;
  uniform vec3 uAccent;
  uniform float uIsLight;

  varying vec2 vUv;

  void main() {
    if (uOpacity < 0.003 || uReveal < 0.002) discard;

    float dist = abs(vUv.x - 0.5) * 2.0;
    float front = uReveal * 1.22;
    float edgeNoise =
      (sin(vUv.y * 44.0 + uTime * 9.0) * 0.5 + sin(vUv.x * 58.0 - uTime * 7.5) * 0.5) * 0.015;
    float revealed = 1.0 - smoothstep(front - 0.14, front, dist + edgeNoise);

    float waveWindow = smoothstep(0.0, 0.08, uReveal) * (1.0 - smoothstep(0.84, 1.0, uReveal));
    float ridge = exp(-pow((dist - (front - 0.03)) / 0.045, 2.0)) * waveWindow;

    float split = ridge * 0.0055;
    vec4 base = texture2D(uMap, vUv);
    float rSample = texture2D(uMap, vec2(clamp(vUv.x - split, 0.0, 1.0), vUv.y)).r;
    float bSample = texture2D(uMap, vec2(clamp(vUv.x + split, 0.0, 1.0), vUv.y)).b;
    vec3 textCol = vec3(rSample, base.g, bSample);

    float boost = mix(1.45, 1.35, uIsLight);
    textCol = mix(textCol, uAccent * boost, clamp(ridge * 0.92, 0.0, 1.0));

    float vMask = smoothstep(0.0, 0.35, 1.0 - abs(vUv.y - 0.5) * 2.0);
    float beam = exp(-pow((dist - (front - 0.018)) / 0.009, 2.0)) * waveWindow * vMask;
    float beamAlpha = beam * mix(0.42, 0.55, uIsLight);

    float textAlpha = base.a * revealed;
    float outAlpha = clamp(textAlpha + beamAlpha, 0.0, 1.0) * uOpacity;
    if (outAlpha < 0.003) discard;

    vec3 outCol = mix(
      uAccent * boost,
      textCol,
      clamp(textAlpha / max(textAlpha + beamAlpha, 0.001), 0.0, 1.0)
    );
    gl_FragColor = vec4(outCol, outAlpha);
  }
`;

function drawMonolithCanvas(canvas: HTMLCanvasElement, isLight: boolean): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const label = "PORTFOLIO";
  const chars = Array.from(label);
  let fontSize = 270;
  let tracking = fontSize * 0.11;

  const measureTrackedWidth = (fs: number, tr: number) => {
    ctx.font = `700 ${fs}px "Space Grotesk", "Inter", system-ui, sans-serif`;
    let total = 0;
    for (let i = 0; i < chars.length; i++) {
      total += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) total += tr;
    }
    return total;
  };

  let totalW = measureTrackedWidth(fontSize, tracking);
  const maxAllowed = w * 0.92;
  if (totalW > maxAllowed) {
    fontSize = Math.floor((fontSize * maxAllowed) / totalW);
    tracking = fontSize * 0.11;
    totalW = measureTrackedWidth(fontSize, tracking);
  }

  const cy = h * 0.51;
  const fillGrad = ctx.createLinearGradient(
    0,
    cy - fontSize * 0.48,
    0,
    cy + fontSize * 0.46
  );
  const strokeGrad = ctx.createLinearGradient(
    0,
    cy - fontSize * 0.48,
    0,
    cy + fontSize * 0.46
  );

  if (isLight) {
    fillGrad.addColorStop(0.0, "rgba(9, 9, 11, 0.28)");
    fillGrad.addColorStop(0.55, "rgba(9, 9, 11, 0.11)");
    fillGrad.addColorStop(1.0, "rgba(9, 9, 11, 0.015)");

    strokeGrad.addColorStop(0.0, "rgba(9, 9, 11, 0.38)");
    strokeGrad.addColorStop(0.65, "rgba(9, 9, 11, 0.14)");
    strokeGrad.addColorStop(1.0, "rgba(9, 9, 11, 0.02)");
  } else {
    fillGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.13)");
    fillGrad.addColorStop(0.55, "rgba(255, 255, 255, 0.045)");
    fillGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.008)");

    strokeGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.20)");
    strokeGrad.addColorStop(0.65, "rgba(255, 255, 255, 0.06)");
    strokeGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.01)");
  }

  ctx.lineJoin = "round";
  ctx.lineWidth = 1.25;
  ctx.fillStyle = fillGrad;
  ctx.strokeStyle = strokeGrad;

  let cursorX = (w - totalW) / 2;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    ctx.fillText(ch, cursorX, cy);
    ctx.strokeText(ch, cursorX, cy);
    cursorX += ctx.measureText(ch).width + tracking;
  }
}

interface ThemeSyncContext {
  scene: import("three").Scene;
  sculptMat: import("three").MeshPhysicalMaterial;
  rimUniforms: {
    uRimColor: { value: import("three").Color };
    uRimStrength: { value: number };
    uDissolve: { value: number };
    uTime: { value: number };
  };
  particleMat: import("three").ShaderMaterial;
  ambientMat: import("three").ShaderMaterial;
  monolithCanvas: HTMLCanvasElement;
  monolithTex: import("three").CanvasTexture;
  monolithMat: import("three").ShaderMaterial;
  bloomPass: import("three/examples/jsm/postprocessing/UnrealBloomPass.js").UnrealBloomPass;
  postPass: import("three/examples/jsm/postprocessing/ShaderPass.js").ShaderPass;
  composer: import("three/examples/jsm/postprocessing/EffectComposer.js").EffectComposer;
  rim: import("three").DirectionalLight;
  backRim: import("three").DirectionalLight;
  fill: import("three").DirectionalLight;
  ambient: import("three").AmbientLight;
}

export function GlobalWebGLWorld() {
  const theme = useTheme();
  const prefersReducedMotion = useReducedMotion();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<ThemeSyncContext | null>(null);
  const pointerWorldRef = useRef({ x: 0, y: 0 });
  const pointerTargetRef = useRef({ yaw: 0, pitch: 0 });

  const glbSrc = withBase("models/memoji.glb");

  // Sync theme seamlessly across WebGL scene background, materials, particles & postprocessing
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    let cancelled = false;
    import("three").then((THREE) => {
      if (cancelled || !ctxRef.current) return;
      const isLight = theme === "light";
      const bgHex = isLight ? 0xf4f5f6 : 0x09090b;

      if (ctx.scene.background && (ctx.scene.background as import("three").Color).isColor) {
        (ctx.scene.background as import("three").Color).setHex(bgHex);
      }
      if (ctx.scene.fog && (ctx.scene.fog as import("three").FogExp2).isFogExp2) {
        const fog = ctx.scene.fog as import("three").FogExp2;
        fog.color.setHex(bgHex);
        fog.density = isLight ? 0.036 : 0.045;
      }

      ctx.scene.environmentIntensity = isLight ? 1.2 : 1.15;
      ctx.sculptMat.color.setHex(isLight ? 0x7c8494 : 0x5c6373);
      ctx.sculptMat.metalness = isLight ? 0.48 : 0.56;
      ctx.sculptMat.roughness = isLight ? 0.32 : 0.34;
      ctx.sculptMat.clearcoat = isLight ? 0.24 : 0.28;
      ctx.sculptMat.clearcoatRoughness = isLight ? 0.28 : 0.26;

      ctx.rimUniforms.uRimColor.value.setHex(isLight ? 0x4d7c0f : 0xa3e635);
      ctx.rimUniforms.uRimStrength.value = isLight ? 0.22 : 0.32;

      ctx.rim.color.setHex(isLight ? 0x4d7c0f : 0xa3e635);
      ctx.rim.intensity = isLight ? 1.4 : 2.6;
      ctx.backRim.color.setHex(isLight ? 0xcbd5e1 : 0xa1a1aa);
      ctx.backRim.intensity = isLight ? 0.65 : 0.95;
      ctx.fill.color.setHex(isLight ? 0xe2e8f0 : 0xd4d4d8);
      ctx.ambient.intensity = isLight ? 0.72 : 0.42;

      ctx.particleMat.uniforms.uColorLime.value.setHex(isLight ? 0x4d7c0f : 0xa3e635);
      ctx.particleMat.uniforms.uColorSilver.value.setHex(isLight ? 0x3f3f46 : 0xe4e4e7);
      ctx.particleMat.uniforms.uColorCyan.value.setHex(isLight ? 0x0284c7 : 0x38bdf8);
      ctx.particleMat.uniforms.uColorAmber.value.setHex(isLight ? 0xc2410c : 0xfb923c);
      ctx.particleMat.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;
      ctx.particleMat.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
      ctx.particleMat.needsUpdate = true;

      ctx.ambientMat.uniforms.uColorA.value.setHex(isLight ? 0x52525b : 0x71717a);
      ctx.ambientMat.uniforms.uColorB.value.setHex(isLight ? 0x3f680c : 0xa3e635);
      ctx.ambientMat.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
      ctx.ambientMat.needsUpdate = true;

      ctx.bloomPass.strength = isLight ? 0.04 : 0.34;
      ctx.bloomPass.radius = isLight ? 0.32 : 0.52;
      ctx.bloomPass.threshold = isLight ? 0.94 : 0.72;

      ctx.postPass.uniforms.uGrain.value = isLight ? 0.008 : 0.015;
      ctx.postPass.uniforms.uVignette.value = isLight ? 0.08 : 0.34;
      ctx.postPass.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;

      drawMonolithCanvas(ctx.monolithCanvas, isLight);
      ctx.monolithTex.needsUpdate = true;
      ctx.monolithMat.uniforms.uAccent.value.setHex(isLight ? 0x3f680c : 0xa3e635);
      ctx.monolithMat.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;

      if (prefersReducedMotion) {
        ctx.composer.render();
      }
    });
  }, [theme, prefersReducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    const isConstrained =
      Boolean(conn?.saveData) || /2g$/.test(conn?.effectiveType ?? "");

    let cancelled = false;
    let unsubEnable: (() => void) | null = null;
    let idleId = 0;
    let timeoutId = 0;

    let renderer: import("three").WebGLRenderer | null = null;
    let composer: import("three/examples/jsm/postprocessing/EffectComposer.js").EffectComposer | null = null;
    let renderTarget: import("three").WebGLRenderTarget | null = null;
    let pmrem: import("three").PMREMGenerator | null = null;
    let envRT: import("three").WebGLRenderTarget | null = null;
    let sculptMat: import("three").MeshPhysicalMaterial | null = null;
    let particleMat: import("three").ShaderMaterial | null = null;
    let ambientMat: import("three").ShaderMaterial | null = null;
    let monolithMat: import("three").ShaderMaterial | null = null;
    let monolithTex: import("three").CanvasTexture | null = null;
    const geometries: Array<import("three").BufferGeometry> = [];
    let rafId = 0;
    let slotResizeObs: ResizeObserver | null = null;
    let unsubSlot: (() => void) | null = null;
    const cleanupFns: Array<() => void> = [];

    const startWorld = async () => {
      if (cancelled) return;
      try {
        const [
          THREE,
          { GLTFLoader },
          { RoomEnvironment },
          { EffectComposer },
          { RenderPass },
          { UnrealBloomPass },
          { ShaderPass },
          { OutputPass },
        ] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
          import("three/examples/jsm/postprocessing/EffectComposer.js"),
          import("three/examples/jsm/postprocessing/RenderPass.js"),
          import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
          import("three/examples/jsm/postprocessing/ShaderPass.js"),
          import("three/examples/jsm/postprocessing/OutputPass.js"),
        ]);
        if (cancelled) return;

        let vw = Math.max(window.innerWidth, 320);
        let vh = Math.max(window.innerHeight, 320);
        let dpr = Math.min(window.devicePixelRatio || 1, vw < 768 ? 1.5 : 1.75);

        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: false,
          antialias: false,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(dpr);
        renderer.setSize(vw, vh, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;

        const isLight =
          document.documentElement.getAttribute("data-theme") === "light";
        const bgHex = isLight ? 0xf4f5f6 : 0x09090b;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(bgHex);
        scene.fog = new THREE.FogExp2(bgHex, isLight ? 0.036 : 0.045);

        pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        roomEnv.dispose();
        scene.environment = envRT.texture;
        scene.environmentIntensity = isLight ? 1.2 : 1.15;

        const fov = 32;
        const baseCamZ = 6.2;
        const camera = new THREE.PerspectiveCamera(fov, vw / vh, 0.1, 45);
        camera.position.set(0, 0, baseCamZ);

        const ambient = new THREE.AmbientLight(0xffffff, isLight ? 0.72 : 0.42);
        scene.add(ambient);

        const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.1);
        keyLight.position.set(2.6, 3.2, 4.2);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(
          isLight ? 0xe2e8f0 : 0xd4d4d8,
          0.95
        );
        fillLight.position.set(-3.2, 0.5, 2.4);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(
          isLight ? 0x4d7c0f : 0xa3e635,
          isLight ? 1.4 : 2.6
        );
        rimLight.position.set(2.0, 2.4, -3.2);
        scene.add(rimLight);

        const backRim = new THREE.DirectionalLight(
          isLight ? 0xcbd5e1 : 0xa1a1aa,
          isLight ? 0.65 : 0.95
        );
        backRim.position.set(-1.8, -1.5, -2.8);
        scene.add(backRim);

        // Load memoji.glb (9,982 vertices)
        const gltfLoader = new GLTFLoader();
        const gltf = await new Promise<
          import("three/examples/jsm/loaders/GLTFLoader.js").GLTF
        >((resolve, reject) => gltfLoader.load(glbSrc, resolve, undefined, reject));
        if (cancelled) return;

        const meshGroup = gltf.scene;
        let firstMeshGeo: import("three").BufferGeometry | null = null;
        let aoValues: Float32Array | null = null;

        meshGroup.traverse((child) => {
          if ((child as import("three").Mesh).isMesh) {
            const mesh = child as import("three").Mesh;
            const ao = applyCavityAO(THREE, mesh.geometry);
            geometries.push(mesh.geometry);
            if (!firstMeshGeo) {
              firstMeshGeo = mesh.geometry;
              aoValues = ao;
            }
          }
        });

        const rawBox = new THREE.Box3().setFromObject(meshGroup);
        const rawCenter = rawBox.getCenter(new THREE.Vector3());
        const rawSize = rawBox.getSize(new THREE.Vector3());
        const uniformScale = 2.38 / Math.max(rawSize.y, 0.001);

        // Normalize geometry coordinates directly into pivot-local space so
        // sculptMat dissolve & memojiPoints vertex morph share exact 1:1 vertices.
        meshGroup.traverse((child) => {
          if ((child as import("three").Mesh).isMesh) {
            const geo = (child as import("three").Mesh).geometry;
            geo.translate(-rawCenter.x, -rawCenter.y, -rawCenter.z);
            geo.scale(uniformScale, uniformScale, uniformScale);
            geo.computeBoundingBox();
          }
        });

        const rimUniforms = {
          uRimColor: { value: new THREE.Color(isLight ? 0x4d7c0f : 0xa3e635) },
          uRimStrength: { value: isLight ? 0.22 : 0.32 },
          uDissolve: { value: 0 },
          uTime: { value: 0 },
        };

        sculptMat = new THREE.MeshPhysicalMaterial({
          color: isLight ? 0x7c8494 : 0x5c6373,
          vertexColors: true,
          metalness: isLight ? 0.48 : 0.56,
          roughness: isLight ? 0.32 : 0.34,
          clearcoat: isLight ? 0.24 : 0.28,
          clearcoatRoughness: isLight ? 0.28 : 0.26,
          envMapIntensity: isLight ? 1.2 : 1.15,
          side: THREE.DoubleSide,
        });

        sculptMat.onBeforeCompile = (shader) => {
          shader.uniforms.uRimColor = rimUniforms.uRimColor;
          shader.uniforms.uRimStrength = rimUniforms.uRimStrength;
          shader.uniforms.uDissolve = rimUniforms.uDissolve;
          shader.uniforms.uTime = rimUniforms.uTime;

          shader.vertexShader = shader.vertexShader
            .replace(
              "#include <common>",
              `#include <common>
              varying vec3 vLocalPos;`
            )
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
              vLocalPos = transformed;`
            );

          shader.fragmentShader = shader.fragmentShader
            .replace(
              "#include <common>",
              `#include <common>
              uniform vec3 uRimColor;
              uniform float uRimStrength;
              uniform float uDissolve;
              uniform float uTime;
              varying vec3 vLocalPos;

              float dissolveHash31(vec3 p3) {
                p3 = fract(p3 * 0.1031);
                p3 += dot(p3, p3.yzx + 33.33);
                return fract((p3.x + p3.y) * p3.z);
              }`
            )
            .replace(
              "#include <emissivemap_fragment>",
              `#include <emissivemap_fragment>
              vec3 rimN = normalize(vNormal);
              vec3 rimV = normalize(vViewPosition);
              float fresnel = pow(1.0 - clamp(dot(rimN, rimV), 0.0, 1.0), 3.0);
              totalEmissiveRadiance += uRimColor * (fresnel * uRimStrength);

              if (uDissolve > 0.002) {
                float dWave = clamp((vLocalPos.y + 1.19) / 2.38, 0.0, 1.0) * 0.62
                  + dissolveHash31(floor(vLocalPos * 22.0)) * 0.22
                  + sin(vLocalPos.x * 4.5 + vLocalPos.z * 4.5) * 0.07
                  + 0.06;
                float threshold = uDissolve * 1.06;
                if (dWave < threshold - 0.05) discard;
                float edge = smoothstep(threshold - 0.05, threshold + 0.09, dWave);
                float burn = (1.0 - edge) * smoothstep(0.0, 0.07, uDissolve);
                totalEmissiveRadiance += uRimColor * (burn * 3.4);
              }`
            );
        };

        meshGroup.traverse((child) => {
          if ((child as import("three").Mesh).isMesh) {
            (child as import("three").Mesh).material = sculptMat!;
          }
        });

        meshGroup.rotation.order = "YXZ";
        const pivot = new THREE.Group();
        pivot.add(meshGroup);
        scene.add(pivot);

        // Build 9,982-vertex GPU particle morph cloud directly from memoji.glb
        const srcGeo = firstMeshGeo!;
        const srcPos = srcGeo.getAttribute("position");
        const srcNorm = srcGeo.getAttribute("normal");
        const count = srcPos.count;

        const pPos = new Float32Array(count * 3);
        const pNorm = new Float32Array(count * 3);
        const pRand = new Float32Array(count * 4);
        const pDelay = new Float32Array(count);
        const pAo = new Float32Array(count);
        const pCorePos = new Float32Array(count * 3);
        const pTorusPos = new Float32Array(count * 3);
        const pRingPos = new Float32Array(count * 3);
        const pFormMeta = new Float32Array(count * 2);

        const coreSphereCount = Math.floor(count * 0.6);
        const coreRingACount = Math.floor(count * 0.14);
        const coreRingBCount = Math.floor(count * 0.14);

        for (let i = 0; i < count; i++) {
          const x = srcPos.getX(i);
          const y = srcPos.getY(i);
          const z = srcPos.getZ(i);
          pPos[i * 3] = x;
          pPos[i * 3 + 1] = y;
          pPos[i * 3 + 2] = z;

          pNorm[i * 3] = srcNorm ? srcNorm.getX(i) : 0;
          pNorm[i * 3 + 1] = srcNorm ? srcNorm.getY(i) : 1;
          pNorm[i * 3 + 2] = srcNorm ? srcNorm.getZ(i) : 0;

          const r1 = hash31(i * 1.13, x * 7.1, y * 5.3);
          const r2 = hash31(y * 9.7, i * 0.71, z * 4.9);
          const r3 = hash31(z * 6.3, x * 8.1, i * 1.91);
          const r4 = hash31(i * 2.31, z * 3.7, y * 11.1);
          pRand[i * 4] = r1;
          pRand[i * 4 + 1] = r2;
          pRand[i * 4 + 2] = r3;
          pRand[i * 4 + 3] = r4;

          // Synchronize particle peel timing with the glowing laser dissolve frontier
          const cellX = Math.floor(x * 22.0);
          const cellY = Math.floor(y * 22.0);
          const cellZ = Math.floor(z * 22.0);
          const dWave =
            clamp((y + 1.19) / 2.38, 0, 1) * 0.62 +
            hash31(cellX, cellY, cellZ) * 0.22 +
            Math.sin(x * 4.5 + z * 4.5) * 0.07 +
            0.06;
          pDelay[i] = clamp(0.05 + dWave * 0.58, 0.05, 0.66);
          pAo[i] = aoValues ? aoValues[i] : 0.9;

          // Form 1 (#about): Orbital Titanium Core (geodesic sphere + 2 tilted orbital rings + outer halo)
          if (i < coreSphereCount) {
            const u = (i + 0.5) / coreSphereCount;
            const sy = 1 - 2 * u;
            const sr = Math.sqrt(Math.max(0, 1 - sy * sy));
            const phi = i * 2.39996323;
            const rad = 1.48 + 0.055 * Math.sin(sy * 12 + phi * 3);
            pCorePos[i * 3] = Math.cos(phi) * sr * rad;
            pCorePos[i * 3 + 1] = sy * rad;
            pCorePos[i * 3 + 2] = Math.sin(phi) * sr * rad;
            pFormMeta[i * 2] = 0;
            pFormMeta[i * 2 + 1] = r1;
          } else if (i < coreSphereCount + coreRingACount) {
            const idx = i - coreSphereCount;
            const ang = (idx / coreRingACount) * Math.PI * 2;
            const rad = 2.02 + r2 * 0.26;
            const rx = Math.cos(ang) * rad;
            const ry = (r3 - 0.5) * 0.08;
            const rz = Math.sin(ang) * rad;
            const tiltX = 0.48;
            const ty = ry * Math.cos(tiltX) - rz * Math.sin(tiltX);
            const tz = ry * Math.sin(tiltX) + rz * Math.cos(tiltX);
            pCorePos[i * 3] = rx;
            pCorePos[i * 3 + 1] = ty;
            pCorePos[i * 3 + 2] = tz;
            pFormMeta[i * 2] = 1;
            pFormMeta[i * 2 + 1] = r1;
          } else if (i < coreSphereCount + coreRingACount + coreRingBCount) {
            const idx = i - coreSphereCount - coreRingACount;
            const ang = (idx / coreRingBCount) * Math.PI * 2;
            const rad = 2.38 + r2 * 0.28;
            const rx = Math.cos(ang) * rad;
            const ry = (r3 - 0.5) * 0.08;
            const rz = Math.sin(ang) * rad;
            const tiltX = -0.58;
            const tiltZ = 0.36;
            const y1 = ry * Math.cos(tiltX) - rz * Math.sin(tiltX);
            const z1 = ry * Math.sin(tiltX) + rz * Math.cos(tiltX);
            pCorePos[i * 3] = rx * Math.cos(tiltZ) - y1 * Math.sin(tiltZ);
            pCorePos[i * 3 + 1] = rx * Math.sin(tiltZ) + y1 * Math.cos(tiltZ);
            pCorePos[i * 3 + 2] = z1;
            pFormMeta[i * 2] = 2;
            pFormMeta[i * 2 + 1] = r1;
          } else {
            const hAng = r1 * Math.PI * 2;
            const hRad = 3.1 + r2 * 2.4;
            pCorePos[i * 3] = Math.cos(hAng) * hRad;
            pCorePos[i * 3 + 1] = (r3 - 0.5) * 4.4;
            pCorePos[i * 3 + 2] = Math.sin(hAng) * hRad * 0.65;
            pFormMeta[i * 2] = 3;
            pFormMeta[i * 2 + 1] = r1;
          }

          // Form 3 (#skills): 3D Toroidal Neural Reactor + Satellite Nodes
          if (i < count * 0.84) {
            const uT = r1 * Math.PI * 2;
            const vT = r2 * Math.PI * 2;
            const majR = 1.82;
            const minR = 0.54 * (1 + 0.14 * Math.sin(3 * uT + 2 * vT));
            pTorusPos[i * 3] = (majR + minR * Math.cos(vT)) * Math.cos(uT);
            pTorusPos[i * 3 + 1] = minR * Math.sin(vT);
            pTorusPos[i * 3 + 2] = (majR + minR * Math.cos(vT)) * Math.sin(uT);
          } else {
            const sAng = r1 * Math.PI * 2;
            const sRad = 3.1 + r2 * 2.0;
            pTorusPos[i * 3] = Math.cos(sAng) * sRad;
            pTorusPos[i * 3 + 1] = (r3 - 0.5) * 4.4;
            pTorusPos[i * 3 + 2] = Math.sin(sAng) * sRad * 0.7;
          }

          // Form 4 (#reviews & #contact): Wide Deep-Space Constellation Ring Portal
          const cAng = r1 * Math.PI * 2;
          const cRad = 3.2 + Math.pow(r3, 0.75) * 4.4;
          pRingPos[i * 3] = Math.cos(cAng) * cRad;
          pRingPos[i * 3 + 1] = (r2 - 0.5) * 7.6;
          pRingPos[i * 3 + 2] = -3.8 + r4 * 4.4;
        }

        const particleGeo = new THREE.BufferGeometry();
        particleGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
        particleGeo.setAttribute("aNormal", new THREE.BufferAttribute(pNorm, 3));
        particleGeo.setAttribute("aRandom", new THREE.BufferAttribute(pRand, 4));
        particleGeo.setAttribute("aDelay", new THREE.BufferAttribute(pDelay, 1));
        particleGeo.setAttribute("aAo", new THREE.BufferAttribute(pAo, 1));
        particleGeo.setAttribute("aCorePos", new THREE.BufferAttribute(pCorePos, 3));
        particleGeo.setAttribute("aTorusPos", new THREE.BufferAttribute(pTorusPos, 3));
        particleGeo.setAttribute("aRingPos", new THREE.BufferAttribute(pRingPos, 3));
        particleGeo.setAttribute("aFormMeta", new THREE.BufferAttribute(pFormMeta, 2));
        particleGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 30);
        geometries.push(particleGeo);

        particleMat = new THREE.ShaderMaterial({
          uniforms: {
            uMorph: { value: 0 },
            uChapter: { value: 0 },
            uProjectProgress: { value: 0 },
            uCoreAngle: { value: 0 },
            uCoreBoost: { value: 0 },
            uCoreOffset: { value: new THREE.Vector2(vw >= 1024 ? 1.35 : 0, 0) },
            uPage: { value: 0 },
            uTime: { value: 0 },
            uPixelRatio: { value: dpr },
            uHeroYaw: { value: 0 },
            uHeroPitch: { value: 0.04 },
            uPivotPos: { value: new THREE.Vector3(0, 0, 0) },
            uPivotScale: { value: 1 },
            uPointerWorld: { value: new THREE.Vector3(0, 0, 0) },
            uImpulse: { value: 0 },
            uImpulseOrigin: { value: new THREE.Vector2(0, 0) },
            uColorLime: { value: new THREE.Color(isLight ? 0x4d7c0f : 0xa3e635) },
            uColorSilver: { value: new THREE.Color(isLight ? 0x3f3f46 : 0xe4e4e7) },
            uColorCyan: { value: new THREE.Color(isLight ? 0x0284c7 : 0x38bdf8) },
            uColorAmber: { value: new THREE.Color(isLight ? 0xc2410c : 0xfb923c) },
            uAccentShift: { value: 0 },
            uIsLight: { value: isLight ? 1.0 : 0.0 },
          },
          vertexShader: PARTICLE_VERTEX_SHADER,
          fragmentShader: PARTICLE_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
        });

        const memojiPoints = new THREE.Points(particleGeo, particleMat);
        memojiPoints.frustumCulled = false;
        scene.add(memojiPoints);

        // Ambient atmospheric deep-space dust layer
        const ambientCount = 420;
        const ambPos = new Float32Array(ambientCount * 3);
        const ambSeed = new Float32Array(ambientCount * 3);
        for (let i = 0; i < ambientCount; i++) {
          ambPos[i * 3] = (hash31(i, 1.3, 4.1) - 0.5) * 18;
          ambPos[i * 3 + 1] = (hash31(2.7, i, 6.9) - 0.5) * 13;
          ambPos[i * 3 + 2] = -6.0 + hash31(5.1, 8.3, i) * 7.2;
          ambSeed[i * 3] = hash31(i * 1.7, 3.1, 9.2);
          ambSeed[i * 3 + 1] = hash31(7.4, i * 0.9, 2.3);
          ambSeed[i * 3 + 2] = hash31(4.2, 6.8, i * 1.3);
        }
        const ambientGeo = new THREE.BufferGeometry();
        ambientGeo.setAttribute("position", new THREE.BufferAttribute(ambPos, 3));
        ambientGeo.setAttribute("aSeed", new THREE.BufferAttribute(ambSeed, 3));
        geometries.push(ambientGeo);

        ambientMat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uPage: { value: 0 },
            uPixelRatio: { value: dpr },
            uPointerWorld: { value: new THREE.Vector3(0, 0, 0) },
            uColorA: { value: new THREE.Color(isLight ? 0x52525b : 0x71717a) },
            uColorB: { value: new THREE.Color(isLight ? 0x4d7c0f : 0xa3e635) },
          },
          vertexShader: AMBIENT_VERTEX_SHADER,
          fragmentShader: AMBIENT_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
        });

        const ambientPoints = new THREE.Points(ambientGeo, ambientMat);
        ambientPoints.frustumCulled = false;
        scene.add(ambientPoints);

        // 3D Monumental "DIORHC+" typography plane occluded physically behind Memoji
        const monolithCanvas = document.createElement("canvas");
        monolithCanvas.width = 2048;
        monolithCanvas.height = 512;
        drawMonolithCanvas(monolithCanvas, isLight);

        monolithTex = new THREE.CanvasTexture(monolithCanvas);
        monolithTex.colorSpace = THREE.SRGBColorSpace;
        monolithTex.anisotropy = 4;
        monolithTex.needsUpdate = true;

        const monolithGeo = new THREE.PlaneGeometry(1, 0.25);
        geometries.push(monolithGeo);
        monolithMat = new THREE.ShaderMaterial({
          vertexShader: MONOLITH_VERTEX_SHADER,
          fragmentShader: MONOLITH_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          uniforms: {
            uMap: { value: monolithTex },
            uReveal: { value: 0 },
            uOpacity: { value: 0 },
            uTime: { value: 0 },
            uAccent: {
              value: new THREE.Color(isLight ? 0x3f680c : 0xa3e635),
            },
            uIsLight: { value: isLight ? 1.0 : 0.0 },
          },
        });
        const monolithMesh = new THREE.Mesh(monolithGeo, monolithMat);
        monolithMesh.position.set(0, 0, -1.65);
        monolithMesh.visible = false;
        scene.add(monolithMesh);

        document.fonts?.ready
          ?.then(() => {
            if (cancelled || !ctxRef.current || !monolithTex) return;
            const curLight =
              document.documentElement.getAttribute("data-theme") === "light";
            drawMonolithCanvas(monolithCanvas, curLight);
            monolithTex.needsUpdate = true;
          })
          .catch(() => {});

        // Post-processing pipeline
        renderTarget = new THREE.WebGLRenderTarget(
          Math.max(Math.round(vw * dpr), 2),
          Math.max(Math.round(vh * dpr), 2),
          {
            type: THREE.HalfFloatType,
            samples: renderer.capabilities.isWebGL2 ? 4 : 0,
          }
        );

        composer = new EffectComposer(renderer, renderTarget);
        composer.setPixelRatio(dpr);
        composer.setSize(vw, vh);

        const renderPass = new RenderPass(scene, camera);
        composer.addPass(renderPass);

        const bloomPass = new UnrealBloomPass(
          new THREE.Vector2(vw, vh),
          isLight ? 0.04 : 0.34,
          isLight ? 0.32 : 0.52,
          isLight ? 0.94 : 0.72
        );
        composer.addPass(bloomPass);

        const postPass = new ShaderPass(CinematicPostShader);
        postPass.uniforms.uGrain.value = isLight ? 0.008 : 0.015;
        postPass.uniforms.uVignette.value = isLight ? 0.08 : 0.34;
        postPass.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;
        composer.addPass(postPass);

        const outputPass = new OutputPass();
        composer.addPass(outputPass);

        ctxRef.current = {
          scene,
          sculptMat,
          rimUniforms,
          particleMat,
          ambientMat,
          monolithCanvas,
          monolithTex,
          monolithMat,
          bloomPass,
          postPass,
          composer,
          rim: rimLight,
          backRim,
          fill: fillLight,
          ambient,
        };

        // Compute resting Hero slot coordinates relative to sticky stage (scroll-invariant)
        let heroAnchorX = vw >= 1024 ? 1.05 : 0;
        let heroAnchorY = 0;
        let heroScale = vw >= 1024 ? 0.95 : 0.65;
        let centerScale = heroScale * (vw >= 1024 ? 1.22 : 1.32);
        let centerY = vw >= 1024 ? 0.06 : 0.12;
        let stickyDist = vh * 1.25;
        let monoBaseW = 6.0;

        const syncHeroAnchor = () => {
          const homeEl = document.getElementById("home");
          stickyDist = Math.max(
            (homeEl?.offsetHeight ?? vh * 2.25) - vh,
            vh * 0.9
          );
          centerY = vw >= 1024 ? 0.06 : 0.12;

          const visHAtMono = 2 * Math.tan((fov * Math.PI) / 360) * (baseCamZ + 1.65);
          const visWAtMono = visHAtMono * (vw / vh);
          monoBaseW = clamp(visWAtMono * 0.94, 1.35, 8.8);
          monolithMesh.scale.set(monoBaseW, monoBaseW, 1);

          const slot = getHeroSlot();
          if (!slot) return;
          const r = slot.getBoundingClientRect();
          if (r.width < 10 || r.height < 10) return;

          const stage = getHeroStage();
          let cx = r.left + r.width / 2;
          let cy = r.top + r.height / 2;
          if (stage) {
            const sr = stage.getBoundingClientRect();
            cx = r.left - sr.left + r.width / 2;
            cy = r.top - sr.top + r.height / 2;
          } else if (window.scrollY < 4) {
            cy = r.top + window.scrollY + r.height / 2;
          }
          const slotPx = Math.min(r.width, r.height);

          const visH = 2 * Math.tan((fov * Math.PI) / 360) * baseCamZ;
          const visW = visH * (vw / vh);

          heroAnchorX = ((cx / vw) * 2 - 1) * (visW / 2);
          heroAnchorY = -((cy / vh) * 2 - 1) * (visH / 2);
          heroScale = ((slotPx / vh) * visH * 0.85) / 2.38;
          centerScale = heroScale * (vw >= 1024 ? 1.22 : 1.32);
        };

        const rebindSlotObserver = () => {
          slotResizeObs?.disconnect();
          const slot = getHeroSlot();
          if (slot) {
            syncHeroAnchor();
            slotResizeObs = new ResizeObserver(() => {
              syncHeroAnchor();
              if (prefersReducedMotion && composer) composer.render();
            });
            slotResizeObs.observe(slot);
          }
        };

        rebindSlotObserver();
        unsubSlot = subscribeHeroSlot(rebindSlotObserver);

        // Apply initial hero transform & render first frame immediately
        pivot.position.set(heroAnchorX, heroAnchorY, 0);
        pivot.scale.setScalar(heroScale);
        meshGroup.rotation.y = heroSpinState.yaw;
        meshGroup.rotation.x = heroSpinState.pitch;
        composer.render();
        setWorldReady(true);

        const handleResize = () => {
          if (!renderer || !composer) return;
          vw = Math.max(window.innerWidth, 320);
          vh = Math.max(window.innerHeight, 320);
          dpr = Math.min(window.devicePixelRatio || 1, vw < 768 ? 1.5 : 1.75);

          camera.aspect = vw / vh;
          camera.updateProjectionMatrix();
          renderer.setPixelRatio(dpr);
          renderer.setSize(vw, vh, false);
          composer.setPixelRatio(dpr);
          composer.setSize(vw, vh);
          bloomPass.resolution.set(vw, vh);
          particleMat!.uniforms.uPixelRatio.value = dpr;
          ambientMat!.uniforms.uPixelRatio.value = dpr;
          syncHeroAnchor();

          if (prefersReducedMotion) {
            composer.render();
          }
        };

        window.addEventListener("resize", handleResize, { passive: true });
        cleanupFns.push(() => window.removeEventListener("resize", handleResize));

        const onWindowPointerMove = (e: PointerEvent) => {
          const nx = clamp((e.clientX / Math.max(vw, 1)) * 2 - 1, -1, 1);
          const ny = clamp((e.clientY / Math.max(vh, 1)) * 2 - 1, -1, 1);
          const visH = 2 * Math.tan((fov * Math.PI) / 360) * baseCamZ;
          const visW = visH * (vw / vh);
          pointerWorldRef.current = {
            x: nx * (visW / 2),
            y: -ny * (visH / 2),
          };

          if (prefersReducedMotion || heroSpinState.dragging) return;
          const slot = getHeroSlot();
          let dxNorm = nx;
          let dyNorm = ny;
          if (slot) {
            const rect = slot.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            dxNorm = clamp((e.clientX - cx) / Math.max(vw * 0.45, 260), -1, 1);
            dyNorm = clamp((e.clientY - cy) / Math.max(vh * 0.45, 260), -1, 1);
          }
          pointerTargetRef.current = {
            yaw: dxNorm * 0.3,
            pitch: dyNorm * 0.16,
          };
        };

        window.addEventListener("pointermove", onWindowPointerMove, { passive: true });
        cleanupFns.push(() =>
          window.removeEventListener("pointermove", onWindowPointerMove)
        );

        // Under reduced motion: keep single crisp resting Hero frame and fade out on scroll
        if (prefersReducedMotion) {
          setAssemblyPercent(100);
          setBootComplete(true);
          monolithMesh.visible = false;
          pivot.position.set(heroAnchorX, heroAnchorY, 0);
          pivot.scale.setScalar(heroScale);
          meshGroup.rotation.y = heroSpinState.yaw;
          meshGroup.rotation.x = heroSpinState.pitch;
          postPass.uniforms.uGrain.value = 0;
          postPass.uniforms.uChromatic.value = 0;
          composer.render();
          setWorldReady(true);
          const onReducedScroll = () => {
            const fadeOut = window.scrollY > vh * 0.55;
            canvas.style.opacity = fadeOut ? "0" : "1";
          };
          window.addEventListener("scroll", onReducedScroll, { passive: true });
          cleanupFns.push(() => window.removeEventListener("scroll", onReducedScroll));
          onReducedScroll();
          return;
        }

        let lastNow = performance.now();
        let prevScrollY = window.scrollY;
        const hasAnchor = Boolean(window.location.hash && window.location.hash.length > 1);
        const skipAssembly = hasAnchor || prevScrollY > stickyDist * 0.35;
        let assembly = skipAssembly ? 1 : 0;
        const assemblyStartAt = lastNow;
        let monoReveal = skipAssembly ? 1 : 0;
        let monoStartAt = 0;
        let monoBurstFired = skipAssembly;
        if (skipAssembly) {
          setAssemblyPercent(100);
          setBootComplete(true);
        } else {
          setAssemblyPercent(0);
        }

        let smoothIntro = clamp(prevScrollY / Math.max(stickyDist * 0.72, 1), 0, 1);
        let smoothMorph = clamp(
          (prevScrollY - stickyDist) / Math.max(vh * 0.88, 520),
          0,
          1
        );
        let smoothPage = clamp(
          prevScrollY / Math.max(document.documentElement.scrollHeight - vh, 1),
          0,
          1
        );
        let smoothVel = 0;
        let smoothCamX = 0;
        let smoothCamY = 0;
        let smoothAccentShift = 0;
        let smoothImpulse = 0;
        let smoothChapter = 0;
        let smoothProjectProgress = 0;
        let smoothCoreBoost = 0;
        let coreAngle = 0;
        const smoothPointerWorld = new THREE.Vector3(0, 0, 0);

        const computeChapterTarget = (sy: number): number => {
          const aboutTop = document.getElementById("about")?.offsetTop ?? vh * 2.25;
          const projectsTop =
            document.getElementById("projects")?.offsetTop ?? aboutTop + vh;
          const skillsTop =
            document.getElementById("skills")?.offsetTop ?? projectsTop + vh;
          const reviewsTop =
            document.getElementById("reviews")?.offsetTop ?? skillsTop + vh;

          const projectsHoldEnd = Math.max(projectsTop, skillsTop - vh * 0.95);
          const anchor = sy + vh * 0.45;
          if (anchor <= aboutTop) return 0;
          if (anchor <= projectsTop) {
            return clamp((anchor - aboutTop) / Math.max(projectsTop - aboutTop, 1), 0, 1);
          }
          if (anchor <= projectsHoldEnd) {
            return 1;
          }
          if (anchor <= skillsTop) {
            return 1 + clamp((anchor - projectsHoldEnd) / Math.max(skillsTop - projectsHoldEnd, 1), 0, 1);
          }
          if (anchor <= reviewsTop) {
            return 2 + clamp((anchor - skillsTop) / Math.max(reviewsTop - skillsTop, 1), 0, 1);
          }
          return 3;
        };

        // Render initial frame synchronously before notifying readiness
        const initIntroEase = smoothstep(0, 1, smoothIntro);
        const initAssemblyMorph = (1 - assembly) * 0.82;
        pivot.position.set(
          lerp(0, heroAnchorX, initIntroEase),
          lerp(centerY, heroAnchorY, initIntroEase),
          0
        );
        pivot.scale.setScalar(lerp(centerScale, heroScale, initIntroEase));
        rimUniforms.uDissolve.value = Math.max(
          smoothstep(0.05, 0.92, 1 - assembly),
          smoothstep(0.05, 0.7, smoothMorph)
        );
        particleMat.uniforms.uMorph.value = Math.max(initAssemblyMorph, smoothMorph);
        particleMat.uniforms.uPivotPos.value.copy(pivot.position);
        particleMat.uniforms.uPivotScale.value = pivot.scale.x;
        composer.render();
        setWorldReady(true);

        const animate = (now: number) => {
          rafId = requestAnimationFrame(animate);
          if (document.hidden || !composer) return;

          const dt = Math.min(Math.max((now - lastNow) / 1000, 0.001), 0.05);
          lastNow = now;
          const tSec = now * 0.001;

          // Act 0 Beat 1: particle assembly convergence (00% -> 100%)
          if (assembly < 1) {
            const rawA = clamp((now - assemblyStartAt) / 1050, 0, 1);
            assembly = smoothstep(0, 1, rawA);
            setAssemblyPercent(Math.round(assembly * 100));
            if (assembly >= 1) {
              setBootComplete(true);
            }
          }

          // Act 0 Beat 2: center-out laser shockwave once Memoji locks in
          if (!monoBurstFired && assembly >= 0.88) {
            monoBurstFired = true;
            monoStartAt = now;
            if (window.scrollY < 80) {
              worldTelemetry.impulse = Math.max(worldTelemetry.impulse, 0.92);
              worldTelemetry.impulseX = 0;
              worldTelemetry.impulseY = 0;
            }
          }
          if (monoStartAt > 0 && monoReveal < 1) {
            const rawR = clamp((now - monoStartAt) / 920, 0, 1);
            monoReveal = 1 - Math.pow(1 - rawR, 3);
          }

          const scrollY = window.scrollY;
          const maxScroll = Math.max(
            document.documentElement.scrollHeight - vh,
            1
          );
          const targetIntro = clamp(
            scrollY / Math.max(stickyDist * 0.72, 1),
            0,
            1
          );
          const targetMorph = clamp(
            (scrollY - stickyDist) / Math.max(vh * 0.88, 520),
            0,
            1
          );
          const targetPage = clamp(scrollY / maxScroll, 0, 1);

          const damp = 1 - Math.exp(-7.5 * dt);
          smoothIntro += (targetIntro - smoothIntro) * damp;
          smoothMorph += (targetMorph - smoothMorph) * damp;
          smoothPage += (targetPage - smoothPage) * damp;

          const rawVel = Math.abs(scrollY - prevScrollY) / Math.max(dt * 1000, 8);
          prevScrollY = scrollY;
          smoothVel +=
            (clamp(rawVel / 3.2, 0, 1) - smoothVel) * (1 - Math.exp(-10 * dt));

          // 360° interactive spin inertia & cursor follow
          const st = heroSpinState;
          if (!st.dragging) {
            st.yaw += st.velYaw;
            st.pitch = clamp(st.pitch + st.velPitch, -0.65, 0.65);
            st.velYaw *= 0.93;
            st.velPitch *= 0.91;

            const idleMs = now - st.lastInteractAt;
            if (idleMs > 3500 || st.lastInteractAt === 0) {
              const twoPi = Math.PI * 2;
              let diffYaw = (pointerTargetRef.current.yaw - st.yaw) % twoPi;
              if (diffYaw > Math.PI) diffYaw -= twoPi;
              if (diffYaw < -Math.PI) diffYaw += twoPi;
              st.yaw += diffYaw * 0.06;
              st.pitch += (pointerTargetRef.current.pitch - st.pitch) * 0.06;
            }
          }

          // 3-Act Choreography: Centerpiece (0) -> Hero Right Slot (1) -> Particle Explosion (2)
          const introEase = smoothstep(0, 1, smoothIntro);
          const dissolveCenterBlend = smoothstep(0.0, 0.56, smoothMorph);
          const floatY = Math.sin(tSec * 1.4) * 0.035 * (1 - dissolveCenterBlend);

          const baseX = lerp(0, heroAnchorX, introEase);
          const baseY = lerp(centerY, heroAnchorY, introEase);
          const baseS = lerp(centerScale, heroScale, introEase);

          const pivotX = lerp(baseX, 0, dissolveCenterBlend);
          const pivotY = lerp(baseY, 0, dissolveCenterBlend) + floatY;
          const pivotScale = lerp(baseS, heroScale * 1.14, dissolveCenterBlend);

          const cinematicYaw =
            Math.sin(introEase * Math.PI) * (vw >= 1024 ? -0.34 : 0.24);
          const totalYaw = st.yaw + cinematicYaw;

          pivot.position.set(pivotX, pivotY, 0);
          pivot.scale.setScalar(pivotScale);
          meshGroup.rotation.y = totalYaw;
          meshGroup.rotation.x = st.pitch;

          const assemblyMorph = (1 - assembly) * 0.82;
          const assemblyDissolve = smoothstep(0.05, 0.92, 1 - assembly);
          const effectiveMorph = Math.max(assemblyMorph, smoothMorph);
          const effectiveDissolve = Math.max(
            assemblyDissolve,
            smoothstep(0.05, 0.70, smoothMorph)
          );

          rimUniforms.uDissolve.value = effectiveDissolve;
          rimUniforms.uTime.value = tSec;
          meshGroup.visible = effectiveDissolve < 0.995;

          // 3D Monumental PORTFOLIO backdrop reveals center-out after Memoji locks, then recedes in Act 1
          const monoOpacity =
            (1 - smoothstep(0.04, 0.56, smoothIntro)) *
            (1 - smoothstep(0.0, 0.15, smoothMorph));
          monolithMat!.uniforms.uReveal.value = monoReveal;
          monolithMat!.uniforms.uOpacity.value = monoOpacity;
          monolithMat!.uniforms.uTime.value = tSec;
          monolithMesh.visible = monoReveal > 0.002 && monoOpacity > 0.004;
          const revealScaleX = lerp(0.93, 1.0, monoReveal);
          const revealZ = lerp(-2.15, -1.65, monoReveal);
          const monoScale = 1 + smoothIntro * 0.18;
          monolithMesh.position.set(
            pointerWorldRef.current.x * -0.04,
            centerY + pointerWorldRef.current.y * -0.02,
            revealZ - smoothIntro * 1.35
          );
          monolithMesh.scale.set(
            monoBaseW * monoScale * revealScaleX,
            monoBaseW * monoScale,
            1
          );

          smoothPointerWorld.x +=
            (pointerWorldRef.current.x - smoothPointerWorld.x) * 0.1;
          smoothPointerWorld.y +=
            (pointerWorldRef.current.y - smoothPointerWorld.y) * 0.1;

          // Live accent tint, section chapter morph, per-project progress, core boost & shockwave damping
          const targetChapter = computeChapterTarget(scrollY);
          smoothChapter +=
            (targetChapter - smoothChapter) * (1 - Math.exp(-5.2 * dt));

          smoothProjectProgress +=
            (worldTelemetry.projectProgress - smoothProjectProgress) *
            (1 - Math.exp(-6.5 * dt));

          // Auto-shift 3D atmosphere across project slides when user isn't hovering a card
          const pIdxLow = Math.floor(clamp(smoothProjectProgress, 0, 3));
          const pIdxHigh = Math.min(pIdxLow + 1, 3);
          const pFrac = clamp(smoothProjectProgress - pIdxLow, 0, 1);
          const PROJ_ACCENTS = [0.15, 1.0, -0.85, 0.65];
          const slideAccent = lerp(PROJ_ACCENTS[pIdxLow], PROJ_ACCENTS[pIdxHigh], pFrac);
          const projWeight = 1 - clamp(Math.abs(smoothChapter - 1), 0, 1);
          const effectiveTargetAccent = lerp(
            worldTelemetry.targetAccentShift,
            slideAccent,
            Math.abs(worldTelemetry.targetAccentShift) > 0.05 ? 0.35 : projWeight
          );

          smoothAccentShift +=
            (effectiveTargetAccent - smoothAccentShift) *
            (1 - Math.exp(-4.5 * dt));
          smoothCoreBoost +=
            (worldTelemetry.coreBoost - smoothCoreBoost) *
            (1 - Math.exp(-6.0 * dt));
          coreAngle += dt * (0.45 + smoothCoreBoost * 1.45);

          worldTelemetry.impulse *= Math.exp(-2.6 * dt);
          if (worldTelemetry.impulse < 0.002) worldTelemetry.impulse = 0;
          smoothImpulse +=
            (worldTelemetry.impulse - smoothImpulse) * (1 - Math.exp(-12 * dt));

          const curVisH = 2 * Math.tan((fov * Math.PI) / 360) * baseCamZ;
          const curVisW = curVisH * (vw / vh);

          particleMat!.uniforms.uMorph.value = effectiveMorph;
          particleMat!.uniforms.uChapter.value = smoothChapter;
          particleMat!.uniforms.uProjectProgress.value = smoothProjectProgress;
          particleMat!.uniforms.uCoreAngle.value = coreAngle;
          particleMat!.uniforms.uCoreBoost.value = smoothCoreBoost;
          particleMat!.uniforms.uCoreOffset.value.set(
            (vw >= 1024 ? 1.35 : 0) * smoothstep(0.05, 0.75, smoothMorph),
            0
          );
          particleMat!.uniforms.uPage.value = smoothPage;
          particleMat!.uniforms.uTime.value = tSec;
          particleMat!.uniforms.uHeroYaw.value = totalYaw;
          particleMat!.uniforms.uHeroPitch.value = st.pitch;
          particleMat!.uniforms.uPivotPos.value.set(pivotX, pivotY, 0);
          particleMat!.uniforms.uPivotScale.value = pivotScale;
          particleMat!.uniforms.uPointerWorld.value.copy(smoothPointerWorld);
          particleMat!.uniforms.uImpulse.value = smoothImpulse;
          particleMat!.uniforms.uImpulseOrigin.value.set(
            worldTelemetry.impulseX * (curVisW / 2),
            worldTelemetry.impulseY * (curVisH / 2)
          );
          particleMat!.uniforms.uAccentShift.value = smoothAccentShift;

          ambientMat!.uniforms.uTime.value = tSec;
          ambientMat!.uniforms.uPage.value = smoothPage;
          ambientMat!.uniforms.uPointerWorld.value.copy(smoothPointerWorld);

          const limeCol = particleMat!.uniforms.uColorLime.value as import("three").Color;
          const cyanCol = particleMat!.uniforms.uColorCyan.value as import("three").Color;
          const amberCol = particleMat!.uniforms.uColorAmber.value as import("three").Color;
          const ambColorB = ambientMat!.uniforms.uColorB.value as import("three").Color;
          if (smoothAccentShift >= 0) {
            ambColorB.copy(limeCol).lerp(cyanCol, smoothAccentShift);
          } else {
            ambColorB.copy(limeCol).lerp(amberCol, -smoothAccentShift);
          }

          // Camera subtle cursor parallax + Act 0 close-up + Act 2 orbital arc
          const camDamp = 1 - Math.exp(-5.0 * dt);
          const targetCamX =
            (pointerWorldRef.current.x / 6) * 0.22 +
            Math.sin(smoothMorph * Math.PI) * 0.25;
          const targetCamY = (pointerWorldRef.current.y / 4) * 0.12;
          smoothCamX += (targetCamX - smoothCamX) * camDamp;
          smoothCamY += (targetCamY - smoothCamY) * camDamp;

          camera.position.set(
            smoothCamX,
            smoothCamY,
            baseCamZ -
              0.35 * (1 - introEase) -
              Math.sin(smoothMorph * Math.PI) * 0.8 +
              smoothPage * 0.35 -
              smoothImpulse * 0.14
          );
          camera.lookAt(0, 0, 0);

          // Scroll-velocity + scatter peak + shockwave optical RGB aberration (zero at rest)
          const velSplit = Math.max(smoothVel, Math.abs(worldTelemetry.scrollVelocity));
          const chapFrac = clamp(smoothChapter, 0, 2.999) % 1;
          const chapSc = Math.pow(Math.sin(chapFrac * Math.PI), 1.35);
          const projW = 1 - clamp(Math.abs(smoothChapter - 1), 0, 1);
          const projFrac = clamp(smoothProjectProgress, 0, 2.999) % 1;
          const projSc = Math.pow(Math.sin(projFrac * Math.PI), 1.45) * projW;
          const scatterPeak = Math.max(chapSc, projSc * 0.88) * smoothstep(0.2, 0.8, effectiveMorph);

          postPass.uniforms.uTime.value = tSec;
          postPass.uniforms.uChromatic.value =
            (velSplit > 0.01 ? velSplit * 0.004 : 0) +
            (smoothImpulse > 0.02 ? smoothImpulse * 0.0012 : 0) +
            scatterPeak * 0.0022;

          composer.render();
        };

        rafId = requestAnimationFrame(animate);
      } catch {
        setWorldReady(false);
        setWorldFallback(true);
        setAssemblyPercent(100);
        setBootComplete(true);
      }
    };

    if (isConstrained && !getWorldEnableRequested()) {
      setWorldFallback(true);
      setAssemblyPercent(100);
      setBootComplete(true);
      unsubEnable = subscribeWorldEnable(() => {
        unsubEnable?.();
        unsubEnable = null;
        setWorldFallback(false);
        void startWorld();
      });
    } else if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(() => void startWorld(), {
        timeout: 120,
      });
    } else {
      timeoutId = globalThis.setTimeout(() => void startWorld(), 16);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (idleId) window.cancelIdleCallback(idleId);
      if (timeoutId) globalThis.clearTimeout(timeoutId);
      unsubEnable?.();
      unsubSlot?.();
      slotResizeObs?.disconnect();
      cleanupFns.forEach((fn) => fn());
      ctxRef.current = null;
      setWorldReady(false);
      sculptMat?.dispose();
      particleMat?.dispose();
      ambientMat?.dispose();
      monolithMat?.dispose();
      monolithTex?.dispose();
      geometries.forEach((g) => g.dispose());
      renderTarget?.dispose();
      composer?.dispose();
      envRT?.dispose();
      pmrem?.dispose();
      renderer?.dispose();
    };
  }, [glbSrc, prefersReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full transition-opacity duration-500"
    />
  );
}
