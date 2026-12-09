// One palette per theme for every themed value in the world, read when the
// scene is built and again on every theme switch, so the two never drift.

export interface WorldPalette {
  bg: number;
  fogDensity: number;
  envIntensity: number;
  sculpt: {
    color: number;
    metalness: number;
    roughness: number;
    clearcoat: number;
    clearcoatRoughness: number;
  };
  rimColor: number;
  rimStrength: number;
  lights: {
    ambient: number;
    fill: number;
    rim: number;
    rimIntensity: number;
    backRim: number;
    backRimIntensity: number;
  };
  particles: { lime: number; silver: number; cyan: number; amber: number };
  dust: { a: number; b: number };
  bloom: { strength: number; radius: number; threshold: number };
  post: { grain: number; vignette: number };
  monolithAccent: number;
}

const DARK: WorldPalette = {
  bg: 0x09090b,
  fogDensity: 0.045,
  envIntensity: 1.15,
  sculpt: {
    color: 0x5c6373,
    metalness: 0.56,
    roughness: 0.34,
    clearcoat: 0.28,
    clearcoatRoughness: 0.26,
  },
  rimColor: 0xa3e635,
  rimStrength: 0.32,
  lights: {
    ambient: 0.42,
    fill: 0xd4d4d8,
    rim: 0xa3e635,
    rimIntensity: 2.6,
    backRim: 0xa1a1aa,
    backRimIntensity: 0.95,
  },
  particles: { lime: 0xa3e635, silver: 0xe4e4e7, cyan: 0x38bdf8, amber: 0xfb923c },
  dust: { a: 0x71717a, b: 0xa3e635 },
  bloom: { strength: 0.34, radius: 0.52, threshold: 0.72 },
  post: { grain: 0.015, vignette: 0.34 },
  monolithAccent: 0xa3e635,
};

const LIGHT: WorldPalette = {
  bg: 0xf4f5f6,
  fogDensity: 0.036,
  envIntensity: 1.2,
  sculpt: {
    color: 0x7c8494,
    metalness: 0.48,
    roughness: 0.32,
    clearcoat: 0.24,
    clearcoatRoughness: 0.28,
  },
  rimColor: 0x4d7c0f,
  rimStrength: 0.22,
  lights: {
    ambient: 0.72,
    fill: 0xe2e8f0,
    rim: 0x4d7c0f,
    rimIntensity: 1.4,
    backRim: 0xcbd5e1,
    backRimIntensity: 0.65,
  },
  particles: { lime: 0x2f5404, silver: 0x111113, cyan: 0x0284c7, amber: 0xc2410c },
  dust: { a: 0x52525b, b: 0x3f680c },
  bloom: { strength: 0.04, radius: 0.32, threshold: 0.94 },
  post: { grain: 0.008, vignette: 0.08 },
  monolithAccent: 0x3f680c,
};

export function worldPalette(isLight: boolean): WorldPalette {
  return isLight ? LIGHT : DARK;
}

/** Everything a theme switch touches, kept once the scene is built. */
export interface ThemeSyncContext {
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
  bloomPass: import("./postfx").BloomOnlyPass;
  postPass: import("./postfx").FinalPass;
  composer: import("three/examples/jsm/postprocessing/EffectComposer.js").EffectComposer;
  rim: import("three").DirectionalLight;
  backRim: import("three").DirectionalLight;
  fill: import("three").DirectionalLight;
  ambient: import("three").AmbientLight;
}

/**
 * Re-themes a built scene in place: background, fog, materials, lights,
 * particles and post-processing. The monolith texture is redrawn by the
 * caller (its canvas code lives with the shaders, loaded only with the scene).
 */
export function applyWorldTheme(
  THREE: typeof import("three"),
  ctx: ThemeSyncContext,
  isLight: boolean
): void {
  const pal = worldPalette(isLight);

  if (ctx.scene.background && (ctx.scene.background as import("three").Color).isColor) {
    (ctx.scene.background as import("three").Color).setHex(pal.bg);
  }
  if (ctx.scene.fog && (ctx.scene.fog as import("three").FogExp2).isFogExp2) {
    const fog = ctx.scene.fog as import("three").FogExp2;
    fog.color.setHex(pal.bg);
    fog.density = pal.fogDensity;
  }

  ctx.scene.environmentIntensity = pal.envIntensity;
  ctx.sculptMat.color.setHex(pal.sculpt.color);
  ctx.sculptMat.metalness = pal.sculpt.metalness;
  ctx.sculptMat.roughness = pal.sculpt.roughness;
  ctx.sculptMat.clearcoat = pal.sculpt.clearcoat;
  ctx.sculptMat.clearcoatRoughness = pal.sculpt.clearcoatRoughness;

  ctx.rimUniforms.uRimColor.value.setHex(pal.rimColor);
  ctx.rimUniforms.uRimStrength.value = pal.rimStrength;

  ctx.rim.color.setHex(pal.lights.rim);
  ctx.rim.intensity = pal.lights.rimIntensity;
  ctx.backRim.color.setHex(pal.lights.backRim);
  ctx.backRim.intensity = pal.lights.backRimIntensity;
  ctx.fill.color.setHex(pal.lights.fill);
  ctx.ambient.intensity = pal.lights.ambient;

  const blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;

  ctx.particleMat.uniforms.uColorLime.value.setHex(pal.particles.lime);
  ctx.particleMat.uniforms.uColorSilver.value.setHex(pal.particles.silver);
  ctx.particleMat.uniforms.uColorCyan.value.setHex(pal.particles.cyan);
  ctx.particleMat.uniforms.uColorAmber.value.setHex(pal.particles.amber);
  ctx.particleMat.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;
  ctx.particleMat.blending = blending;
  ctx.particleMat.needsUpdate = true;

  ctx.ambientMat.uniforms.uColorA.value.setHex(pal.dust.a);
  ctx.ambientMat.uniforms.uColorB.value.setHex(pal.dust.b);
  ctx.ambientMat.blending = blending;
  ctx.ambientMat.needsUpdate = true;

  ctx.bloomPass.strength = pal.bloom.strength;
  ctx.bloomPass.radius = pal.bloom.radius;
  ctx.bloomPass.threshold = pal.bloom.threshold;

  ctx.postPass.uniforms.uGrain.value = pal.post.grain;
  ctx.postPass.uniforms.uVignette.value = pal.post.vignette;
  ctx.postPass.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;

  ctx.monolithMat.uniforms.uAccent.value.setHex(pal.monolithAccent);
  ctx.monolithMat.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;
}
