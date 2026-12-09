import {
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowRight, ArrowUpRight, ChevronRight, Copy, Star } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { SectionLabel } from "@/components/ui/section-label";
import { PROJECTS, type ProjectItem, type ProjectMedia } from "@/data/projects";
import { type FrameState, onFrame, onScrollFrame } from "@/lib/frame";
import { useLang, useT } from "@/lib/store";
import { playClick, playSlideStep } from "@/lib/sound";
import { cn, withBase } from "@/lib/utils";
import {
  getWorldFallback,
  setWorldAccentShift,
  setWorldProjectProgress,
  subscribeWorldFallback,
  triggerWorldImpulse,
} from "@/lib/worldBridge";
import { ScatterReady } from "@/components/ui/scatter-ready";

type Lang = "ru" | "en";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Maps linear scroll progress [0..1] onto a 4-stop staircase across [0..3]
 * so each 3D project sculpture locks completely flat (~70% dwell) and only
 * morphs cleanly inside 3 narrow transition bands.
 */
function mapProjectStaircase(progress: number): number {
  const p = clamp(progress, 0, 1);
  if (p <= 0.18) return 0;
  if (p < 0.28) return smoothstep01((p - 0.18) / 0.1);
  if (p <= 0.45) return 1;
  if (p < 0.55) return 1 + smoothstep01((p - 0.45) / 0.1);
  if (p <= 0.72) return 2;
  if (p < 0.82) return 2 + smoothstep01((p - 0.72) / 0.1);
  return 3;
}

const PROJECT_ACCENT_SHIFT: Record<string, number> = {
  "youtube-plus": 0.15,
  "telegram-plus": 1.0,
  ytdl: -0.85,
  "discord-plus": 0.65,
};

const YTDL_TARGETS = [
  { url: "youtube.com/watch?v=dQw4w9…", format: "1080p · MP4" },
  { url: "vkvideo.ru/video-215…", format: "1080p · MP4" },
  { url: "dzen.ru/video/watch/…", format: "Audio · M4A" },
] as const;

/**
 * Still of the project. Background images, not <img>: Chrome fetches a hidden
 * lazy <img> anyway, while a display:none element's background is never
 * requested, so only the active theme's file loads.
 */
function MediaImage({ media }: { media: Extract<ProjectMedia, { kind: "image" }> }) {
  const layer =
    "absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-[1.03]";
  return (
    <>
      <div
        className={cn(layer, "dark:hidden")}
        style={{ backgroundImage: `url("${withBase(media.light)}")` }}
      />
      <div
        className={cn(layer, "hidden dark:block")}
        style={{ backgroundImage: `url("${withBase(media.dark)}")` }}
      />
    </>
  );
}

