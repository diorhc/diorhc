import { useEffect, useRef, useState } from "react";
import { MotionConfig, motion } from "motion/react";
import {
  PAGE_SECTIONS as SECTIONS,
  type PageSectionId as SectionId,
  detectActiveSection,
  getPageLayoutMetrics,
} from "@/lib/activeSection";
import { type FrameState, onScrollFrame } from "@/lib/frame";
import { playSectionWhoosh } from "@/lib/sound";
import { useT } from "@/lib/store";
import { cn } from "@/lib/utils";

export function SideNav() {
  const t = useT();
  const [active, setActive] = useState<SectionId>("home");
  const fillRefs = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    let lastActive: SectionId | null = null;
    const lastPct: number[] = [];
    const computeProgress = (s: FrameState) => {
      const { vh, sectionTops } = getPageLayoutMetrics();
      const nextActive = detectActiveSection();
      if (nextActive !== lastActive) {
        if (lastActive !== null) {
          playSectionWhoosh();
        }
        lastActive = nextActive;
        setActive(nextActive);
      }

      const anchorY = s.scrollY + vh * 0.36;
      for (let i = 0; i < SECTIONS.length - 1; i++) {
        const barEl = fillRefs.current[i];
        if (!barEl) continue;
        let pct: number;
        if (nextActive === "contact" && i === SECTIONS.length - 2) {
          pct = 1;
        } else {
          const start = sectionTops[SECTIONS[i]];
          const end = sectionTops[SECTIONS[i + 1]] ?? start + vh;
          pct = Math.max(0, Math.min(1, (anchorY - start) / Math.max(1, end - start)));
        }
        const q = Math.round(pct * 1000);
        if (q === lastPct[i]) continue;
        lastPct[i] = q;
        barEl.style.transform = `scaleY(${q / 1000})`;
      }
    };

    return onScrollFrame("write", computeProgress).stop;
  }, []);

  const scrollTo = (id: SectionId) => {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <MotionConfig reducedMotion="user">
      <aside
        className="cinema-chrome fixed left-6 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-4 lg:flex"
        aria-label={t.ui.sectionNav}
      >
        <span
          aria-hidden="true"
          className="font-mono-code text-[11px] font-semibold tracking-[0.35em] text-[var(--text-muted)] [writing-mode:vertical-rl] rotate-180 select-none"
        >
          DIORHC
        </span>
        <div className="flex flex-col items-center rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-3 py-4 shadow-[var(--shadow-sm)] backdrop-blur-xl">
          {SECTIONS.map((id, idx) => {
            const label = t.nav[id];
            const isActive = id === active;
            return (
              <div key={id} className="flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => scrollTo(id)}
                  aria-label={label}
                  aria-current={isActive ? "location" : undefined}
                  title={label}
                  className={cn(
                    "group relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-transparent transition-colors cursor-pointer",
                    !isActive && "hover:border-[var(--border-strong)]"
                  )}
                >
                  {/* The ring travels along the rail to the active section */}
                  {isActive && (
                    <motion.span
                      layoutId="sidenav-ring"
                      transition={{ type: "spring", stiffness: 420, damping: 36 }}
                      className="absolute -inset-0.5 rounded-full border-2 border-[var(--accent)] bg-[var(--accent-soft)]"
                    />
                  )}
                  <span
                    className={cn(
                      "relative h-1.5 w-1.5 rounded-full transition-transform",
                      isActive ? "scale-125 bg-[var(--accent)]" : "bg-[var(--text-muted)]"
                    )}
                  />
                  <span className="pointer-events-none absolute left-full ml-3.5 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono-code text-[11px] uppercase tracking-wider text-[var(--text-primary)] opacity-0 shadow-[var(--shadow-sm)] transition-all duration-150 -translate-x-1 group-hover:translate-x-0 group-hover:opacity-100">
                    {label}
                  </span>
                </button>
                {idx < SECTIONS.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="relative my-1.5 h-10 w-0.5 overflow-hidden rounded-full bg-[var(--border-subtle)]"
                  >
                    <span
                      ref={(el) => {
                        fillRefs.current[idx] = el;
                      }}
                      className="absolute inset-0 origin-top rounded-full bg-[var(--accent)]"
                      style={{ transform: "scaleY(0)" }}
                    />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    </MotionConfig>
  );
}
