import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowRight } from "lucide-react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { BrandIcon } from "@/components/ui/brand-icon";
import { Magnetic } from "@/components/ui/magnetic";
import { TextScramble } from "@/components/ui/text-scramble";
import { CONTACTS } from "@/data/contacts";
import { type FrameState, ensureFrameState, onFrame, onScrollFrame } from "@/lib/frame";
import { playDragReset } from "@/lib/sound";
import { useT } from "@/lib/store";
import { cn, withBase } from "@/lib/utils";
import {
  applyHeroDragDelta,
  getWorldFallback,
  getWorldReady,
  registerHeroSlot,
  registerHeroStage,
  requestWorldEnable,
  resetHeroSpin,
  setBootComplete,
  setHeroDragging,
  subscribeWorldFallback,
  subscribeWorldReady,
} from "@/lib/worldBridge";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface SpinHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
}

function HeroMemojiSlot({
  dragging,
  interacted,
  worldReady,
  showFallbackPoster,
  shadowRef,
  hintWrapRef,
  spinHandlers,
}: {
  dragging: boolean;
  interacted: boolean;
  worldReady: boolean;
  showFallbackPoster: boolean;
  shadowRef: React.RefObject<HTMLDivElement | null>;
  hintWrapRef: React.RefObject<HTMLDivElement | null>;
  spinHandlers: SpinHandlers;
}) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);

  const posterDark = withBase("models/memoji-poster-dark.webp");
  const posterLight = withBase("models/memoji-poster-light.webp");

  useEffect(() => {
    const el = containerRef.current;
    registerHeroSlot(el);
    return () => registerHeroSlot(null);
  }, []);

  return (
    <div
      ref={containerRef}
      onClick={worldReady ? undefined : requestWorldEnable}
      className="relative mx-auto aspect-square w-full max-w-[200px] sm:max-w-[320px] lg:max-w-[430px]"
    >
      {/* Soft grounded float shadow — fades in with the Act 1 landing */}
      <div
        ref={shadowRef}
        aria-hidden="true"
        className="cinema-act1 pointer-events-none absolute bottom-4 left-1/2 h-6 w-[44%] -translate-x-1/2 rounded-full bg-black/30 opacity-45 blur-xl dark:bg-black/55"
      />

      {/* Still frame fallback ONLY when WebGL is disabled or reduced motion is active */}
      {showFallbackPoster && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 bg-contain bg-center bg-no-repeat dark:hidden"
            style={{ backgroundImage: `url("${posterLight}")` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 hidden bg-contain bg-center bg-no-repeat dark:block"
            style={{ backgroundImage: `url("${posterDark}")` }}
          />
        </>
      )}

      {/* Transparent 360-degree drag hit-zone in Hero right column */}
      <div
        role="img"
        data-cursor="360"
        aria-label={t.ui.memojiLabel}
        title={t.ui.memojiReset}
        {...spinHandlers}
        className={cn(
          "relative z-20 h-full w-full touch-pan-y select-none rounded-full",
          dragging ? "cursor-grabbing" : "cursor-grab"
        )}
      />

      <div
        ref={hintWrapRef}
        className="cinema-act1 pointer-events-none absolute inset-x-0 bottom-2 z-30"
      >
        <div
          aria-hidden="true"
          className={cn(
            "mx-auto w-fit whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-2.5 py-0.5 font-mono-code text-[10px] uppercase tracking-wider text-[var(--text-muted)] backdrop-blur-md transition-opacity duration-300",
            worldReady && !interacted ? "opacity-90" : "opacity-0"
          )}
        >
          {t.ui.memojiHint}
        </div>
      </div>
    </div>
  );
}

