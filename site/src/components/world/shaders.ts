// GLSL for the world's custom materials: the memoji particle cloud, the
// ambient dust and the "DIORHC+" monolith plane.

export const PARTICLE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aNormal;
  attribute vec4 aRandom;
  attribute float aDelay;
  attribute float aAo;
  attribute vec3 aCorePos;
  attribute vec3 aTorusPos;
  attribute vec3 aRingPos;
  attribute vec2 aFormMeta;
  attribute vec4 aProj01;
  attribute vec4 aProj23;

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
  varying float vProjFocus;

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

  void main() {
    float p = smoothstep(aDelay, aDelay + 0.34, uMorph);

    if (p <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vIgnite = 0.0;
      vMix = aRandom.w;
      vAo = aAo;
      vProjFocus = 0.0;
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

    // Chapter 2 (#projects): 4 vector-sampled 3D project sculptures driven by uProjectProgress
    float pz = (aRandom.z - 0.5) * 0.22;
    float plusBob = aRandom.w >= 0.78 ? sin(uTime * 2.2) * 0.035 : 0.0;
    vec3 yt = vec3(aProj01.x, aProj01.y + plusBob, pz);
    vec3 tg = vec3(aProj01.z, aProj01.w + plusBob, pz);
    vec3 dl = vec3(
      aProj23.x,
      aProj23.y + (aRandom.w >= 0.78 ? -fract(uTime * 0.45 + aRandom.y) * 0.14 : sin(uTime * 2.0) * 0.025),
      pz
    );
    vec3 dc = vec3(aProj23.z, aProj23.w + plusBob, pz);
    float p01 = smoothstep(0.0, 1.0, clamp(uProjectProgress, 0.0, 1.0));
    float p12 = smoothstep(0.0, 1.0, clamp(uProjectProgress - 1.0, 0.0, 1.0));
    float p23 = smoothstep(0.0, 1.0, clamp(uProjectProgress - 2.0, 0.0, 1.0));
    vec3 projShape = mix(mix(mix(yt, tg, p01), dl, p12), dc, p23);
    vec3 projLocal = rotateYX(projShape, sin(uTime * 0.42) * 0.16, cos(uTime * 0.30) * 0.06);
    projLocal.y += 0.16;
    projLocal.z -= 1.05;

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
    float projScatter = smoothstep(0.18, 0.50, sin(projFrac * 3.14159265)) * projWeight;
    float projSwirl = projScatter * 0.75;
    float totalScatter = clamp(max(chapScatter, projSwirl), 0.0, 1.0);

    float scAngle = totalScatter * (2.1 + aRandom.y * 2.4) + aRandom.x * 6.2831853;
    vec3 scDir = normalize(vec3(
      cos(scAngle) * (0.7 + aRandom.z * 0.8),
      sin(aRandom.y * 6.2831853 + totalScatter * 2.2) * 0.9,
      sin(scAngle) * (0.7 + aRandom.x * 0.8)
    ));
    float scRadius = chapScatter * (1.35 + aRandom.z * 1.55) + projSwirl * (1.0 - chapScatter) * (0.48 + aRandom.z * 0.58);
    chapterTarget = rotateYX(chapterTarget, totalScatter * 0.75 * (aRandom.w > 0.5 ? 1.0 : -1.0), totalScatter * 0.32);
    chapterTarget += scDir * scRadius;

    float ease = smoothstep(0.0, 1.0, p);
    vec3 worldPos = mix(startWorld + swirlOffset, chapterTarget + swirlOffset * (1.0 - ease * 0.85), pow(ease, 0.88));

    // Tactile cursor repulsion & glow boost (active only when pointer is hovering)
    vec2 toPointer = worldPos.xy - uPointerWorld.xy;
    float distSq = dot(toPointer, toPointer) + 0.04;
    float influence = smoothstep(0.65, 0.0, sqrt(distSq)) * smoothstep(0.18, 0.7, p) * clamp(uPointerWorld.z, 0.0, 1.0);
    worldPos.xy += normalize(toPointer + vec2(0.0001)) * influence * 0.16;
    worldPos.z += influence * 0.18;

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

    float projFocus = projWeight * smoothstep(0.45, 1.0, p);
    vProjFocus = projFocus;
    float fadeIn = smoothstep(0.0, 0.14, p);
    float settleAlpha = mix(0.96, mix(0.46, 0.72, uIsLight) + projFocus * mix(0.32, 0.24, uIsLight), smoothstep(0.45, 1.0, p));
    vAlpha = fadeIn * settleAlpha * (0.62 + aRandom.z * 0.38 + influence * 0.35 + waveBand * 0.35);

    float baseSize = mix(22.0, mix(11.2, 13.8, uIsLight), ease) * (0.62 + aRandom.z * 0.78 + influence * 0.45 + waveBand * 0.55) * (1.0 + totalScatter * 0.35 + projFocus * 0.12);
    gl_PointSize = clamp((baseSize * uPixelRatio) / max(-mvPos.z, 1.2), 1.4, 15.0);
  }
`;

export const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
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
  varying float vProjFocus;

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

    vec3 baseField = mix(uColorSilver, uColorCyan, smoothstep(0.58, 0.96, vMix));
    baseField = mix(baseField, activeAccent, smoothstep(0.62, 1.0, vMix));
    vec3 projField = mix(uColorSilver, activeAccent, smoothstep(0.75, 0.79, vMix));
    vec3 fieldCol = mix(baseField, projField, vProjFocus);
    vec3 col = mix(fieldCol * mix(0.75 + vAo * 0.35, 0.92, uIsLight), activeAccent * (uIsLight > 0.5 ? 0.95 : 1.45), vIgnite * 0.85);
    col += mix(vec3(0.18), vec3(0.0), uIsLight) * core;

    float lightAlphaBoost = mix(1.0, 1.38, uIsLight * vProjFocus);
    gl_FragColor = vec4(col, clamp(vAlpha * lightAlphaBoost * mix(soft, core, mix(0.35, 0.44, vProjFocus)), 0.0, 1.0));
  }
`;

export const AMBIENT_VERTEX_SHADER = /* glsl */ `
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

export const AMBIENT_FRAGMENT_SHADER = /* glsl */ `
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

export const MONOLITH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const MONOLITH_FRAGMENT_SHADER = /* glsl */ `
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
