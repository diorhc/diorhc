import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as ThreeTypes from "three";
import { AlertTriangle, Check, RefreshCw, Send, Share2 } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type FrameState, onFrame } from "@/lib/frame";
import { playConfirmChime } from "@/lib/sound";
import { showToast, useT, useTheme } from "@/lib/store";
import { copyToClipboard } from "@/lib/utils";
import { triggerWorldImpulse } from "@/lib/worldBridge";
import { ScatterReady } from "@/components/ui/scatter-ready";

const LOCAL_KEY = "diorhc_3d_guestbook_msg";
const DEFAULT_MESSAGE = "DIORHC+";
const MAX_LEN = 40;
const API_BASE = (
  import.meta.env.PUBLIC_GUESTBOOK_API_URL ||
  "https://diorhc-3d-guestbook.dior-hcr.workers.dev"
).replace(/\/+$/, "");

const SUPPORTED_CHAR_TEST =
  /^[0-9A-Za-zА-Яа-яЁё\s.,:;!?'"`\-–—()[\]{}/\\|+=<>~#@%^&_]*$/u;

const PALETTES = {
  dark: {
    fog: 0x09090b,
    text: 0xa3e635,
    cursor: 0xe4e4e7,
    rim: 0xd4d4d8,
  },
  light: {
    fog: 0xf4f5f6,
    text: 0x3f680c,
    cursor: 0x18181b,
    rim: 0x71717a,
  },
} as const;

interface GuestbookPayload {
  message?: string;
  updatedAt?: string | null;
}

interface VoxelCharEntry {
  // One InstancedMesh per character: a single draw call for all its cubes.
  group: ThreeTypes.InstancedMesh;
  material: ThreeTypes.MeshPhongMaterial;
  targetZ: number;
  currentZ: number;
  width: number;
}

function sanitizeMessage(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_LEN);
}

