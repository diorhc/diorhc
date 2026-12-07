import {
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Copy, Star } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { PROJECTS, type ProjectItem, type ProjectMedia } from "@/data/projects";
import { useLang, useT } from "@/lib/store";
import { cn, withBase } from "@/lib/utils";
import {
  setWorldAccentShift,
  setWorldProjectProgress,
  triggerWorldImpulse,
  worldTelemetry,
} from "@/lib/worldBridge";

type Lang = "ru" | "en";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

function ProjectSlide({
  project,
  idx,
  total,
  starCount,
  lang,
  slideRef,
}: {
  project: ProjectItem;
  idx: number;
  total: number;
  starCount: number;
  lang: Lang;
  slideRef: (el: HTMLElement | null) => void;
}) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const t = useT();
  const projectHref = withBase(`${lang === "en" ? "en/" : ""}projects/${project.id}/`);
  const indexTag = String(idx + 1).padStart(2, "0");
  const totalTag = String(total).padStart(2, "0");

  const handlePointerMove = (e: PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const handlePointerEnter = (e: PointerEvent<HTMLElement>) => {
    if (prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((rect.left + rect.width / 2) / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -(((rect.top + rect.height / 2) / Math.max(window.innerHeight, 1)) * 2 - 1);
    setWorldAccentShift(PROJECT_ACCENT_SHIFT[project.id] ?? 0);
    triggerWorldImpulse(nx, ny, 0.9);
  };

  const handlePointerLeave = () => {
    if (prefersReducedMotion) return;
    setWorldAccentShift(0);
  };

  return (
    <article
      ref={slideRef}
      data-project-slide={idx}
      onPointerMove={handlePointerMove}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      className="bento-sheen card-rim group relative flex w-full flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] backdrop-blur-xl transition-colors duration-300 hover:border-[var(--accent-border)] will-change-transform lg:w-[min(880px,74vw)] lg:shrink-0"
    >
      {/* Top 2.38:1 Uncropped Media Showcase Stage */}
      {project.soon ? (
        <div
          aria-hidden="true"
          className="relative block aspect-[960/404] w-full shrink-0 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-base)]"
        >
          <ProjectMediaView media={project.media} />
          <span className="pointer-events-none absolute left-4 top-4 z-10 rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-2.5 py-0.5 font-dot text-[11px] font-bold tracking-widest text-[var(--text-primary)] backdrop-blur-md">
            {indexTag}
          </span>
        </div>
      ) : (
        <a
          href={projectHref}
          aria-label={project.title}
          style={{ viewTransitionName: `project-media-${project.id}` }}
          className="relative block aspect-[960/404] w-full shrink-0 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-base)] focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
        >
          <ProjectMediaView media={project.media} />
          <span className="pointer-events-none absolute left-4 top-4 z-10 rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-2.5 py-0.5 font-dot text-[11px] font-bold tracking-widest text-[var(--text-primary)] backdrop-blur-md">
            {indexTag}
          </span>
        </a>
      )}

      {/* Bottom 2-Column Editorial Info Bar */}
      <div className="relative z-10 grid grid-cols-1 gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-8 lg:px-7 lg:py-6">
        <div className="flex flex-col justify-between gap-4">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="font-mono-code text-[11px] font-semibold tracking-[0.14em] text-[var(--text-muted)]">
                {indexTag} / {totalTag}
              </span>
              <Badge>{project.badge[lang]}</Badge>
              {project.soon && <Badge variant="secondary">{t.projects.soon}</Badge>}
              {starCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 font-mono-code text-[11px] text-[var(--text-secondary)]">
                  <Star className="h-3 w-3 fill-[var(--accent)] text-[var(--accent)]" aria-hidden="true" />
                  {starCount}
                  <span className="sr-only">GitHub stars</span>
                </span>
              )}
            </div>

            <h3 className="font-display mb-2 text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              {project.soon ? (
                project.title
              ) : (
                <a
                  href={projectHref}
                  style={{ viewTransitionName: `project-title-${project.id}` }}
                  className="group/title inline-flex items-center gap-2 decoration-[var(--accent)] decoration-2 underline-offset-4 hover:underline"
                >
                  {project.title}
                  <ArrowRight
                    className="h-5 w-5 text-[var(--text-muted)] transition-transform group-hover/title:translate-x-1 group-hover/title:text-[var(--accent)]"
                    aria-hidden="true"
                  />
                </a>
              )}
            </h3>

            <p className="text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              {project.summary[lang]}
            </p>
          </div>

          <ul className="flex flex-wrap gap-1.5">
            {project.tech.map((tech) => (
              <li
                key={tech}
                className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 font-mono-code text-[11px] text-[var(--text-secondary)]"
              >
                {tech}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col justify-between gap-5 border-t border-dotted border-[var(--border-subtle)] pt-4 lg:border-l lg:border-t-0 lg:border-solid lg:pl-7 lg:pt-0">
          {project.features[lang].length > 0 ? (
            <ul className="space-y-2">
              {project.features[lang].map((feature) => (
                <li
                  key={feature}
                  className="flex items-start gap-2 text-xs leading-snug text-[var(--text-secondary)] sm:text-[13px]"
                >
                  <Check
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div />
          )}

          {project.links.length > 0 && (
            <div className="flex flex-wrap gap-2 lg:justify-end">
              {project.links.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]",
                    link.variant === "secondary"
                      ? "border border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent-border)]"
                      : "bg-[var(--accent)] text-[var(--accent-fg)]"
                  )}
                >
                  <span>{link.label[lang]}</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </a>
              ))}
            </div>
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
  const lang = useLang();
  const t = useT();

  const sectionRef = useRef<HTMLElement>(null);
  const headerWrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const railBarRef = useRef<HTMLSpanElement>(null);
  const slideRefs = useRef<Array<HTMLElement | null>>([]);
  const lastActiveRef = useRef(0);
  const lastProjProgressRef = useRef(0);
  const lastSectionScatterRef = useRef(0);
  const lastIsExitingRef = useRef(false);

  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => () => setWorldAccentShift(0), []);

  // Horizontal sticky scroll translation + velocity skew + per-project 3D morph sync
  useLayoutEffect(() => {
    const sectionEl = sectionRef.current;
    const trackEl = trackRef.current;
    if (!sectionEl || !trackEl) return;

    let idleResetTimer = 0;

    const applySlideVisuals = (
      projProgress: number,
      skewDeg: number,
      sectionScatter: number,
      isExiting: boolean
    ) => {
      const headerEl = headerWrapRef.current;
      if (headerEl) {
        const hs = sectionScatter * sectionScatter;
        if (hs < 0.004) {
          headerEl.style.transform = "";
          headerEl.style.filter = "";
          headerEl.style.opacity = "";
        } else {
          headerEl.style.transform = `translate3d(0, ${((isExiting ? -28 : 28) * hs).toFixed(1)}px, 0) scale(${(1 - hs * 0.04).toFixed(3)})`;
          headerEl.style.filter = `blur(${(hs * 4).toFixed(1)}px)`;
          headerEl.style.opacity = Math.max(0.08, 1 - hs * 0.9).toFixed(3);
        }
      }

      slideRefs.current.forEach((el, i) => {
        if (!el) return;
        const delta = i - projProgress;
        const dist = clamp(Math.abs(delta), 0, 1);
        const depthEase = dist * dist;
        const secEase = sectionScatter * sectionScatter;

        const ty = depthEase * 18 + (isExiting ? -34 : 34) * secEase;
        const rot = clamp(delta, -1, 1) * depthEase * 1.8;
        const scale = (1 - depthEase * 0.06) * (1 - secEase * 0.055);
        const opacity = (1 - depthEase * 0.52) * (1 - secEase * 0.88);
        const blur = depthEase * 3.0 + secEase * 4.5;

        if (depthEase < 0.004 && secEase < 0.004 && Math.abs(skewDeg) <= 0.08) {
          el.style.transform = "";
          el.style.opacity = "";
          el.style.filter = "";
          return;
        }

        const skewPart =
          Math.abs(skewDeg) > 0.08 ? ` skewX(${skewDeg.toFixed(2)}deg)` : "";
        el.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(2)}deg)${skewPart}`;
        el.style.opacity = Math.max(0.08, opacity).toFixed(3);
        el.style.filter = blur > 0.15 ? `blur(${blur.toFixed(1)}px)` : "";
      });
    };

    const clearDesktopVisuals = () => {
      if (headerWrapRef.current) {
        headerWrapRef.current.style.transform = "";
        headerWrapRef.current.style.filter = "";
        headerWrapRef.current.style.opacity = "";
      }
      for (const el of slideRefs.current) {
        if (el) {
          el.style.transform = "";
          el.style.opacity = "";
          el.style.filter = "";
        }
      }
    };

    const syncHorizontal = () => {
      const isDesktop = window.innerWidth >= 1024 && !prefersReducedMotion;
      if (!isDesktop) {
        trackEl.style.transform = "";
        clearDesktopVisuals();
        return;
      }

      const sectionRect = sectionEl.getBoundingClientRect();
      const vh = Math.max(window.innerHeight, 320);
      const enterScatter = clamp((sectionRect.top - vh * 0.04) / (vh * 0.65), 0, 1);
      const exitScatter = clamp((vh * 0.96 - sectionRect.bottom) / (vh * 0.65), 0, 1);
      const sectionScatter = Math.max(enterScatter, exitScatter);
      const isExiting = exitScatter > enterScatter;

      const stickyDist = Math.max(
        sectionEl.offsetHeight - window.innerHeight,
        1
      );
      const progress = clamp(-sectionRect.top / stickyDist, 0, 1);
      const firstSlide = slideRefs.current[0];
      const lastSlide = slideRefs.current[PROJECTS.length - 1];
      const maxShift =
        firstSlide && lastSlide
          ? Math.max(
              lastSlide.offsetLeft +
                lastSlide.offsetWidth / 2 -
                window.innerWidth / 2,
              0
            )
          : Math.max(trackEl.scrollWidth - window.innerWidth, 0);

      trackEl.style.transform = `translate3d(${(-progress * maxShift).toFixed(1)}px, 0, 0)`;

      if (railBarRef.current) {
        railBarRef.current.style.transform = `scaleX(${progress.toFixed(3)})`;
      }

      const projProgress = progress * (PROJECTS.length - 1);
      setWorldProjectProgress(projProgress);

      const nextIdx = Math.round(projProgress);
      if (nextIdx !== lastActiveRef.current) {
        lastActiveRef.current = nextIdx;
        setActiveIdx(nextIdx);
        triggerWorldImpulse(0, 0, 0.58);
      }

      const vel = worldTelemetry.scrollVelocity;
      const skewDeg = clamp(-vel * 2.8, -3.2, 3.2);

      lastProjProgressRef.current = projProgress;
      lastSectionScatterRef.current = sectionScatter;
      lastIsExitingRef.current = isExiting;
      applySlideVisuals(projProgress, skewDeg, sectionScatter, isExiting);

      window.clearTimeout(idleResetTimer);
      idleResetTimer = window.setTimeout(() => {
        applySlideVisuals(
          lastProjProgressRef.current,
          0,
          lastSectionScatterRef.current,
          lastIsExitingRef.current
        );
      }, 130);
    };

    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => {
          ticking = false;
          syncHorizontal();
        });
      }
    };

    // Mobile vertical intersection observer syncs 3D shapes per card
    const io = new IntersectionObserver(
      (entries) => {
        if (window.innerWidth >= 1024 && !prefersReducedMotion) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number(
            (entry.target as HTMLElement).dataset.projectSlide ?? "0"
          );
          if (!Number.isNaN(idx)) {
            setActiveIdx(idx);
            setWorldProjectProgress(idx);
          }
        }
      },
      { threshold: 0.45 }
    );

    slideRefs.current.forEach((el) => {
      if (el) io.observe(el);
    });

    syncHorizontal();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.clearTimeout(idleResetTimer);
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      clearDesktopVisuals();
    };
  }, [prefersReducedMotion]);

  const jumpToSlide = (idx: number) => {
    const sectionEl = sectionRef.current;
    if (!sectionEl) return;
    const stickyDist = Math.max(
      sectionEl.offsetHeight - window.innerHeight,
      1
    );
    const targetTop =
      sectionEl.offsetTop + (idx / Math.max(PROJECTS.length - 1, 1)) * stickyDist;
    window.scrollTo({
      top: Math.round(targetTop),
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  return (
    <MotionConfig reducedMotion="user">
      <section
        id="projects"
        ref={sectionRef}
        aria-labelledby="projects-title"
        className={cn(
          "relative",
          !prefersReducedMotion && "lg:h-[360svh]"
        )}
      >
        <div className="py-24 lg:sticky lg:top-0 lg:flex lg:h-[100svh] lg:flex-col lg:justify-center lg:overflow-hidden lg:py-0">
          <div
            ref={headerWrapRef}
            className="mx-auto w-full max-w-[1180px] px-5 sm:px-7 will-change-transform"
          >
            <div data-scatter-group="" className="lg:contents">
              <div
                data-scatter="up"
                data-scatter-order="0"
                data-scatter-scope="mobile"
              >
                <SectionLabel
                  id="projects-title"
                  text={t.projects.eyebrow}
                  className="mb-8 lg:mb-5"
                />
              </div>
            </div>

            {/* Desktop Chapter Index Navigation Pills */}
            <div className="mb-6 hidden items-center justify-between gap-4 lg:flex">
              <div
                className="flex flex-wrap items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] p-1 backdrop-blur-xl"
                role="tablist"
                aria-label={t.projects.eyebrow}
              >
                {PROJECTS.map((project, idx) => {
                  const isActive = activeIdx === idx;
                  return (
                    <button
                      key={project.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-project-tab={project.id}
                      onClick={() => jumpToSlide(idx)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 font-mono-code text-[11px] font-semibold tracking-wider transition-all",
                        isActive
                          ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <span className="opacity-70">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span>{project.title}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 font-mono-code text-[11px] font-semibold tracking-widest text-[var(--text-muted)] tabular-nums">
                <span className="text-[var(--accent)]">
                  {String(activeIdx + 1).padStart(2, "0")}
                </span>
                <span>/</span>
                <span>{String(PROJECTS.length).padStart(2, "0")}</span>
                <span className="h-[3px] w-28 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                  <span
                    ref={railBarRef}
                    className="block h-full w-full origin-left bg-[var(--accent)]"
                    style={{ transform: "scaleX(0)" }}
                  />
                </span>
              </div>
            </div>
          </div>

          {/* Horizontal Sticky Track on Desktop / Vertical Stack on Mobile */}
          <div
            ref={trackRef}
            className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-5 sm:px-7 lg:mx-0 lg:max-w-none lg:flex-row lg:flex-nowrap lg:items-center lg:gap-16 lg:px-[max(2rem,calc(50vw-min(440px,37vw)))] will-change-transform"
          >
            {PROJECTS.map((project, idx) => (
              <div key={project.id} data-scatter-group="" className="w-full lg:contents">
                <div
                  data-scatter={idx % 2 === 0 ? "left" : "right"}
                  data-scatter-order="0"
                  data-scatter-scope="mobile"
                  className="w-full lg:contents"
                >
                  <ProjectSlide
                    project={project}
                    idx={idx}
                    total={PROJECTS.length}
                    starCount={project.repoName ? starsMap[project.repoName] ?? 0 : 0}
                    lang={lang}
                    slideRef={(el) => {
                      slideRefs.current[idx] = el;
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
