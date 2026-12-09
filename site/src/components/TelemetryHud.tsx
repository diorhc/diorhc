import { useEffect, useRef } from "react";
import {
  PAGE_SECTIONS,
  detectActiveSection,
  getPageLayoutMetrics,
} from "@/lib/activeSection";
import { type FrameState, onScrollFrame } from "@/lib/frame";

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
    let lastSec = "";
    let lastFormatted = "";
    let lastBar = -1;
    let lastOverlaps: boolean | null = null;

    const updateDepth = (s: FrameState) => {
      const { maxScroll, vh, footerTop } = getPageLayoutMetrics();
      const sy = s.scrollY;
      const ratio = Math.max(0, Math.min(1, sy / Math.max(maxScroll, 1)));
      const formatted = `0${ratio.toFixed(2)}`;
      const secText = String(
        Math.max(0, PAGE_SECTIONS.indexOf(detectActiveSection()))
      ).padStart(2, "0");
      const overlapsFooter = footerTop - sy < vh - 12;

      if (secRef.current && secText !== lastSec) {
        lastSec = secText;
        secRef.current.textContent = secText;
      }
      if (depthRef.current && formatted !== lastFormatted) {
        lastFormatted = formatted;
        depthRef.current.textContent = formatted;
      }
      const bar = Math.round(ratio * 1000);
      if (barRef.current && bar !== lastBar) {
        lastBar = bar;
        barRef.current.style.transform = `scaleX(${bar / 1000})`;
      }
      if (innerRef.current && overlapsFooter !== lastOverlaps) {
        lastOverlaps = overlapsFooter;
        innerRef.current.style.opacity = overlapsFooter ? "0" : "1";
        innerRef.current.style.transform = overlapsFooter
          ? "translate3d(0, 8px, 0)"
          : "translate3d(0, 0, 0)";
      }
    };

    return onScrollFrame("write", updateDepth).stop;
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