export function HeroSection() {
  const t = useT();
  const prefersReducedMotion = useReducedMotion();

  const worldReady = useSyncExternalStore(
    subscribeWorldReady,
    getWorldReady,
    () => false
  );
  const worldFallback = useSyncExternalStore(
    subscribeWorldFallback,
    getWorldFallback,
    () => false
  );

  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const centerDragRef = useRef<HTMLDivElement>(null);
  const copyWrapRef = useRef<HTMLDivElement>(null);
  const badgeRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const subtitleRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const hintWrapRef = useRef<HTMLDivElement>(null);

  const lastPosRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [interacted, setInteracted] = useState(false);

  const spinHandlers: SpinHandlers = {
    onPointerDown: (e) => {
      if (!worldReady) {
        requestWorldEnable();
      }
      isDraggingRef.current = true;
      lastPosRef.current = { x: e.clientX, y: e.clientY };
      setHeroDragging(true);
      setDragging(true);
      setInteracted(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    },
    onPointerMove: (e) => {
      if (!isDraggingRef.current) return;
      const dx = e.clientX - lastPosRef.current.x;
      const dy = e.clientY - lastPosRef.current.y;
      lastPosRef.current = { x: e.clientX, y: e.clientY };
      applyHeroDragDelta(dx, dy);
    },
    onPointerUp: (e) => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setHeroDragging(false);
      setDragging(false);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
    },
    onPointerCancel: (e) => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setHeroDragging(false);
      setDragging(false);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
    },
    onDoubleClick: () => {
      playDragReset();
      resetHeroSpin();
    },
  };

  useEffect(() => {
    registerHeroStage(stageRef.current);
    return () => registerHeroStage(null);
  }, []);

  // Direct DOM scrub for Act 0 -> Act 1 -> Act 2 Hero choreography (0 scroll re-renders)
  useLayoutEffect(() => {
    const applyHeroLayer = (
      el: HTMLElement | null,
      introP: number,
      exitP: number,
      dx: number,
      dy: number,
      rotDeg: number
    ) => {
      if (!el) return;
      if (exitP <= 0.001) {
        if (introP >= 0.995) {
          el.style.opacity = "1";
          el.style.transform = "";
          el.style.filter = "none";
          return;
        }
        el.style.opacity = introP.toFixed(3);
        el.style.transform = `translate3d(0, ${((1 - introP) * 24).toFixed(1)}px, 0)`;
        el.style.filter =
          introP < 0.99 ? `blur(${((1 - introP) * 5).toFixed(1)}px)` : "none";
        return;
      }

      const e = exitP * exitP;
      const opacity = Math.max(0, introP * (1 - e * 0.96));
      const tx = dx * e;
      const ty = dy * e;
      const rot = rotDeg * e;
      const scale = 1 - e * 0.065;
      const blur = e * 5;

      el.style.opacity = opacity.toFixed(3);
      el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      el.style.filter = blur > 0.15 ? `blur(${blur.toFixed(1)}px)` : "none";
    };

    // Section height only changes with layout: measured in the read phase on
    // layout changes instead of reading offsetHeight on every scroll frame.
    let stickyDist = 1;
    let cinemaAct0: boolean | null = null;
    const measure = (s: FrameState) => {
      const homeEl = sectionRef.current;
      stickyDist = Math.max((homeEl?.offsetHeight ?? s.vh * 2.25) - s.vh, s.vh * 0.9);
    };

    const syncScrub = (s: FrameState) => {
      const reduced = Boolean(prefersReducedMotion) || worldFallback;
      const sy = s.scrollY;
      const intro = reduced ? 1 : clamp(sy / Math.max(stickyDist * 0.72, 1), 0, 1);

      const exit = reduced
        ? 0
        : clamp((sy - stickyDist * 0.92) / Math.max(s.vh * 0.46, 280), 0, 1);

      const pBadge = smoothstep(0.24, 0.54, intro);
      const pTitle = smoothstep(0.32, 0.64, intro);
      const pSub = smoothstep(0.42, 0.74, intro);
      const pActions = smoothstep(0.52, 0.84, intro);

      const eBadge = smoothstep(0.0, 0.72, exit);
      const eTitle = smoothstep(0.06, 0.78, exit);
      const eSub = smoothstep(0.12, 0.86, exit);
      const eActions = smoothstep(0.18, 0.96, exit);

      applyHeroLayer(badgeRef.current, reduced ? 1 : pBadge, eBadge, -22, -32, -2.2);
      applyHeroLayer(titleRef.current, reduced ? 1 : pTitle, eTitle, -14, -22, -1.2);
      applyHeroLayer(subtitleRef.current, reduced ? 1 : pSub, eSub, -28, -8, -1.6);
      applyHeroLayer(actionsRef.current, reduced ? 1 : pActions, eActions, -24, 24, 1.8);

      if (copyWrapRef.current) {
        copyWrapRef.current.style.pointerEvents =
          reduced || (intro >= 0.5 && exit < 0.45) ? "auto" : "none";
      }

      if (centerDragRef.current) {
        centerDragRef.current.style.pointerEvents =
          reduced || intro >= 0.35 ? "none" : "auto";
      }

      const act0 = !reduced && intro < 0.42;
      if (act0 !== cinemaAct0) {
        cinemaAct0 = act0;
        if (act0) {
          document.documentElement.dataset.cinemaStage = "act0";
        } else {
          delete document.documentElement.dataset.cinemaStage;
        }
      }

      const exitFade = reduced ? 1 : 1 - smoothstep(0.0, 0.36, exit);

      if (shadowRef.current) {
        const shadowVis =
          (reduced ? 0.45 : smoothstep(0.55, 0.92, intro) * 0.45) * exitFade;
        shadowRef.current.style.opacity = shadowVis.toFixed(3);
      }

      if (hintWrapRef.current) {
        const hintVis = (reduced ? 1 : smoothstep(0.68, 0.92, intro)) * exitFade;
        hintWrapRef.current.style.opacity = hintVis.toFixed(3);
        hintWrapRef.current.style.transform =
          exitFade >= 0.995
            ? ""
            : `translate3d(0, ${((1 - exitFade) * 14).toFixed(1)}px, 0) scale(${(1 - (1 - exitFade) * 0.08).toFixed(3)})`;
      }

      if (reduced || intro >= 0.28) {
        setBootComplete(true);
      }
    };

    // First paint must already show the right state (layout effect, no flash).
    const s0 = ensureFrameState();
    measure(s0);
    syncScrub(s0);

    let measuredVersion = s0.layoutVersion;
    const stopRead = onFrame("read", (s) => {
      if (s.layoutVersion === measuredVersion) return;
      measuredVersion = s.layoutVersion;
      measure(s);
    });
    const writer = onScrollFrame("write", syncScrub);
    return () => {
      stopRead();
      writer.stop();
      delete document.documentElement.dataset.cinemaStage;
    };
  }, [prefersReducedMotion, worldFallback]);

  const compactFallback = Boolean(prefersReducedMotion) || worldFallback;

  return (
    <MotionConfig reducedMotion="user">
      <section
        id="home"
        ref={sectionRef}
        aria-labelledby="hero-title"
        className={cn(
          "relative",
          compactFallback
            ? "min-h-[100svh]"
            : "h-[225svh] motion-reduce:h-auto motion-reduce:min-h-[100svh]"
        )}
      >
        <div
          id="hero-sticky-stage"
          ref={stageRef}
          className="sticky top-0 flex h-[100svh] w-full items-center overflow-hidden pt-20 pb-24 lg:py-28"
        >
          {/* Act 0 scroll cue: the opening screen has no text, so say how to go on */}
          <div
            aria-hidden="true"
            className="cinema-scroll-cue pointer-events-none absolute inset-x-0 bottom-8 z-30 mx-auto flex w-max flex-col items-center gap-2.5 font-mono-code text-[11px] uppercase tracking-[0.22em] text-[var(--text-muted)]"
          >
            <span>{t.hero.scrollPrompt}</span>
            <span className="scroll-cue-line" />
          </div>

          {/* Act 0 Centered 360-degree drag hit-zone over the centerpiece Memoji */}
          <div
            ref={centerDragRef}
            data-cursor="360"
            aria-hidden="true"
            title={t.ui.memojiReset}
            {...spinHandlers}
            className={cn(
              "absolute left-1/2 top-1/2 z-20 h-[min(460px,62vh)] w-[min(460px,78vw)] -translate-x-1/2 -translate-y-1/2 rounded-full touch-pan-y select-none",
              dragging ? "cursor-grabbing" : "cursor-grab"
            )}
          />

          <div className="relative z-10 mx-auto grid w-full max-w-[1180px] grid-cols-1 items-center gap-4 px-5 sm:px-7 sm:gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-14">
            <div ref={copyWrapRef} className="min-w-0 text-center lg:text-left">
              <div
                ref={badgeRef}
                className="cinema-act1 mb-4 inline-flex items-center gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 sm:mb-5 will-change-transform"
              >
                <span aria-hidden="true" className="h-1.5 w-1.5 bg-[var(--accent)]" />
                <span className="font-dot text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--text-secondary)]">
                  <TextScramble text={t.hero.badge} trigger="boot" durationMs={420} />
                </span>
              </div>

              <h1
                ref={titleRef}
                id="hero-title"
                className="cinema-act1 font-sans mb-4 text-4xl font-bold tracking-[-0.035em] leading-[1.08] sm:text-5xl lg:text-6xl will-change-transform"
              >
                <span className="text-[var(--text-secondary)]">{t.hero.greeting} </span>
                <span className="font-display text-[var(--text-primary)]">diorhc</span>
              </h1>

              <div ref={subtitleRef} className="cinema-act1 will-change-transform">
                {/* README-aligned lime-to-hairline signature accent */}
                <div
                  aria-hidden="true"
                  className="mx-auto mb-5 flex w-28 items-center gap-1.5 lg:mx-0"
                >
                  <span className="h-[3px] w-10 rounded-full bg-[var(--accent)]" />
                  <span className="h-px flex-1 bg-[var(--border-strong)]" />
                </div>

                <p className="mx-auto mb-6 max-w-xl sm:mb-8 text-base text-[var(--text-secondary)] sm:text-lg lg:mx-0">
                  {t.hero.subtitle}
                </p>
              </div>

              <div ref={actionsRef} className="cinema-act1 will-change-transform">
                <div className="mb-6 flex flex-col justify-center gap-3 sm:mb-8 sm:flex-row lg:justify-start">
                  <Magnetic className="w-full sm:w-auto">
                    <Button asChild size="lg" className="w-full sm:w-auto">
                      <a href="#projects">
                        <span>{t.hero.ctaProjects}</span>
                        <ArrowRight className="h-4 w-4" />
                      </a>
                    </Button>
                  </Magnetic>
                  <Magnetic className="w-full sm:w-auto">
                    <Button
                      asChild
                      variant="secondary"
                      size="lg"
                      className="w-full sm:w-auto"
                    >
                      <a href="#contact">{t.hero.ctaContact}</a>
                    </Button>
                  </Magnetic>
                </div>

                <div
                  className="flex items-center justify-center gap-3 lg:justify-start"
                  role="group"
                  aria-label={t.ui.socialLinks}
                >
                  {CONTACTS.map((item) => (
                    <Magnetic key={item.name} strength={0.32} maxOffset={6}>
                      <a
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${item.name} — ${item.handle}`}
                        title={item.name}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-all hover:-translate-y-0.5 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] active:translate-y-0 active:scale-[0.96]"
                      >
                        <BrandIcon icon={item.icon} className="h-5 w-5" />
                      </a>
                    </Magnetic>
                  ))}
                </div>
              </div>
            </div>

            <div className="order-first min-w-0 lg:order-none">
              <HeroMemojiSlot
                dragging={dragging}
                interacted={interacted}
                worldReady={worldReady}
                showFallbackPoster={compactFallback}
                shadowRef={shadowRef}
                hintWrapRef={hintWrapRef}
                spinHandlers={spinHandlers}
              />
            </div>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}
