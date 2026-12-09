import {
  Color,
  RawShaderMaterial,
  Vector2,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

// Same values as BLUR_X/Y (missing from its typings).
const BLUR_X = new Vector2(1, 0);
const BLUR_Y = new Vector2(0, 1);

/**
 * UnrealBloomPass without its last step. The stock pass ends by drawing the
 * bloom additively over the full-resolution scene buffer; here that blend is
 * done inside FinalPass instead, saving one full-screen pass per frame.
 * Bright-pass, mip blurs and composite are the stock materials, unchanged, so
 * the glow looks exactly the same.
 */
export class BloomOnlyPass extends UnrealBloomPass {
  /** Result: rgb * a is the bloom to add over the scene. */
  get bloomTexture() {
    return this.renderTargetsHorizontal[0].texture;
  }

  private quad = new FullScreenQuad();
  private savedClear = new Color();

  constructor(...args: ConstructorParameters<typeof UnrealBloomPass>) {
    super(...args);
    this.needsSwap = false;
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget
  ): void {
    renderer.getClearColor(this.savedClear);
    const savedAlpha = renderer.getClearAlpha();
    const savedAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);

    // 1. Bright areas
    const hp = this.highPassUniforms as Record<string, { value: unknown }>;
    hp.tDiffuse.value = readBuffer.texture;
    hp.luminosityThreshold.value = this.threshold;
    this.quad.material = this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    this.quad.render(renderer);

    // 2. Separable blur down the mip chain
    let input = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const mat = this.separableBlurMaterials[i];
      this.quad.material = mat;
      mat.uniforms.colorTexture.value = input.texture;
      mat.uniforms.direction.value = BLUR_X;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      this.quad.render(renderer);

      mat.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      mat.uniforms.direction.value = BLUR_Y;
      renderer.setRenderTarget(this.renderTargetsVertical[i]);
      renderer.clear();
      this.quad.render(renderer);

      input = this.renderTargetsVertical[i];
    }

    // 3. Composite the mips (half resolution); FinalPass adds it to the scene.
    const comp = this.compositeMaterial;
    this.quad.material = comp;
    comp.uniforms.bloomStrength.value = this.strength;
    comp.uniforms.bloomRadius.value = this.radius;
    comp.uniforms.bloomTintColors.value = this.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]);
    renderer.clear();
    this.quad.render(renderer);

    renderer.setClearColor(this.savedClear, savedAlpha);
    renderer.autoClear = savedAutoClear;
  }

  override dispose(): void {
    super.dispose();
    this.quad.dispose();
  }
}

/**
 * One full-screen pass replacing "bloom blend + cinematic ShaderPass +
 * OutputPass": scene + bloom, chromatic split, film grain and vignette in
 * linear HDR, then ACES filmic tone mapping and sRGB encoding — the same
 * operations in the same order as the three separate passes did.
 */
export class FinalPass extends Pass {
  readonly material: RawShaderMaterial;
  readonly uniforms: {
    tDiffuse: { value: unknown };
    tBloom: { value: unknown };
    uBloom: { value: number };
    uTime: { value: number };
    uChromatic: { value: number };
    uGrain: { value: number };
    uVignette: { value: number };
    uIsLight: { value: number };
    toneMappingExposure: { value: number };
  };

  private quad: FullScreenQuad;
  private bloom: BloomOnlyPass;

  constructor(bloom: BloomOnlyPass) {
    super();
    this.bloom = bloom;
    this.uniforms = {
      tDiffuse: { value: null },
      tBloom: { value: null },
      uBloom: { value: 1 },
      uTime: { value: 0 },
      uChromatic: { value: 0 },
      uGrain: { value: 0.015 },
      uVignette: { value: 0.34 },
      uIsLight: { value: 0 },
      toneMappingExposure: { value: 1 },
    };
    this.material = new RawShaderMaterial({
      name: "FinalPass",
      uniforms: this.uniforms,
      // The renderer is set up with ACES + sRGB output; these are fixed.
      defines: { ACES_FILMIC_TONE_MAPPING: "", SRGB_TRANSFER: "" },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        precision highp float;
        uniform mat4 modelViewMatrix;
        uniform mat4 projectionMatrix;
        attribute vec3 position;
        attribute vec2 uv;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tDiffuse;
        uniform sampler2D tBloom;
        uniform float uBloom;
        uniform float uTime;
        uniform float uChromatic;
        uniform float uGrain;
        uniform float uVignette;
        uniform float uIsLight;
        varying vec2 vUv;

        #include <tonemapping_pars_fragment>
        #include <colorspace_pars_fragment>

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        // What the scene buffer held after the stock additive bloom blend
        // (SRC_ALPHA, ONE): scene + bloom.rgb * bloom.a.
        vec3 hdr(vec2 uv) {
          vec4 b = texture2D(tBloom, uv);
          return texture2D(tDiffuse, uv).rgb + b.rgb * b.a * uBloom;
        }

        void main() {
          vec2 centered = vUv - 0.5;
          float rDist = length(centered);

          vec3 col = hdr(vUv);

          if (uChromatic > 0.00008) {
            vec2 dir = normalize(centered + vec2(0.0001));
            vec2 shift = (dir * rDist + vec2(0.0, 0.45)) * uChromatic;
            float r = hdr(clamp(vUv + shift, 0.0, 1.0)).r;
            float b = hdr(clamp(vUv - shift, 0.0, 1.0)).b;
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

          col = ACESFilmicToneMapping(max(col, 0.0));
          gl_FragColor = sRGBTransferOETF(vec4(col, 1.0));
        }
      `,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget
  ): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tBloom.value = this.bloom.bloomTexture;
    this.uniforms.uBloom.value = this.bloom.enabled ? 1 : 0;
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