/** The YTDL window: cycles gently across supported platforms and output formats. */
function YtdlMock() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const id = window.setInterval(() => {
      setStep((s) => (s + 1) % YTDL_TARGETS.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [prefersReducedMotion]);

  const current = YTDL_TARGETS[step];

  return (
    <div className="pointer-events-none flex h-full items-center justify-center bg-[radial-gradient(120%_90%_at_70%_0%,var(--accent-soft),transparent_60%)] p-5 sm:p-7">
      <div className="w-full max-w-[460px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-[var(--shadow-md)] transition-transform duration-500 group-hover:scale-[1.02]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
            <span className="ml-2 font-mono-code text-[11px] text-[var(--text-muted)]">
              YTDL
            </span>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={current.format}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -3 }}
              transition={{ duration: 0.22 }}
              className="rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[var(--accent)]"
            >
              {current.format}
            </motion.span>
          </AnimatePresence>
        </div>
        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-3 rounded-full border border-[var(--border-strong)] bg-[var(--bg-base)] px-4 py-2.5">
            <div className="min-w-0 flex-1 overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={current.url}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.24 }}
                  className="block truncate font-mono-code text-[12px] text-[var(--text-secondary)] sm:text-[13px]"
                >
                  {current.url}
                  <span className="caret-blink ml-0.5 inline-block h-3.5 w-px translate-y-0.5 bg-[var(--accent)]" />
                </motion.span>
              </AnimatePresence>
            </div>
            <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProjectMediaView({ media }: { media: ProjectMedia }) {
  switch (media.kind) {
    case "image":
      return <MediaImage media={media} />;
    case "ytdl-ui":
      return <YtdlMock />;
  }
}

/** Compact card shown only on mobile viewports or when WebGL / motion is unavailable. */
function CompactProjectCard({
  project,
  idx,
  starCount,
  lang,
  cardRef,
}: {
  project: ProjectItem;
  idx: number;
  starCount: number;
  lang: Lang;
  cardRef: (el: HTMLElement | null) => void;
}) {
  const t = useT();
  const projectHref = withBase(`${lang === "en" ? "en/" : ""}projects/${project.id}/`);
  const indexTag = String(idx + 1).padStart(2, "0");
  const primaryExt = project.links[0];

  return (
    <article
      ref={cardRef}
      data-project-slide={idx}
      className="card-rim group flex flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] backdrop-blur-xl transition-colors duration-300 hover:border-[var(--accent-border)]"
    >
      {project.soon ? (
        <div
          aria-hidden="true"
          className="relative block aspect-[960/404] w-full shrink-0 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-base)]"
        >
          <ProjectMediaView media={project.media} />
        </div>
      ) : (
        <a
          href={projectHref}
          aria-label={project.title}
          style={{ viewTransitionName: `project-media-${project.id}` }}
          className="relative block aspect-[960/404] w-full shrink-0 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-base)] focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
        >
          <ProjectMediaView media={project.media} />
        </a>
      )}

      <div className="flex flex-1 flex-col justify-between gap-3.5 p-5">
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <span className="font-mono-code text-xs font-semibold text-[var(--accent)]">
                {indexTag}
              </span>
              <h3 className="font-display truncate text-xl font-bold tracking-tight text-[var(--text-primary)]">
                {project.soon ? (
                  project.title
                ) : (
                  <a
                    href={projectHref}
                    className="decoration-[var(--accent)] decoration-2 underline-offset-4 hover:underline"
                  >
                    {project.title}
                  </a>
                )}
              </h3>
            </div>

            {project.soon ? (
              <span className="shrink-0 font-mono-code text-xs font-semibold text-[var(--accent)]">
                {t.projects.soon}
              </span>
            ) : (
              starCount > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 font-mono-code text-xs text-[var(--text-secondary)]">
                  <Star
                    className="h-3 w-3 fill-[var(--accent)] text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  {starCount}
                </span>
              )
            )}
          </div>

          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
            {project.summary[lang]}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {!project.soon && (
            <a
              href={projectHref}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <span>{t.skills.openProject}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {primaryExt && (
            <a
              href={primaryExt.href}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex h-9 items-center gap-1 rounded-full px-4 text-xs font-semibold transition-colors active:scale-[0.98]",
                project.soon
                  ? "border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]"
                  : "border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
              )}
            >
              <span>{primaryExt.label[lang]}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProjectsBento({
  stars: starsMap = {},
}: {
  /** Stars per repo, fetched at build time. */
  stars?: Record<string, number>;
}) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const worldFallback = useSyncExternalStore(
    subscribeWorldFallback,
    getWorldFallback,
    () => false
  );
  const useFallbackCards = prefersReducedMotion || worldFallback;
  const lang = useLang();
  const t = useT();

  const sectionRef = useRef<HTMLElement>(null);
  const headerWrapRef = useRef<HTMLDivElement>(null);
  const footerWrapRef = useRef<HTMLDivElement>(null);
  const railBarRef = useRef<HTMLSpanElement>(null);
  const cardRefs = useRef<Array<HTMLElement | null>>([]);
  const lastActiveRef = useRef(0);

  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => () => setWorldAccentShift(0), []);

  // Scroll-linked 3D particle morph across all 4 project sculptures + HUD scatter choreography
  useLayoutEffect(() => {
    const sectionEl = sectionRef.current;
    if (!sectionEl) return;

    let stickyDist = 1;
    let wasDesktop: boolean | null = null;
    let sectionTop = 0;
    let sectionBottom = 0;
    let pendingWrite = false;

    const clearChromeVisuals = () => {
      for (const el of [headerWrapRef.current, footerWrapRef.current]) {
        if (el) {
          el.style.transform = "";
          el.style.filter = "";
          el.style.opacity = "";
          el.style.visibility = "";
        }
      }
    };

    const applyEdgeScatter = (
      sectionScatter: number,
      isExiting: boolean,
      footerEdge: number
    ) => {
      const ease = sectionScatter * sectionScatter;
      const headerEl = headerWrapRef.current;
      const footerEl = footerWrapRef.current;

      if (headerEl) {
        if (ease < 0.004) {
          headerEl.style.transform = "";
          headerEl.style.filter = "";
          headerEl.style.opacity = "";
        } else {
          headerEl.style.transform = `translate3d(0, ${((isExiting ? -22 : 22) * ease).toFixed(1)}px, 0)`;
          headerEl.style.filter = `blur(${(ease * 4).toFixed(1)}px)`;
          headerEl.style.opacity = Math.max(0.06, 1 - ease * 0.92).toFixed(3);
        }
      }

      if (footerEl) {
        if (footerEdge < 0.004) {
          footerEl.style.transform = "";
          footerEl.style.filter = "";
          footerEl.style.opacity = "";
          footerEl.style.visibility = "";
        } else {
          const fEase = footerEdge * footerEdge;
          footerEl.style.transform = `translate3d(0, ${(footerEdge * 8).toFixed(1)}px, 0)`;
          footerEl.style.filter = `blur(${(fEase * 4).toFixed(1)}px)`;
          footerEl.style.opacity = Math.max(0, 1 - fEase).toFixed(3);
          footerEl.style.visibility = footerEdge >= 0.99 ? "hidden" : "";
        }
      }
    };

    const measure = (s: FrameState) => {
      if (s.vw < 1024 || useFallbackCards) {
        pendingWrite = true;
        return;
      }
      if (s.layoutChanged || wasDesktop !== true) {
        stickyDist = Math.max(sectionEl.offsetHeight - s.vh, 1);
      }
      const r = sectionEl.getBoundingClientRect();
      sectionTop = r.top;
      sectionBottom = r.bottom;
      pendingWrite = true;
    };

    const syncDesktop = (s: FrameState) => {
      const isDesktop = s.vw >= 1024 && !useFallbackCards;
      if (!isDesktop) {
        if (wasDesktop !== false) clearChromeVisuals();
        wasDesktop = false;
        return;
      }
      const enteringDesktop = wasDesktop !== true;
      wasDesktop = true;

      const vh = Math.max(s.vh, 320);
      const enterScatter = clamp((sectionTop - vh * 0.04) / (vh * 0.65), 0, 1);
      const exitScatter = clamp((vh * 0.96 - sectionBottom) / (vh * 0.65), 0, 1);
      const sectionScatter = Math.max(enterScatter, exitScatter);
      const isExiting = exitScatter > enterScatter;
      const footerEdge = clamp(Math.max(sectionTop, vh - sectionBottom) / 36, 0, 1);

      const progress = clamp(-sectionTop / stickyDist, 0, 1);

      if (railBarRef.current) {
        railBarRef.current.style.transform = `scaleX(${progress.toFixed(3)})`;
      }

      const projProgress = mapProjectStaircase(progress);
      setWorldProjectProgress(projProgress);

      const nextIdx = Math.round(projProgress);
      if (enteringDesktop) {
        lastActiveRef.current = nextIdx;
        setActiveIdx(nextIdx);
        setWorldAccentShift(PROJECT_ACCENT_SHIFT[PROJECTS[nextIdx].id] ?? 0);
      } else if (nextIdx !== lastActiveRef.current) {
        lastActiveRef.current = nextIdx;
        setActiveIdx(nextIdx);
        playSlideStep(nextIdx);
        setWorldAccentShift(PROJECT_ACCENT_SHIFT[PROJECTS[nextIdx].id] ?? 0);
        triggerWorldImpulse(0, 0, 0.64);
      }

      applyEdgeScatter(sectionScatter, isExiting, footerEdge);
    };

    // Mobile vertical intersection observer syncs 3D shapes per card
    const io = new IntersectionObserver(
      (entries) => {
        if (window.innerWidth >= 1024 && !useFallbackCards) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number((entry.target as HTMLElement).dataset.projectSlide ?? "0");
          if (!Number.isNaN(idx)) {
            lastActiveRef.current = idx;
            setActiveIdx(idx);
            setWorldProjectProgress(idx);
          }
        }
      },
      { threshold: 0.45 }
    );

    cardRefs.current.forEach((el) => {
      if (el) io.observe(el);
    });

    const reader = onScrollFrame("read", measure);
    const stopWrite = onFrame("write", (s) => {
      if (!pendingWrite) return;
      pendingWrite = false;
      syncDesktop(s);
    });

    return () => {
      io.disconnect();
      reader.stop();
      stopWrite();
      clearChromeVisuals();
    };
  }, [useFallbackCards]);

  const handleStageClick = (e: MouseEvent<HTMLDivElement>) => {
    const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -((e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1);
    triggerWorldImpulse(nx, ny, 1.0);
    playClick();
  };

  const activeProject = PROJECTS[activeIdx] ?? PROJECTS[0];
  const activeStars = activeProject.repoName
    ? (starsMap[activeProject.repoName] ?? 0)
    : 0;
  const activeHref = withBase(
    `${lang === "en" ? "en/" : ""}projects/${activeProject.id}/`
  );
  const activeExt = activeProject.links[0];

  return (
    <MotionConfig reducedMotion="user">
      <ScatterReady />
      <section
        id="projects"
        ref={sectionRef}
        aria-labelledby="projects-title"
        className={cn("relative", !useFallbackCards && "lg:h-[320svh]")}
      >
        <h2 id="projects-title" className="sr-only">
          {t.projects.eyebrow}
        </h2>

        {/* Desktop Full-Stage 3D Cinema (unobstructed center sculptures + bottom 404-style HUD) */}
        {!useFallbackCards && (
          <div className="sticky top-0 hidden h-[100svh] flex-col justify-between overflow-hidden lg:flex">
            {/* Top Minimal Section Label */}
            <div
              ref={headerWrapRef}
              className="pointer-events-none mx-auto w-full max-w-[1040px] px-24 pt-7 xl:px-7 will-change-transform"
            >
              <SectionLabel
                id="projects-stage-title"
                text={t.projects.eyebrow}
                className="mb-0"
                decorative
              />
            </div>

            {/* Pure Open 3D Stage Window for GPU Project Particle Sculptures */}
            <div
              onClick={handleStageClick}
              className="relative flex-1 cursor-crosshair"
              aria-hidden="true"
            />

            {/* Bottom Frameless Cinema Control Strip (clear of TelemetryHud & ScrollChrome) */}
            <div
              ref={footerWrapRef}
              className="pointer-events-none relative z-10 w-full bg-gradient-to-t from-[var(--bg-base)]/80 via-[var(--bg-base)]/35 to-transparent pb-[78px] pt-10 will-change-transform"
            >
              <div className="mx-auto w-full max-w-[1040px] px-24 xl:px-7">
                {/* Hairline Scroll Progress */}
                <div className="mb-4 h-px w-full overflow-hidden bg-[var(--border-subtle)]/70">
                  <span
                    ref={railBarRef}
                    className="block h-full w-full origin-left bg-[var(--accent)]"
                    style={{ transform: "scaleX(0)" }}
                  />
                </div>

                {/* 2-Column Strip (Zero Pagination — pure project info + actions) */}
                <div className="flex items-center justify-between gap-6">
                  {/* Left: Active Project Title, Stars/Status & 1-Line Summary */}
                  <div className="pointer-events-auto min-w-0">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`${lang}-${activeProject.id}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <div className="flex items-center gap-2.5">
                          <h3 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] xl:text-2xl">
                            {activeProject.soon ? (
                              activeProject.title
                            ) : (
                              <a
                                href={activeHref}
                                style={{
                                  viewTransitionName: `project-title-${activeProject.id}`,
                                }}
                                className="decoration-[var(--accent)] decoration-2 underline-offset-4 hover:underline"
                              >
                                {activeProject.title}
                              </a>
                            )}
                          </h3>

                          {activeProject.soon ? (
                            <span className="font-mono-code text-xs font-semibold text-[var(--accent)]">
                              {t.projects.soon}
                            </span>
                          ) : (
                            activeStars > 0 && (
                              <span className="inline-flex items-center gap-1 font-mono-code text-xs text-[var(--text-muted)]">
                                <Star
                                  className="h-3 w-3 fill-[var(--accent)] text-[var(--accent)]"
                                  aria-hidden="true"
                                />
                                <span>{activeStars}</span>
                              </span>
                            )
                          )}
                        </div>

                        <p className="mt-1 line-clamp-2 min-h-[2lh] max-w-[560px] text-xs leading-relaxed text-pretty text-[var(--text-secondary)] xl:text-[13px]">
                          {activeProject.summary[lang]}
                        </p>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Right: Compact Action Pills */}
                  <div className="pointer-events-auto shrink-0">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`${lang}-cta-${activeProject.id}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="flex items-center gap-2"
                      >
                        {!activeProject.soon && (
                          <a
                            href={activeHref}
                            className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-fg)] transition-transform hover:-translate-y-0.5 active:scale-[0.98] xl:text-sm"
                          >
                            <span>{t.skills.openProject}</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                        {activeExt && (
                          <a
                            href={activeExt.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                              "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-semibold backdrop-blur-md transition-colors active:scale-[0.98] xl:text-sm",
                              activeProject.soon
                                ? "border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]"
                                : "border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
                            )}
                          >
                            <span>{activeExt.label[lang]}</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Mobile & Reduced-Motion / WebGL-Fallback Compact Cards */}
        <div
          className={cn(
            "mx-auto w-full max-w-[1180px] px-5 sm:px-7",
            useFallbackCards ? "py-24" : "py-20 lg:hidden"
          )}
        >
          <div data-scatter-group="">
            <div data-scatter="up" data-scatter-order="0" data-scatter-scope="mobile">
              <SectionLabel
                id="projects-mobile-title"
                text={t.projects.eyebrow}
                className="mb-8"
                decorative
              />
            </div>
          </div>

          <div
            className={cn(
              useFallbackCards
                ? "grid grid-cols-1 gap-6 md:grid-cols-2"
                : "flex flex-col gap-6"
            )}
          >
            {PROJECTS.map((project, idx) => (
              <div key={project.id} data-scatter-group="">
                <div
                  data-scatter={idx % 2 === 0 ? "left" : "right"}
                  data-scatter-order="0"
                  data-scatter-scope="mobile"
                >
                  <CompactProjectCard
                    project={project}
                    idx={idx}
                    starCount={project.repoName ? (starsMap[project.repoName] ?? 0) : 0}
                    lang={lang}
                    cardRef={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}
