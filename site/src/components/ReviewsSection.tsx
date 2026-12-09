import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowUpRight, ThumbsUp } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import {
  DEFAULT_GF_RATINGS,
  GREASYFORK_REVIEWS,
  type GreasyForkAggregate,
  type ReviewItem,
  type ReviewScript,
} from "@/data/reviews";
import { type Lang } from "@/data/i18n";
import { invalidatePageLayoutMetrics } from "@/lib/activeSection";
import { type FrameState, onFrame } from "@/lib/frame";
import { loadGreasyForkStats } from "@/lib/greasyfork";
import { useLang, useT } from "@/lib/store";
import { cn } from "@/lib/utils";
import { triggerWorldImpulse, worldTelemetry } from "@/lib/worldBridge";
import { ScatterReady } from "@/components/ui/scatter-ready";

type ReviewFilter = "all" | ReviewScript;

interface ReviewCardProps {
  review: ReviewItem;
  lang: Lang;
  verifiedTag: string;
  openOriginal: string;
  className?: string;
  inertDuplicate?: boolean;
  onHoverImpulse?: (e: ReactPointerEvent<HTMLElement>) => void;
}

function ReviewCard({
  review,
  lang,
  verifiedTag,
  openOriginal,
  className,
  inertDuplicate = false,
  onHoverImpulse,
}: ReviewCardProps) {
  const localizedQuote = review.quote[lang];
  const showOriginal = review.original !== localizedQuote;
  const isYoutube = review.script === "youtube-plus";

  return (
    <article
      aria-hidden={inertDuplicate || undefined}
      onPointerEnter={onHoverImpulse}
      className={cn(
        "flex h-full flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-5 backdrop-blur-md transition-colors hover:border-[var(--accent-border)]",
        className
      )}
    >
      <div>
        <div className="mb-4 flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="font-mono-code inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] text-xs font-bold uppercase text-[var(--text-primary)]">
              {review.author.slice(0, 2)}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {review.author}
              </div>
              <div className="font-mono-code text-[11px] text-[var(--text-muted)]">
                {review.date}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Badge
              variant={isYoutube ? "default" : "secondary"}
              className="font-mono-code text-[10px]"
            >
              {review.scriptLabel}
            </Badge>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono-code text-[10px] font-semibold text-[var(--accent)]">
              <ThumbsUp className="h-2.5 w-2.5" aria-hidden="true" />
              {verifiedTag}
            </span>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-primary)]">
          “{localizedQuote}”
        </p>

        {showOriginal && (
          <div className="font-mono-code mt-2.5 flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)]/80 px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
            <span className="mt-0.5 shrink-0 rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {review.originalLang}
            </span>
            <p className="italic">{review.original}</p>
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-[var(--border-subtle)] pt-3">
        <a
          href={review.url}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={inertDuplicate ? -1 : undefined}
          className="-my-1 inline-flex min-h-6 items-center gap-1 py-1 font-mono-code text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
        >
          <span>{openOriginal}</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}

/**
 * Monumental Approval Showcase + Kinetic Dual-Row Review Marquee:
 * pairs live Greasy Fork telemetry with an opposing velocity-coupled marquee
 * that collapses into a clean grid when filtered or under reduced motion.
 */
export function ReviewsSection({
  initialStats = DEFAULT_GF_RATINGS,
}: {
  /** Greasy Fork ratings at build time; refreshed on the client. */
  initialStats?: GreasyForkAggregate;
}) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const lang = useLang();
  const t = useT();

  const [hydrated, setHydrated] = useState(false);
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [stats, setStats] = useState<GreasyForkAggregate>(initialStats);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const sectionRef = useRef<HTMLElement | null>(null);
  const row1Ref = useRef<HTMLDivElement | null>(null);
  const row2Ref = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadGreasyForkStats().then((fresh) => {
      if (!cancelled && fresh && fresh.good > 0) setStats(fresh);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const totalVotes = Math.max(1, stats.good + stats.ok + stats.bad);
  const positivePct = Math.round((stats.good / totalVotes) * 100);

  const showMarquee = hydrated && filter === "all" && !prefersReducedMotion;

  const filters: Array<{ value: ReviewFilter; label: string }> = [
    { value: "all", label: t.reviews.filterAll },
    { value: "youtube-plus", label: "YouTube +" },
    { value: "telegram-plus", label: "Telegram +" },
  ];

  const visibleReviews = useMemo(
    () =>
      filter === "all"
        ? GREASYFORK_REVIEWS
        : GREASYFORK_REVIEWS.filter((item) => item.script === filter),
    [filter]
  );

  const row2Reviews = useMemo(
    () => [...GREASYFORK_REVIEWS.slice(3), ...GREASYFORK_REVIEWS.slice(0, 3)],
    []
  );

  // Drive opposing-direction kinetic marquee rows with zero layout thrashing and offscreen pause
  useEffect(() => {
    if (!showMarquee) return;
    pausedRef.current = false;

    let stopTick: (() => void) | null = null;
    let x1 = 0;
    let x2 = 0;
    let half1 = 0;
    let half2 = 0;
    let speedFactor = 1;
    let smoothSkew = 0;
    let inViewport = true;

    const measureWidths = () => {
      half1 = row1Ref.current ? row1Ref.current.scrollWidth / 2 : 0;
      half2 = row2Ref.current ? row2Ref.current.scrollWidth / 2 : 0;
    };
    measureWidths();

    const ro = new ResizeObserver(measureWidths);
    if (row1Ref.current) ro.observe(row1Ref.current);
    if (row2Ref.current) ro.observe(row2Ref.current);

    // Write phase of the shared frame loop: no layout reads in here.
    const tick = (fs: FrameState): boolean => {
      if (!inViewport || document.hidden) {
        stopLoop();
        return false;
      }

      const dt = fs.dt;

      const targetFactor = pausedRef.current ? 0 : 1;
      speedFactor += (targetFactor - speedFactor) * Math.min(1, dt * 7);

      const vel = worldTelemetry.scrollVelocity;
      const scrollBoost = Math.min(Math.abs(vel), 2.4) * 42;
      const targetSkew = Math.max(-2.6, Math.min(2.6, -vel * 1.9));
      smoothSkew += (targetSkew - smoothSkew) * Math.min(1, dt * 8);

      const r1 = row1Ref.current;
      if (r1 && half1 > 0) {
        x1 -= (30 + scrollBoost) * speedFactor * dt;
        while (x1 <= -half1) x1 += half1;
        r1.style.transform = `translate3d(${x1.toFixed(2)}px, 0, 0) skewX(${smoothSkew.toFixed(2)}deg)`;
      }

      const r2 = row2Ref.current;
      if (r2 && half2 > 0) {
        x2 += (24 + scrollBoost * 0.85) * speedFactor * dt;
        while (x2 >= 0) x2 -= half2;
        r2.style.transform = `translate3d(${x2.toFixed(2)}px, 0, 0) skewX(${(-smoothSkew).toFixed(2)}deg)`;
      }

      return true;
    };

    const startLoop = () => {
      if (!stopTick && inViewport && !document.hidden) {
        stopTick = onFrame("write", tick);
      }
    };

    const stopLoop = () => {
      if (stopTick) {
        stopTick();
        stopTick = null;
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        inViewport = Boolean(entries[0]?.isIntersecting);
        if (inViewport) startLoop();
        else stopLoop();
      },
      { rootMargin: "160px 0px" }
    );
    if (sectionRef.current) io.observe(sectionRef.current);

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);

    startLoop();

    return () => {
      stopLoop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [showMarquee, lang]);

  const handleFilterClick = (next: ReviewFilter) => {
    setFilter(next);
    requestAnimationFrame(() => invalidatePageLayoutMetrics());
    if (!prefersReducedMotion) {
      triggerWorldImpulse(0, 0, 0.7);
    }
  };

  const handleCardHoverImpulse = (e: ReactPointerEvent<HTMLElement>) => {
    if (prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((rect.left + rect.width / 2) / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -(
      ((rect.top + rect.height / 2) / Math.max(window.innerHeight, 1)) * 2 -
      1
    );
    triggerWorldImpulse(nx, ny, 0.25);
  };

  return (
    <MotionConfig reducedMotion="user">
      <ScatterReady />
      <section
        id="reviews"
        ref={sectionRef}
        aria-labelledby="reviews-title"
        className="relative py-24"
      >
        {/* Frameless Monumental Approval Showcase */}
        <div data-scatter-group="" className="mx-auto w-full max-w-[1180px] px-5 sm:px-7">
          <div data-scatter="up" data-scatter-order="0">
            <SectionLabel id="reviews-title" text={t.reviews.eyebrow} />
          </div>

          <div className="border-y border-[var(--border-subtle)] py-6 sm:py-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              {/* Left: Monumental Percentage & Tabular Breakdown */}
              <div data-scatter="left" data-scatter-order="1">
                <div className="mb-4">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono-code text-[10px] font-semibold tracking-wider text-[var(--accent)]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]"
                    />
                    <span>{t.reviews.liveBadge}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-end gap-6 sm:gap-8">
                  <div>
                    <div className="font-display text-6xl leading-none font-bold tracking-[-0.04em] tabular-nums text-[var(--accent)] sm:text-7xl">
                      {positivePct}%
                    </div>
                    <div className="mt-2 font-mono-code text-[11px] uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                      {t.reviews.approvalLabel}
                    </div>
                  </div>

                  <div
                    className="hidden h-12 w-px bg-[var(--border-subtle)] sm:block"
                    aria-hidden="true"
                  />

                  <div className="flex flex-wrap items-center gap-5 sm:gap-6">
                    <div>
                      <div className="font-display text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                        {stats.good}
                      </div>
                      <div className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                        {t.reviews.goodLabel}
                      </div>
                    </div>

                    <div
                      className="h-8 w-px bg-[var(--border-subtle)]"
                      aria-hidden="true"
                    />

                    <div>
                      <div className="font-display text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                        {stats.ok}
                      </div>
                      <div className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                        {t.reviews.okLabel}
                      </div>
                    </div>

                    <div
                      className="h-8 w-px bg-[var(--border-subtle)]"
                      aria-hidden="true"
                    />

                    <div>
                      <div className="font-display text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                        {stats.bad}
                      </div>
                      <div className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                        {t.reviews.badLabel}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Filter Pills + Greasy Fork CTA */}
              <div
                data-scatter="right"
                data-scatter-order="2"
                className="flex flex-wrap items-center justify-between gap-3 lg:justify-end"
              >
                <div
                  role="group"
                  aria-label={t.ui.reviewsFilter}
                  className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-base)] p-1"
                >
                  {filters.map((item) => {
                    const active = filter === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleFilterClick(item.value)}
                        className={cn(
                          "relative cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                          active
                            ? "text-[var(--accent-fg)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="reviewsFilterTab"
                            transition={{
                              type: "spring",
                              stiffness: 400,
                              damping: 32,
                            }}
                            className="absolute inset-0 rounded-full bg-[var(--accent)]"
                          />
                        )}
                        <span className="relative z-10">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <a
                  href="https://greasyfork.org/ru/users/1473734-diorhc"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
                >
                  <span>{t.reviews.leaveReview}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Proportional Good / OK / Bad breakdown bar */}
            <div data-scatter="up" data-scatter-order="3">
              <div
                aria-hidden="true"
                className="mt-6 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]"
              >
                <div
                  className="h-full bg-[var(--accent)]"
                  style={{ width: `${(stats.good / totalVotes) * 100}%` }}
                />
                <div
                  className="h-full bg-[var(--text-muted)]/55"
                  style={{ width: `${(stats.ok / totalVotes) * 100}%` }}
                />
                <div
                  className="h-full bg-rose-500/75"
                  style={{ width: `${(stats.bad / totalVotes) * 100}%` }}
                />
              </div>

              <p className="mt-3 font-mono-code text-[11px] text-[var(--text-muted)]">
                {t.reviews.statsScope}
              </p>
            </div>
          </div>
        </div>

        {/* Kinetic Dual-Row Opposite-Direction Marquee (All Reviews) OR Filtered Grid */}
        <div data-scatter-group="">
          <div data-scatter="up" data-scatter-order="0">
            {showMarquee ? (
              <div
                key="reviews-marquee"
                className="marquee-edge-mask mt-10 w-full overflow-hidden py-2"
                onPointerEnter={() => {
                  pausedRef.current = true;
                }}
                onPointerLeave={() => {
                  pausedRef.current = false;
                }}
                onFocusCapture={() => {
                  pausedRef.current = true;
                }}
                onBlurCapture={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    pausedRef.current = false;
                  }
                }}
              >
                {/* Row 1: moves left */}
                <div ref={row1Ref} className="flex w-max will-change-transform">
                  {[0, 1].map((copyIdx) => (
                    <div
                      key={copyIdx}
                      aria-hidden={copyIdx === 1 || undefined}
                      className="flex shrink-0 items-stretch gap-4 pr-4 sm:gap-5 sm:pr-5"
                    >
                      {GREASYFORK_REVIEWS.map((review) => (
                        <ReviewCard
                          key={`r1-${copyIdx}-${review.id}`}
                          review={review}
                          lang={lang}
                          verifiedTag={t.reviews.verifiedTag}
                          openOriginal={t.reviews.openOriginal}
                          inertDuplicate={copyIdx === 1}
                          onHoverImpulse={handleCardHoverImpulse}
                          className="w-[290px] shrink-0 sm:w-[370px] lg:w-[410px]"
                        />
                      ))}
                    </div>
                  ))}
                </div>

                {/* Row 2: moves right (offset order) */}
                <div ref={row2Ref} className="mt-5 flex w-max will-change-transform">
                  {[0, 1].map((copyIdx) => (
                    <div
                      key={copyIdx}
                      aria-hidden={copyIdx === 1 || undefined}
                      className="flex shrink-0 items-stretch gap-4 pr-4 sm:gap-5 sm:pr-5"
                    >
                      {row2Reviews.map((review) => (
                        <ReviewCard
                          key={`r2-${copyIdx}-${review.id}`}
                          review={review}
                          lang={lang}
                          verifiedTag={t.reviews.verifiedTag}
                          openOriginal={t.reviews.openOriginal}
                          inertDuplicate={copyIdx === 1}
                          onHoverImpulse={handleCardHoverImpulse}
                          className="w-[290px] shrink-0 sm:w-[370px] lg:w-[410px]"
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div
                key="reviews-filtered"
                className="mx-auto mt-8 w-full max-w-[1180px] px-5 sm:px-7"
              >
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {visibleReviews.map((review) => (
                      <motion.div
                        key={review.id}
                        layout
                        initial={{ opacity: 0, scale: 0.97 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <ReviewCard
                          review={review}
                          lang={lang}
                          verifiedTag={t.reviews.verifiedTag}
                          openOriginal={t.reviews.openOriginal}
                          onHoverImpulse={handleCardHoverImpulse}
                        />
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}