export default function VoxelGuestbook3D() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const t = useT();
  const theme = useTheme();

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [message, setMessage] = useState<string>(DEFAULT_MESSAGE);
  const [fromQuery, setFromQuery] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [sceneReady, setSceneReady] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const copyTimerRef = useRef<number>(0);
  const saveTimerRef = useRef<number>(0);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(saveTimerRef.current);
    },
    []
  );

  const messageRef = useRef<string>(DEFAULT_MESSAGE);
  const themeRef = useRef(theme);
  const syncTextFnRef = useRef<((val: string) => void) | null>(null);
  const updateThemeFnRef = useRef<((mode: "dark" | "light") => void) | null>(null);

  messageRef.current = message;
  themeRef.current = theme;

  const hasUnsupportedChars = useMemo(
    () => !SUPPORTED_CHAR_TEST.test(message),
    [message]
  );

  const fetchLatest = useCallback(
    async (showFeedback = false) => {
      if (showFeedback) setRefreshing(true);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(`${API_BASE}/api/message`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as GuestbookPayload;
        if (data.message) {
          const clean = sanitizeMessage(data.message);
          if (clean) {
            setMessage(clean);
            setFromQuery(false);
          }
        }
        if (showFeedback) {
          showToast(t.contact.refreshedToast);
        }
      } catch {
        /* graceful offline fallback */
      } finally {
        clearTimeout(timer);
        if (showFeedback) setRefreshing(false);
      }
    },
    [t.contact.refreshedToast]
  );

  // Initial load: ?msg= -> Worker API -> localStorage -> DEFAULT_MESSAGE
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queryMsg = params.get("msg");
    if (queryMsg) {
      const clean = sanitizeMessage(queryMsg);
      if (clean) {
        setMessage(clean);
        setFromQuery(true);
      }
    } else {
      try {
        const localSaved = localStorage.getItem(LOCAL_KEY);
        if (localSaved) {
          const cleanLocal = sanitizeMessage(localSaved);
          if (cleanLocal) setMessage(cleanLocal);
        }
      } catch {
        /* ignore */
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    fetch(`${API_BASE}/api/message`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<GuestbookPayload>) : null))
      .then((data) => {
        if (!data) return;
        if (!queryMsg && data.message) {
          const clean = sanitizeMessage(data.message);
          if (clean) setMessage(clean);
        }
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
  }, []);

  useEffect(() => {
    syncTextFnRef.current?.(message);
  }, [message]);

  useEffect(() => {
    updateThemeFnRef.current?.(theme);
  }, [theme]);

  // Dynamic import("three") + VOXEL_FONT only when canvas nears viewport
  useEffect(() => {
    const containerEl = wrapperRef.current;
    if (!containerEl) return;

    let disposed = false;
    let cleanupThree: (() => void) | undefined;

    const mountScene = async () => {
      if (disposed || cleanupThree) return;
      try {
        const [THREE, { VOXEL_FONT }] = await Promise.all([
          import("three"),
          import("@/data/voxelFont"),
        ]);
        if (disposed) return;

        const initW = containerEl.clientWidth || 720;
        const initH = containerEl.clientHeight || 320;

        const scene = new THREE.Scene();
        const initPal = PALETTES[themeRef.current];
        scene.fog = new THREE.Fog(initPal.fog, 30, 300);

        const camera = new THREE.PerspectiveCamera(
          70,
          initW / Math.max(1, initH),
          0.1,
          800
        );
        camera.position.set(2, -1, 34);

        const renderer = new THREE.WebGLRenderer({
          antialias: window.devicePixelRatio < 2,
          alpha: true,
          powerPreference: "high-performance",
          stencil: false,
        });
        // Fixed shaders: skip the synchronous link-status check outside dev.
        renderer.debug.checkShaderErrors = import.meta.env.DEV;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(initW, initH);
        renderer.setClearColor(0x000000, 0);
        containerEl.appendChild(renderer.domElement);

        const ambient = new THREE.AmbientLight(0x404040, 1.0);
        scene.add(ambient);
        const hemi = new THREE.HemisphereLight(0xffffff, 0x27272a, 0.55);
        scene.add(hemi);
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
        keyLight.position.set(16, 28, 80);
        scene.add(keyLight);
        const rimLight = new THREE.PointLight(initPal.rim, 1.1, 160);
        rimLight.position.set(-24, -14, 30);
        scene.add(rimLight);

        const sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
        const rootGroup = new THREE.Group();
        scene.add(rootGroup);

        const cursorMat = new THREE.MeshPhongMaterial({
          color: initPal.cursor,
          emissive: initPal.cursor,
          emissiveIntensity: 0.65,
          transparent: true,
          opacity: 0.78,
        });
        const placeCubes = (
          mesh: ThreeTypes.InstancedMesh,
          coords: ReadonlyArray<readonly [number, number]>
        ) => {
          const m = new THREE.Matrix4();
          coords.forEach(([px, py], i) => {
            m.makeTranslation(px, -py, 0);
            mesh.setMatrixAt(i, m);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
        };

        const cursorCoords: ReadonlyArray<readonly [number, number]> = VOXEL_FONT[
          "|"
        ] || [
          [0, 0],
          [0, 1],
          [0, 2],
          [0, 3],
          [0, 4],
        ];
        const cursorGroup = new THREE.InstancedMesh(
          sharedBoxGeo,
          cursorMat,
          cursorCoords.length
        );
        placeCubes(cursorGroup, cursorCoords);
        cursorGroup.position.z = -0.8;
        rootGroup.add(cursorGroup);

        const activeEntries: VoxelCharEntry[] = [];
        const exitingEntries: VoxelCharEntry[] = [];
        let totalWidth = 0;
        let totalLines = 1;

        const buildEntries = (rawText: string) => {
          while (activeEntries.length > 0) {
            const old = activeEntries.pop()!;
            old.targetZ = -45;
            exitingEntries.push(old);
          }

          const textChars = (rawText || "").split("");
          let offsetX = 0;
          let offsetY = 0;
          let maxLineW = 0;
          totalLines = 1;

          const pal = PALETTES[themeRef.current];

          textChars.forEach((ch, idx) => {
            if (ch === "\n") {
              maxLineW = Math.max(maxLineW, offsetX);
              offsetX = 0;
              offsetY -= 7;
              totalLines++;
              return;
            }
            const coords = VOXEL_FONT[ch] ?? VOXEL_FONT[ch.toUpperCase()];
            if (!coords || coords.length === 0) {
              offsetX += 3.5;
              return;
            }

            const mat = new THREE.MeshPhongMaterial({
              color: pal.text,
              emissive: pal.text,
              emissiveIntensity: 0.42,
              transparent: true,
              opacity: 0.96,
              shininess: 120,
            });
            const grp = new THREE.InstancedMesh(sharedBoxGeo, mat, coords.length);
            placeCubes(grp, coords);
            let charW = 0;
            for (const [px] of coords) if (px > charW) charW = px;
            charW += 1;

            const startZ = 34 + Math.min(idx, 10) * 3.2;
            grp.position.set(offsetX, offsetY, startZ);
            rootGroup.add(grp);

            activeEntries.push({
              group: grp,
              material: mat,
              targetZ: 0,
              currentZ: startZ,
              width: charW,
            });

            offsetX += charW + 1.2;
          });

          maxLineW = Math.max(maxLineW, offsetX);
          totalWidth = Math.max(4, maxLineW - 1.2);
          cursorGroup.position.set(offsetX + 0.5, offsetY, -0.5);
        };

        syncTextFnRef.current = buildEntries;
        buildEntries(messageRef.current);

        updateThemeFnRef.current = (mode) => {
          const pal = PALETTES[mode];
          if (scene.fog) scene.fog.color.setHex(pal.fog);
          rimLight.color.setHex(pal.rim);
          cursorMat.color.setHex(pal.cursor);
          cursorMat.emissive.setHex(pal.cursor);
          activeEntries.forEach((entry) => {
            entry.material.color.setHex(pal.text);
            entry.material.emissive.setHex(pal.text);
          });
        };

        let hoverX = 0;
        let hoverY = 0;
        let dragRotX = 0;
        let dragRotY = 0;
        let dragging = false;
        let dragStartX = 0;
        let dragStartY = 0;

        const onPointerDown = (e: PointerEvent) => {
          dragging = true;
          setIsDragging(true);
          dragStartX = e.clientX;
          dragStartY = e.clientY;
          containerEl.setPointerCapture?.(e.pointerId);
        };

        const onPointerMove = (e: PointerEvent) => {
          const rect = containerEl.getBoundingClientRect();
          if (rect.width && rect.height) {
            hoverX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
            hoverY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          }
          if (dragging) {
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            dragRotY = Math.max(-0.85, Math.min(0.85, dragRotY + dx * 0.006));
            dragRotX = Math.max(-0.5, Math.min(0.5, dragRotX + dy * 0.005));
          }
        };

        const onPointerUp = (e: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          setIsDragging(false);
          containerEl.releasePointerCapture?.(e.pointerId);
        };

        containerEl.addEventListener("pointerdown", onPointerDown);
        containerEl.addEventListener("pointermove", onPointerMove, {
          passive: true,
        });
        containerEl.addEventListener("pointerup", onPointerUp);
        containerEl.addEventListener("pointercancel", onPointerUp);

        const handleResize = () => {
          const w = containerEl.clientWidth;
          const h = containerEl.clientHeight;
          if (!w || !h) return;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        };

        const ro = new ResizeObserver(handleResize);
        ro.observe(containerEl);

        let isVisible = true;
        let stopTick: (() => void) | null = null;
        let shadersReady = false;

        // Render phase of the shared frame loop.
        const tick = (fs: FrameState): boolean => {
          if (!isVisible || document.hidden) {
            stopLoop();
            return false;
          }
          const now = fs.now;
          const dt = fs.dt;
          const lerp = 1 - Math.exp(-9 * dt);

          for (const entry of activeEntries) {
            entry.currentZ += (entry.targetZ - entry.currentZ) * lerp;
            entry.group.position.z = entry.currentZ;
          }

          for (let i = exitingEntries.length - 1; i >= 0; i--) {
            const entry = exitingEntries[i];
            entry.currentZ += (entry.targetZ - entry.currentZ) * lerp;
            entry.group.position.z = entry.currentZ;
            entry.material.opacity += (0 - entry.material.opacity) * lerp;
            if (entry.material.opacity < 0.03) {
              rootGroup.remove(entry.group);
              entry.group.dispose();
              entry.material.dispose();
              exitingEntries.splice(i, 1);
            }
          }

          cursorGroup.visible = Math.floor(now / 520) % 2 === 0;

          if (!dragging) {
            dragRotX *= 0.94;
            dragRotY *= 0.94;
          }

          const breathY = Math.sin(now * 0.0014) * 0.3;
          const centerX = -totalWidth / 2;
          const centerY = (totalLines - 1) * 3.5 + 2 + breathY;
          const targetZ = Math.max(24, totalWidth * 0.72 + 12);

          rootGroup.position.x += (centerX - rootGroup.position.x) * lerp;
          rootGroup.position.y += (centerY - rootGroup.position.y) * lerp;

          const targetRotY = dragRotY + hoverX * 0.14;
          const targetRotX = dragRotX - hoverY * 0.09;
          rootGroup.rotation.y += (targetRotY - rootGroup.rotation.y) * 0.1;
          rootGroup.rotation.x += (targetRotX - rootGroup.rotation.x) * 0.1;
          camera.position.z += (targetZ - camera.position.z) * 0.07;

          renderer.render(scene, camera);
          return true;
        };

        const startLoop = () => {
          if (shadersReady && !stopTick && isVisible && !document.hidden) {
            stopTick = onFrame("render", tick);
          }
        };

        const stopLoop = () => {
          if (stopTick) {
            stopTick();
            stopTick = null;
          }
        };

        const visObs = new IntersectionObserver(
          (entries) => {
            isVisible = Boolean(entries[0]?.isIntersecting);
            if (isVisible) startLoop();
            else stopLoop();
          },
          { threshold: 0.05 }
        );
        visObs.observe(containerEl);

        const onVisibility = () => {
          if (document.hidden) stopLoop();
          else startLoop();
        };
        document.addEventListener("visibilitychange", onVisibility);

        cleanupThree = () => {
          stopLoop();
          visObs.disconnect();
          ro.disconnect();
          document.removeEventListener("visibilitychange", onVisibility);
          containerEl.removeEventListener("pointerdown", onPointerDown);
          containerEl.removeEventListener("pointermove", onPointerMove);
          containerEl.removeEventListener("pointerup", onPointerUp);
          containerEl.removeEventListener("pointercancel", onPointerUp);

          sharedBoxGeo.dispose();
          cursorMat.dispose();
          cursorGroup.dispose();
          [...activeEntries, ...exitingEntries].forEach((e) => {
            e.group.dispose();
            e.material.dispose();
          });
          if (renderer.domElement.parentNode === containerEl) {
            containerEl.removeChild(renderer.domElement);
          }
          renderer.dispose();
          renderer.forceContextLoss();
        };

        // Link the shaders in parallel before the first draw instead of
        // stalling the frame in which the guestbook scrolls into view.
        try {
          await renderer.compileAsync(scene, camera);
        } catch {
          /* optimisation only */
        }
        // Unmounted while compiling: cleanupThree already ran.
        if (disposed) return;

        shadersReady = true;
        setSceneReady(true);
        startLoop();
      } catch (err) {
        console.error("Three.js dynamic load failed:", err);
      }
    };

    const lazyObs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          lazyObs.disconnect();
          void mountScene();
        }
      },
      { rootMargin: "220px" }
    );
    lazyObs.observe(containerEl);

    return () => {
      disposed = true;
      lazyObs.disconnect();
      cleanupThree?.();
    };
  }, []);

  const handleLeaveMessage = async () => {
    const clean = sanitizeMessage(message);
    if (!clean) {
      showToast(t.contact.emptyToast);
      return;
    }

    if (!prefersReducedMotion) {
      triggerWorldImpulse(0, 0, 0.85);
    }

    setMessage(clean);
    setFromQuery(false);
    try {
      localStorage.setItem(LOCAL_KEY, clean);
    } catch {
      /* ignore */
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean }),
      });
      if (res.status === 429) {
        setStatusMsg(t.contact.rateLimitToast);
        showToast(t.contact.rateLimitToast);
      } else if (res.ok) {
        await res.json().catch(() => null);
        playConfirmChime();
        setStatusMsg(t.contact.savedGlobal);
        showToast(t.contact.savedGlobal);
        setJustSaved(true);
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(() => setJustSaved(false), 1800);
      } else if (res.status === 400) {
        // Rejected by the server (content filter or invalid text): not saved anywhere public.
        setStatusMsg(t.contact.rejectedToast);
        showToast(t.contact.rejectedToast);
      } else {
        playConfirmChime();
        setStatusMsg(t.contact.savedLocal);
        showToast(t.contact.savedLocal);
      }
    } catch {
      playConfirmChime();
      setStatusMsg(t.contact.savedLocal);
      showToast(t.contact.savedLocal);
    } finally {
      setSaving(false);
    }
  };

  const handleShareLink = async () => {
    const clean = sanitizeMessage(message) || DEFAULT_MESSAGE;
    const url = new URL(window.location.href);
    url.searchParams.set("msg", clean);
    url.hash = "contact";
    const ok = await copyToClipboard(url.toString());
    if (ok) {
      playConfirmChime();
      if (!prefersReducedMotion) {
        triggerWorldImpulse(0, 0, 0.85);
      }
      setStatusMsg(t.contact.sharedToast);
      showToast(t.contact.sharedToast);
      setCopiedLink(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 1600);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <ScatterReady />
      <div data-scatter-group="" className="space-y-5">
        {/* Frameless Wide 3D Voxel Portal */}
        <div
          data-scatter="up"
          data-scatter-order="0"
          className="relative border-y border-[var(--border-subtle)]"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-px left-0 h-3 w-3 border-l-2 border-t-2 border-[var(--accent)]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-px right-0 h-3 w-3 border-r-2 border-t-2 border-[var(--accent)]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-px left-0 h-3 w-3 border-b-2 border-l-2 border-[var(--accent)]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-px right-0 h-3 w-3 border-b-2 border-r-2 border-[var(--accent)]"
          />

          <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
            {fromQuery && <Badge variant="default">{t.contact.currentFromQuery}</Badge>}
            <button
              type="button"
              onClick={() => void fetchLatest(true)}
              aria-label={t.contact.refreshBtn}
              title={t.contact.refreshBtn}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--glass-bg)] text-[var(--text-secondary)] backdrop-blur-md transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div
            ref={wrapperRef}
            id="contact-canvas-wrapper"
            data-cursor="360"
            className={`relative h-[260px] w-full select-none sm:h-[340px] lg:h-[380px] ${
              isDragging ? "cursor-grabbing touch-none" : "cursor-grab"
            }`}
            role="img"
            aria-label={`${t.ui.voxelLabel}: ${message}`}
          >
            {!sceneReady && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono-code text-xs text-[var(--text-muted)]">
                {message}
              </div>
            )}
          </div>
        </div>

        {/* Machined Floating Command Dock */}
        <div
          data-scatter="down"
          data-scatter-order="1"
          className="mt-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-3 backdrop-blur-md transition-colors focus-within:border-[var(--accent-border)]"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor="guestbookInput" className="sr-only">
              {t.contact.placeholder}
            </label>
            <div className="flex min-w-0 flex-1 items-center">
              <span
                aria-hidden="true"
                className="hidden select-none pl-2 font-mono-code text-xs font-bold text-[var(--accent)] sm:inline-flex"
              >
                &gt;_
              </span>
              <textarea
                ref={inputRef}
                id="guestbookInput"
                rows={1}
                maxLength={MAX_LEN}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value.replace(/[\r\n]+/g, " "));
                  setFromQuery(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!saving) void handleLeaveMessage();
                  }
                }}
                placeholder={t.contact.placeholder}
                className="min-h-[42px] w-full flex-1 resize-none overflow-hidden bg-transparent px-2.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none sm:text-base"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
              <span className="font-mono-code text-xs text-[var(--text-muted)]">
                {message.length}/{MAX_LEN}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleShareLink}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={copiedLink ? "copied" : "share"}
                    initial={{ opacity: 0, scale: 0.7 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.7 }}
                    transition={{ duration: 0.14 }}
                    className="inline-flex"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5" />
                    )}
                  </motion.span>
                </AnimatePresence>
                <span>{t.contact.shareBtn}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={handleLeaveMessage}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={justSaved ? "saved" : "send"}
                    initial={{ opacity: 0, scale: 0.7 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.7 }}
                    transition={{ duration: 0.14 }}
                    className="inline-flex"
                  >
                    {justSaved ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                  </motion.span>
                </AnimatePresence>
                <span>{t.contact.leaveBtn}</span>
              </Button>
            </div>
          </div>

          {hasUnsupportedChars && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-500">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{t.contact.unsupportedChars}</span>
            </p>
          )}
        </div>

        {statusMsg && (
          <p
            role="status"
            aria-live="polite"
            className="text-center text-xs text-[var(--accent)] sm:text-sm"
          >
            {statusMsg}
          </p>
        )}
      </div>
    </MotionConfig>
  );
}
