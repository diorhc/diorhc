import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { MotionConfig, motion, useScroll, useSpring } from "motion/react";
import { useT } from "@/lib/store";
import { cn } from "@/lib/utils";

export function ScrollChrome() {
  const t = useT();
  const [showTop, setShowTop] = useState(false);
  const [overlapsFooter, setOverlapsFooter] = useState(false);
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 280,
    damping: 32,
    restDelta: 0.001,
  });

  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      setShowTop(window.scrollY > 340);
      const footer = document.querySelector("footer");
      setOverlapsFooter(
        footer ? footer.getBoundingClientRect().top < window.innerHeight - 12 : false
      );
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-[var(--accent)]"
        style={{ scaleX }}
      />
      <button
        type="button"
        aria-label={t.ui.scrollTop}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className={cn(
          "fixed bottom-24 right-3.5 z-40 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--glass-bg)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] backdrop-blur-xl transition-all duration-200 hover:text-[var(--accent)] active:scale-95 cursor-pointer lg:bottom-6 lg:right-6 lg:h-11 lg:w-11",
          showTop
            ? overlapsFooter
              ? "pointer-events-auto translate-y-0 opacity-100 lg:-translate-y-14 lg:hover:-translate-y-[58px]"
              : "pointer-events-auto translate-y-0 opacity-100 hover:-translate-y-0.5"
            : "pointer-events-none translate-y-3 opacity-0"
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 40 40"
          className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
        >
          <circle
            cx="20"
            cy="20"
            r="18"
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="2"
          />
          <motion.circle
            cx="20"
            cy="20"
            r="18"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
            style={{ pathLength: scaleX }}
          />
        </svg>
        <ArrowUp className="relative h-4 w-4" />
      </button>
    </MotionConfig>
  );
}
