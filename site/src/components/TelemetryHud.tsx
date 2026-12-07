import { useEffect, useRef } from "react";
import { PAGE_SECTIONS, detectActiveSection } from "@/lib/activeSection";

/**
 * Minimal bottom-left desktop telemetry HUD displaying active section index
 * and normalized scroll depth via direct DOM mutation (zero scroll re-renders).
 */
export function TelemetryHud() {
  const innerRef = useRef<HTMLDivElement>(null);
  const secRef = useRef<HTMLSpanElement>(null);
  const depthRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let ticking = false;
    const updateDepth = () => {
      ticking = false;
      const maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1
      );
      const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
      const formatted = `0${ratio.toFixed(2)}`;

      if (secRef.current) {
        const activeIdx = Math.max(0, PAGE_SECTIONS.indexOf(detectActiveSection()));
        secRef.current.textContent = String(activeIdx).padStart(2, "0");
      }
      if (depthRef.current) {
        depthRef.current.textContent = formatted;
      }
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio.toFixed(3)})`;
      }
      if (innerRef.current) {
        const footer = document.querySelector("footer");
        const overlapsFooter = footer
          ? footer.getBoundingClientRect().top < window.innerHeight - 12
          : false;
        innerRef.current.style.opacity = overlapsFooter ? "0" : "1";
        innerRef.current.style.transform = overlapsFooter
          ? "translate3d(0, 8px, 0)"
          : "translate3d(0, 0, 0)";
      }
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateDepth);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    updateDepth();

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div
      id="telemetry-hud"
      aria-hidden="true"
      className="cinema-chrome pointer-events-none fixed bottom-6 left-6 z-30 hidden select-none lg:block"
    >
      <div
        ref={innerRef}
        className="flex items-center gap-2.5 rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-3.5 py-1.5 font-mono-code text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--text-muted)] shadow-[var(--shadow-sm)] backdrop-blur-xl tabular-nums transition-[opacity,transform] duration-300"
      >
        <span className="h-1.5 w-1.5 animate-pulse bg-[var(--accent)]" />
        <span>
          SEC{" "}
          <span ref={secRef} className="text-[var(--text-primary)]">
            00
          </span>
        </span>
        <span className="h-3 w-px bg-[var(--border-strong)]" />
        <span>
          DEPTH{" "}
          <span ref={depthRef} className="text-[var(--accent)]">
            00.00
          </span>
        </span>
        <span className="h-[3px] w-7 overflow-hidden rounded-full bg-[var(--border-subtle)]">
          <span
            ref={barRef}
            className="block h-full w-full origin-left bg-[var(--accent)]"
            style={{ transform: "scaleX(0)" }}
          />
        </span>
      </div>
    </div>
  );
}
