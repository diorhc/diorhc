import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";
import { getPageLayoutMetrics } from "@/lib/activeSection";
import { type FrameState, ensureFrameState, onFrame } from "@/lib/frame";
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

import { computeChapterTarget } from "./world/chapters";
import { clamp, lerp, smoothstep } from "./world/math";
import { createResolutionGovernor } from "./world/resolution";
import { type ThemeSyncContext, applyWorldTheme, worldPalette } from "./world/theme";

/** Accent shift per project slide (allocated once, read every frame). */
const PROJ_ACCENTS = [0.15, 1.0, -0.85, 0.65] as const;

export function GlobalWebGLWorld() {
  const theme = useTheme();
  const prefersReducedMotion = useReducedMotion();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<ThemeSyncContext | null>(null);
  /** Forces full-rate rendering for a moment (theme change, resize, input). */
  const wakeRef = useRef<() => void>(() => {});
  const pointerWorldRef = useRef({ x: 0, y: 0, active: 0 });
  const pointerTargetRef = useRef({ yaw: 0, pitch: 0 });

  const meshSrc = withBase("models/memoji.bin");
  const glbSrc = withBase("models/memoji.glb");

  // Sync theme seamlessly across WebGL scene background, materials, particles & postprocessing
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    let cancelled = false;
    Promise.all([import("three"), import("./world/monolith")]).then(
      ([THREE, { drawMonolithCanvas }]) => {
        if (cancelled || !ctxRef.current) return;
        const isLight = theme === "light";
        applyWorldTheme(THREE, ctx, isLight);
        drawMonolithCanvas(ctx.monolithCanvas, isLight);
        ctx.monolithTex.needsUpdate = true;

        wakeRef.current();
        if (prefersReducedMotion) {
          ctx.composer.render();
        }
      }
    );
    // A newer theme (or unmount) wins over a still-pending import.
    return () => {
      cancelled = true;
    };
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
    let composer:
      | import("three/examples/jsm/postprocessing/EffectComposer.js").EffectComposer
      | null = null;
    let renderTarget: import("three").WebGLRenderTarget | null = null;
    let pmrem: import("three").PMREMGenerator | null = null;
    let envRT: import("three").WebGLRenderTarget | null = null;
    let sculptMat: import("three").MeshPhysicalMaterial | null = null;
    let particleMat: import("three").ShaderMaterial | null = null;
    let ambientMat: import("three").ShaderMaterial | null = null;
    let monolithMat: import("three").ShaderMaterial | null = null;
    let monolithTex: import("three").CanvasTexture | null = null;
    const geometries: Array<import("three").BufferGeometry> = [];
    let slotResizeObs: ResizeObserver | null = null;
    let unsubSlot: (() => void) | null = null;
    const cleanupFns: Array<() => void> = [];

    const startWorld = async () => {
      if (cancelled) return;
      try {
        const [
          THREE,
          { canDecodePackedMesh, loadPackedMesh },
          { RoomEnvironment },
          { EffectComposer },
          { RenderPass },
          { BloomOnlyPass, FinalPass },
          { createSculptMaterial, loadMemojiMesh, prepareMemojiGeometry },
          { buildMemojiParticleGeometry, createAmbientDust, createParticleMaterial },
          { createMonolith, drawMonolithCanvas },
        ] = await Promise.all([
          import("three"),
          import("./world/meshCodec"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
          import("three/examples/jsm/postprocessing/EffectComposer.js"),
          import("three/examples/jsm/postprocessing/RenderPass.js"),
          import("./world/postfx"),
          // Scene builders and shaders: only fetched when the world starts.
          import("./world/memoji"),
          import("./world/particles"),
          import("./world/monolith"),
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
        // The error check calls getProgramInfoLog synchronously on first use of
        // every program, which waits for the driver to finish linking it.
        // Shaders are fixed, so only check them while developing.
        renderer.debug.checkShaderErrors = import.meta.env.DEV;
        renderer.setPixelRatio(dpr);
        renderer.setSize(vw, vh, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;

        const isLight = document.documentElement.getAttribute("data-theme") === "light";
        const pal = worldPalette(isLight);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(pal.bg);
        scene.fog = new THREE.FogExp2(pal.bg, pal.fogDensity);

        pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        roomEnv.dispose();
        scene.environment = envRT.texture;
        scene.environmentIntensity = pal.envIntensity;

        const fov = 32;
        const baseCamZ = 6.2;
        const camera = new THREE.PerspectiveCamera(fov, vw / vh, 0.1, 45);
        camera.position.set(0, 0, baseCamZ);

        const ambient = new THREE.AmbientLight(0xffffff, pal.lights.ambient);
        scene.add(ambient);

        const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.1);
        keyLight.position.set(2.6, 3.2, 4.2);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(pal.lights.fill, 0.95);
        fillLight.position.set(-3.2, 0.5, 2.4);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(
          pal.lights.rim,
          pal.lights.rimIntensity
        );
        rimLight.position.set(2.0, 2.4, -3.2);
        scene.add(rimLight);

        const backRim = new THREE.DirectionalLight(
          pal.lights.backRim,
          pal.lights.backRimIntensity
        );
        backRim.position.set(-1.8, -1.5, -2.8);
        scene.add(backRim);

        const meshGroup = await loadMemojiMesh(
          THREE,
          { canDecodePackedMesh, loadPackedMesh },
          meshSrc,
          glbSrc
        );
        if (cancelled) return;

        const { firstMeshGeo, aoValues } = prepareMemojiGeometry(
          THREE,
          meshGroup,
          geometries
        );

        const sculpt = createSculptMaterial(THREE, isLight);
        sculptMat = sculpt.sculptMat;
        const rimUniforms = sculpt.rimUniforms;

        meshGroup.traverse((child) => {
          if ((child as import("three").Mesh).isMesh) {
            (child as import("three").Mesh).material = sculptMat!;
          }
        });

        meshGroup.rotation.order = "YXZ";
        const pivot = new THREE.Group();
        pivot.add(meshGroup);
        scene.add(pivot);

        // Build 9,982-vertex GPU particle morph cloud directly from the memoji mesh
        const particleGeo = buildMemojiParticleGeometry(THREE, firstMeshGeo!, aoValues);
        geometries.push(particleGeo);

        particleMat = createParticleMaterial(THREE, isLight, dpr, vw);

        const memojiPoints = new THREE.Points(particleGeo, particleMat);
        memojiPoints.frustumCulled = false;
        scene.add(memojiPoints);

        // Ambient atmospheric deep-space dust layer
        const dust = createAmbientDust(THREE, isLight, dpr);
        ambientMat = dust.ambientMat;
        geometries.push(dust.ambientGeo);
        scene.add(dust.ambientPoints);

        // 3D Monumental "DIORHC+" typography plane occluded physically behind Memoji
        const monolith = createMonolith(THREE, isLight);
        const monolithCanvas = monolith.canvas;
        const monolithMesh = monolith.mesh;
        monolithTex = monolith.texture;
        monolithMat = monolith.material;
        geometries.push(monolith.geometry);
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

        // Scene → bloom mips (half res and below) → one final pass that adds
        // the bloom, applies the cinematic grade, tone maps and encodes sRGB.
        // Two full-resolution passes per frame instead of four.
        const bloomPass = new BloomOnlyPass(
          new THREE.Vector2(vw, vh),
          pal.bloom.strength,
          pal.bloom.radius,
          pal.bloom.threshold
        );
        composer.addPass(bloomPass);

        const postPass = new FinalPass(bloomPass);
        postPass.uniforms.uGrain.value = pal.post.grain;
        postPass.uniforms.uVignette.value = pal.post.vignette;
        postPass.uniforms.uIsLight.value = isLight ? 1.0 : 0.0;
        composer.addPass(postPass);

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
          stickyDist = Math.max((homeEl?.offsetHeight ?? vh * 2.25) - vh, vh * 0.9);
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
          } else if (ensureFrameState().scrollY < 4) {
            cy = r.top + ensureFrameState().scrollY + r.height / 2;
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

        // Compile every shader in parallel (KHR_parallel_shader_compile) before
        // the first frame, instead of stalling the main thread on each program
        // the first time it is drawn. The program cache key depends on the
        // bound render target (colour space, tone mapping), so compile with the
        // targets the passes really draw into.
        try {
          renderer.setRenderTarget(renderTarget);
          const scenePromise = renderer.compileAsync(scene, camera);
          const quadGeo = new THREE.PlaneGeometry(2, 2);
          const passScene = new THREE.Scene();
          for (const m of [
            bloomPass.materialHighPassFilter,
            ...bloomPass.separableBlurMaterials,
            bloomPass.compositeMaterial,
          ]) {
            passScene.add(new THREE.Mesh(quadGeo, m));
          }
          const passPromise = renderer.compileAsync(passScene, camera);
          // The final pass draws to the canvas itself.
          renderer.setRenderTarget(null);
          const finalScene = new THREE.Scene();
          finalScene.add(new THREE.Mesh(quadGeo, postPass.material));
          const finalPromise = renderer.compileAsync(finalScene, camera);
          await Promise.all([scenePromise, passPromise, finalPromise]);
          quadGeo.dispose();
        } catch {
          // Warm-up is an optimisation only: the first render compiles anyway.
        } finally {
          renderer?.setRenderTarget(null);
        }
        if (cancelled || !renderer || !composer) return;

        // Apply initial hero transform & render first frame immediately
        pivot.position.set(heroAnchorX, heroAnchorY, 0);
        pivot.scale.setScalar(heroScale);
        meshGroup.rotation.y = heroSpinState.yaw;
        meshGroup.rotation.x = heroSpinState.pitch;
        composer.render();
        setWorldReady(true);

        // ---- Adaptive resolution -------------------------------------
        const resolution = createResolutionGovernor({
          viewportWidth: () => vw,
          onApply: (next) => {
            if (!renderer || !composer) return;
            dpr = next;
            renderer.setPixelRatio(dpr);
            renderer.setSize(vw, vh, false);
            composer.setPixelRatio(dpr);
            composer.setSize(vw, vh);
            bloomPass.resolution.set(vw, vh);
            particleMat!.uniforms.uPixelRatio.value = dpr;
            ambientMat!.uniforms.uPixelRatio.value = dpr;
          },
        });

        // ---- Idle frame rate -----------------------------------------
        // With no input and nothing settling, the scene only has slow ambient
        // drift: draw it at 30 fps. Simulation still runs every frame, so
        // motion speed is unchanged and full rate resumes on the next input.
        const IDLE_AFTER_MS = 2000;
        const IDLE_FRAME_MS = 1000 / 30;
        let lastActiveAt = performance.now();
        let lastRenderAt = 0;
        const wake = () => {
          lastActiveAt = performance.now();
        };
        wakeRef.current = wake;
        cleanupFns.push(() => {
          wakeRef.current = () => {};
        });

        const handleResize = () => {
          if (!renderer || !composer) return;
          vw = Math.max(window.innerWidth, 320);
          vh = Math.max(window.innerHeight, 320);

          camera.aspect = vw / vh;
          camera.updateProjectionMatrix();
          resolution.apply();
          syncHeroAnchor();
          wake();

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
          pointerWorldRef.current.x = nx * (visW / 2);
          pointerWorldRef.current.y = -ny * (visH / 2);
          pointerWorldRef.current.active = 1;
          wake();

          if (prefersReducedMotion || heroSpinState.dragging) return;
          // Measuring the slot here could force layout mid-frame; it is done
          // once in the next frame's read phase instead.
          pendingPointer.x = e.clientX;
          pendingPointer.y = e.clientY;
          pendingPointer.nx = nx;
          pendingPointer.ny = ny;
          pendingPointer.dirty = true;
        };

        const pendingPointer = { x: 0, y: 0, nx: 0, ny: 0, dirty: false };
        cleanupFns.push(
          onFrame("read", () => {
            if (!pendingPointer.dirty) return;
            pendingPointer.dirty = false;
            const slot = getHeroSlot();
            let dxNorm = pendingPointer.nx;
            let dyNorm = pendingPointer.ny;
            if (slot) {
              const rect = slot.getBoundingClientRect();
              const cx = rect.left + rect.width / 2;
              const cy = rect.top + rect.height / 2;
              dxNorm = clamp((pendingPointer.x - cx) / Math.max(vw * 0.45, 260), -1, 1);
              dyNorm = clamp((pendingPointer.y - cy) / Math.max(vh * 0.45, 260), -1, 1);
            }
            const target = pointerTargetRef.current;
            target.yaw = dxNorm * 0.3;
            target.pitch = dyNorm * 0.16;
          })
        );

        window.addEventListener("pointermove", onWindowPointerMove, { passive: true });
        cleanupFns.push(() =>
          window.removeEventListener("pointermove", onWindowPointerMove)
        );
        const onWindowPointerLeave = () => {
          pointerWorldRef.current.active = 0;
          wake();
        };
        document.addEventListener("pointerleave", onWindowPointerLeave, {
          passive: true,
        });
        window.addEventListener("blur", onWindowPointerLeave, { passive: true });
        cleanupFns.push(() => {
          document.removeEventListener("pointerleave", onWindowPointerLeave);
          window.removeEventListener("blur", onWindowPointerLeave);
        });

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
            const fadeOut = ensureFrameState().scrollY > vh * 0.55;
            canvas.style.opacity = fadeOut ? "0" : "1";
          };
          window.addEventListener("scroll", onReducedScroll, { passive: true });
          cleanupFns.push(() => window.removeEventListener("scroll", onReducedScroll));
          onReducedScroll();
          return;
        }

        const lastNow = performance.now();
        let prevScrollY = ensureFrameState().scrollY;
        const hasAnchor = Boolean(
          window.location.hash && window.location.hash.length > 1
        );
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
          prevScrollY / Math.max(getPageLayoutMetrics().maxScroll, 1),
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

        // Render phase of the shared frame loop: scroll, viewport and DOM
        // measurements were all taken earlier in the same frame.
        const animate = (fs: FrameState): boolean => {
          if (document.hidden || !composer) return true;

          const now = fs.now;
          const dt = fs.dt;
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
            if (fs.scrollY < 80) {
              worldTelemetry.impulse = Math.max(worldTelemetry.impulse, 0.92);
              worldTelemetry.impulseX = 0;
              worldTelemetry.impulseY = 0;
            }
          }
          if (monoStartAt > 0 && monoReveal < 1) {
            const rawR = clamp((now - monoStartAt) / 920, 0, 1);
            monoReveal = 1 - Math.pow(1 - rawR, 3);
          }

          const scrollY = fs.scrollY;
          const maxScroll = Math.max(getPageLayoutMetrics().maxScroll, 1);
          const targetIntro = clamp(scrollY / Math.max(stickyDist * 0.72, 1), 0, 1);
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
          smoothVel += (clamp(rawVel / 3.2, 0, 1) - smoothVel) * (1 - Math.exp(-10 * dt));

          // 360° interactive spin inertia & cursor follow
          const st = heroSpinState;
          let followDelta = 0;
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
              followDelta = Math.max(
                Math.abs(diffYaw),
                Math.abs(pointerTargetRef.current.pitch - st.pitch)
              );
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
            smoothstep(0.05, 0.7, smoothMorph)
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
          smoothPointerWorld.z +=
            (pointerWorldRef.current.active - smoothPointerWorld.z) * 0.12;

          // Live accent tint, section chapter morph, per-project progress, core boost & shockwave damping
          const targetChapter = computeChapterTarget(scrollY, vh);
          smoothChapter += (targetChapter - smoothChapter) * (1 - Math.exp(-5.2 * dt));

          smoothProjectProgress +=
            (worldTelemetry.projectProgress - smoothProjectProgress) *
            (1 - Math.exp(-6.5 * dt));

          // Auto-shift 3D atmosphere across project slides when user isn't hovering a card
          const pIdxLow = Math.floor(clamp(smoothProjectProgress, 0, 3));
          const pIdxHigh = Math.min(pIdxLow + 1, 3);
          const pFrac = clamp(smoothProjectProgress - pIdxLow, 0, 1);
          const slideAccent = lerp(PROJ_ACCENTS[pIdxLow], PROJ_ACCENTS[pIdxHigh], pFrac);
          const projWeight = 1 - clamp(Math.abs(smoothChapter - 1), 0, 1);
          const effectiveTargetAccent = lerp(
            worldTelemetry.targetAccentShift,
            slideAccent,
            Math.abs(worldTelemetry.targetAccentShift) > 0.05 ? 0.35 : projWeight
          );

          smoothAccentShift +=
            (effectiveTargetAccent - smoothAccentShift) * (1 - Math.exp(-4.5 * dt));
          smoothCoreBoost +=
            (worldTelemetry.coreBoost - smoothCoreBoost) * (1 - Math.exp(-6.0 * dt));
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
          const amberCol = particleMat!.uniforms.uColorAmber
            .value as import("three").Color;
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
          const scatterPeak =
            Math.max(chapSc, projSc * 0.88) * smoothstep(0.2, 0.8, effectiveMorph);

          postPass.uniforms.uTime.value = tSec;
          postPass.uniforms.uChromatic.value =
            (velSplit > 0.01 ? velSplit * 0.004 : 0) +
            (smoothImpulse > 0.02 ? smoothImpulse * 0.0012 : 0) +
            scatterPeak * 0.0022;

          // Anything still moving or settling keeps the full frame rate.
          const settling = Math.max(
            Math.abs(targetIntro - smoothIntro),
            Math.abs(targetMorph - smoothMorph),
            Math.abs(targetPage - smoothPage),
            Math.abs(targetChapter - smoothChapter),
            Math.abs(effectiveTargetAccent - smoothAccentShift),
            Math.abs(worldTelemetry.coreBoost - smoothCoreBoost),
            Math.abs(worldTelemetry.projectProgress - smoothProjectProgress),
            Math.abs(targetCamX - smoothCamX),
            Math.abs(targetCamY - smoothCamY),
            Math.abs(pointerWorldRef.current.x - smoothPointerWorld.x),
            Math.abs(pointerWorldRef.current.y - smoothPointerWorld.y),
            Math.abs(pointerWorldRef.current.active - smoothPointerWorld.z),
            followDelta,
            Math.abs(st.velYaw) + Math.abs(st.velPitch),
            smoothVel,
            Math.abs(worldTelemetry.scrollVelocity),
            smoothImpulse
          );
          const busy =
            fs.scrollChanged ||
            st.dragging ||
            assembly < 1 ||
            (monoStartAt > 0 && monoReveal < 1) ||
            worldTelemetry.impulse > 0 ||
            settling > 1e-3;
          if (busy) lastActiveAt = now;

          const idle = now - lastActiveAt > IDLE_AFTER_MS;
          resolution.frame(now, !idle);
          if (idle && now - lastRenderAt < IDLE_FRAME_MS - 2) return true;

          composer.render();
          lastRenderAt = now;
          return true;
        };

        cleanupFns.push(onFrame("render", animate));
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
  }, [meshSrc, glbSrc, prefersReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full transition-opacity duration-500"
    />
  );
}
