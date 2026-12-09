import { clamp, hash31 } from "./math";
import { buildProjectIconAttributes } from "./projectIcons";
import {
  AMBIENT_FRAGMENT_SHADER,
  AMBIENT_VERTEX_SHADER,
  PARTICLE_FRAGMENT_SHADER,
  PARTICLE_VERTEX_SHADER,
} from "./shaders";
import { worldPalette } from "./theme";

type Three = typeof import("three");

/**
 * 9,982-vertex GPU particle morph cloud built from the memoji mesh: one point
 * per mesh vertex, carrying the target position of every later form (orbital
 * core, torus reactor, constellation ring, project icons).
 */
export function buildMemojiParticleGeometry(
  THREE: Three,
  srcGeo: import("three").BufferGeometry,
  aoValues: Float32Array | null
): import("three").BufferGeometry {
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

  const { pProj01, pProj23 } = buildProjectIconAttributes(count, pRand);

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
  particleGeo.setAttribute("aProj01", new THREE.BufferAttribute(pProj01, 4));
  particleGeo.setAttribute("aProj23", new THREE.BufferAttribute(pProj23, 4));
  particleGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 30);
  return particleGeo;
}

export function createParticleMaterial(
  THREE: Three,
  isLight: boolean,
  dpr: number,
  vw: number
): import("three").ShaderMaterial {
  const pal = worldPalette(isLight);
  return new THREE.ShaderMaterial({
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
      uColorLime: { value: new THREE.Color(pal.particles.lime) },
      uColorSilver: { value: new THREE.Color(pal.particles.silver) },
      uColorCyan: { value: new THREE.Color(pal.particles.cyan) },
      uColorAmber: { value: new THREE.Color(pal.particles.amber) },
      uAccentShift: { value: 0 },
      uIsLight: { value: isLight ? 1.0 : 0.0 },
    },
    vertexShader: PARTICLE_VERTEX_SHADER,
    fragmentShader: PARTICLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

/** Ambient atmospheric deep-space dust layer. */
export function createAmbientDust(THREE: Three, isLight: boolean, dpr: number) {
  const pal = worldPalette(isLight);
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

  const ambientMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPage: { value: 0 },
      uPixelRatio: { value: dpr },
      uPointerWorld: { value: new THREE.Vector3(0, 0, 0) },
      uColorA: { value: new THREE.Color(pal.dust.a) },
      uColorB: { value: new THREE.Color(pal.dust.b) },
    },
    vertexShader: AMBIENT_VERTEX_SHADER,
    fragmentShader: AMBIENT_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
  });

  const ambientPoints = new THREE.Points(ambientGeo, ambientMat);
  ambientPoints.frustumCulled = false;
  return { ambientGeo, ambientMat, ambientPoints };
}
