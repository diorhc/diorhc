import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "motion/react";
import { RollingNumber } from "@/components/ui/rolling-number";
import { SectionLabel } from "@/components/ui/section-label";
import { PROJECTS } from "@/data/projects";
import { DEFAULT_GF_RATINGS } from "@/data/reviews";
import { loadGreasyForkStats } from "@/lib/greasyfork";
import { onFrame, onScrollFrame } from "@/lib/frame";
import { useLang, useT } from "@/lib/store";
import { setWorldCoreBoost, triggerWorldImpulse } from "@/lib/worldBridge";
import { ScatterReady } from "@/components/ui/scatter-ready";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function AboutSection({
  initialInstalls = DEFAULT_GF_RATINGS.installs,
  totalStars = 0,
}: {
  /** Greasy Fork installs at build time; refreshed on the client. */
  initialInstalls?: number;
  /** Sum of GitHub stars across the project repos, fetched at build time. */
  totalStars?: number;
}) {
  const t = useT();
  const lang = useLang();
  const prefersReducedMotion = useReducedMotion();

  const sectionRef = useRef<HTMLElement>(null);
  const wordRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const [installs, setInstalls] = useState<number>(initialInstalls);
  const [inView, setInView] = useState(false);

  const words = useMemo(() => t.about.p1.split(" "), [t.about.p1]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadGreasyForkStats().then((stats) => {
      if (!cancelled && stats) setInstalls(stats.installs);
    });
    return () => {
      cancelled = true;
      setWorldCoreBoost(0);
    };
  }, []);

  // Scroll-scrubbed word-by-word illumination without React scroll re-renders
  useLayoutEffect(() => {
    const total = words.length;
    if (total === 0) return;

    if (prefersReducedMotion) {
      for (let i = 0; i < total; i++) {
        const span = wordRefs.current[i];
        if (span) span.style.opacity = "1";
      }
      return;
    }

    let progress = 0;
    let applied = -1;
    const lastOpacity: number[] = [];

    // Read phase: one measurement, before anything on the page writes styles.
    const read = onScrollFrame("read", (s) => {
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = Math.max(s.vh, 320);
      progress = clamp((vh * 0.85 - rect.top) / (vh * 0.58), 0, 1);
    });

    // Write phase: only the words whose opacity actually changed.
    const stopWrite = onFrame("write", () => {
      if (progress === applied) return;
      applied = progress;
      for (let i = 0; i < total; i++) {
        const span = wordRefs.current[i];
        if (!span) continue;
        const start = (i / total) * 0.68;
        const end = start + 0.32;
        const lit = smoothstep(start, end, progress);
        const q = Math.round((0.2 + lit * 0.8) * 1000);
        if (q === lastOpacity[i]) continue;
        lastOpacity[i] = q;
        span.style.opacity = String(q / 1000);
      }
    });

    return () => {
      read.stop();
      stopWrite();
    };
  }, [words, prefersReducedMotion]);

  const handleColMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const handleColEnter = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((rect.left + rect.width / 2) / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -(
      ((rect.top + rect.height / 2) / Math.max(window.innerHeight, 1)) * 2 -
      1
    );
    setWorldCoreBoost(1);
    triggerWorldImpulse(nx, ny, 0.72);
  };

  const handleColLeave = () => {
    setWorldCoreBoost(0);
  };

  return (
    <section
      id="about"
      ref={sectionRef}
      aria-labelledby="about-title"
      className="relative flex min-h-[100svh] items-center py-24 lg:py-28"
    >
      <ScatterReady />
      <div className="mx-auto w-full max-w-[1180px] px-5 sm:px-7">
        <div data-scatter-group="">
          <div data-scatter="up" data-scatter-order="0">
            <SectionLabel id="about-title" text={t.about.eyebrow} />
          </div>

          {/* Architectural micro-strip */}
          <div
            data-scatter="up"
            data-scatter-order="1"
            className="mb-10 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4"
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 bg-[var(--accent)]"
              />
              <span className="font-dot text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-primary)]">
                DIORHC // 01
              </span>
            </div>

            <div className="flex items-center gap-4 font-mono-code text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
              <span className="hidden sm:inline">SCRIPTS · DESKTOP APPS</span>
              <span className="font-dot text-[11px] font-bold tracking-[0.16em] text-[var(--accent)]">
                {t.about.specStatus}
              </span>
            </div>
          </div>

          {/* Kinetic scroll-illuminated statement + secondary narrative */}
          <div className="max-w-4xl">
            <p
              data-scatter="up"
              data-scatter-mode="exit-only"
              data-scatter-order="2"
              className="font-sans text-2xl font-semibold tracking-[-0.025em] leading-[1.2] text-[var(--text-primary)] sm:text-4xl lg:text-[42px]"
            >
              {words.map((word, idx) => (
                <span key={`${idx}-${word}`}>
                  <span
                    ref={(el) => {
                      wordRefs.current[idx] = el;
                    }}
                    className="inline-block transition-opacity duration-150 will-change-[opacity]"
                  >
                    {word}
                  </span>
                  {idx < words.length - 1 ? " " : ""}
                </span>
              ))}
            </p>

            <p
              data-scatter="left"
              data-scatter-order="2"
              className="mt-7 max-w-2xl font-sans text-base leading-[1.72] text-[var(--text-secondary)] sm:text-[17px]"
            >
              {t.about.p2}
            </p>
          </div>
        </div>

        {/* Frameless 3-column monumental telemetry strip */}
        <div
          data-scatter-group=""
          className="mt-14 grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]/45 backdrop-blur-sm lg:mt-20 lg:grid-cols-12 lg:divide-x lg:divide-y-0"
        >
          {/* Featured Installs */}
          <div
            data-scatter="left"
            data-scatter-order="0"
            onPointerMove={handleColMove}
            onPointerEnter={handleColEnter}
            onPointerLeave={handleColLeave}
            className="bento-sheen group relative px-1 py-7 transition-colors hover:bg-[var(--accent-soft)]/15 sm:px-6 lg:col-span-6 lg:px-8 lg:py-9"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="font-mono-code text-xs uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                {t.about.statInstalls}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono-code text-[10px] font-semibold tracking-wider text-[var(--accent)]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
                <span>{t.about.liveTag}</span>
              </span>
            </div>

            <div className="font-display mb-2.5 text-5xl font-bold tracking-[-0.04em] tabular-nums text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)] sm:text-6xl lg:text-7xl">
              <RollingNumber value={installs} active={inView} lang={lang} />
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
                {t.about.installsSub}
              </p>
              <span className="hidden shrink-0 font-mono-code text-[11px] text-[var(--text-muted)] sm:inline">
                YTP · TGP
              </span>
            </div>
          </div>

          {/* Projects Count */}
          <div
            data-scatter="down"
            data-scatter-order="1"
            onPointerMove={handleColMove}
            onPointerEnter={handleColEnter}
            onPointerLeave={handleColLeave}
            className="bento-sheen group relative px-1 py-7 transition-colors hover:bg-[var(--accent-soft)]/15 sm:px-6 lg:col-span-3 lg:px-7 lg:py-9"
          >
            <div className="mb-3 font-mono-code text-xs uppercase tracking-[0.14em] text-[var(--text-secondary)]">
              {t.about.statProjects}
            </div>
            <div className="font-display mb-2.5 text-4xl font-bold tracking-[-0.035em] tabular-nums text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)] sm:text-5xl lg:text-6xl">
              <RollingNumber
                value={PROJECTS.length}
                active={inView}
                lang={lang}
                suffix=""
              />
            </div>
            <div className="font-mono-code text-[11px] text-[var(--text-muted)]">
              {t.about.projectsTags}
            </div>
          </div>

          {/* GitHub Stars */}
          <div
            data-scatter="right"
            data-scatter-order="2"
            onPointerMove={handleColMove}
            onPointerEnter={handleColEnter}
            onPointerLeave={handleColLeave}
            className="bento-sheen group relative px-1 py-7 transition-colors hover:bg-[var(--accent-soft)]/15 sm:px-6 lg:col-span-3 lg:px-7 lg:py-9"
          >
            <div className="mb-3 font-mono-code text-xs uppercase tracking-[0.14em] text-[var(--text-secondary)]">
              {t.about.statStars}
            </div>
            <div className="font-display mb-2.5 text-4xl font-bold tracking-[-0.035em] tabular-nums text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)] sm:text-5xl lg:text-6xl">
              {totalStars > 0 ? (
                <RollingNumber value={totalStars} active={inView} lang={lang} suffix="" />
              ) : (
                "—"
              )}
            </div>
            <div className="font-mono-code text-[11px] text-[var(--text-muted)]">
              {t.about.starsTags}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
