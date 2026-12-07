import { useEffect } from "react";
import { useReducedMotion } from "motion/react";
import { worldTelemetry } from "@/lib/worldBridge";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeDeltaY(e: WheelEvent): number {
  if (e.deltaMode === 1) return e.deltaY * 28;
  if (e.deltaMode === 2) return e.deltaY * window.innerHeight * 0.85;
  return e.deltaY;
}

function hasScrollableAncestor(target: EventTarget | null, deltaY: number): boolean {
  let el = target as HTMLElement | null;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const oy = style.overflowY;
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 2) {
      if (deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) {
        return true;
      }
      if (deltaY < 0 && el.scrollTop > 1) {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Desktop fine-pointer Lenis-grade inertial wheel scroll.
 * Preserves native scrollbars, keyboard navigation, anchor jumps, and touch scrolling.
 */
export function SmoothScroll() {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (prefersReducedMotion) return;
    const fine =
      window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
    if (!fine) return;

    let currentY = window.scrollY;
    let targetY = window.scrollY;
    let lastAppliedY = window.scrollY;
    let rafId = 0;
    let lastNow = 0;

    const getMaxScroll = () =>
      Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        0
      );

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      worldTelemetry.scrollVelocity = 0;
    };

    const syncFromWindow = () => {
      const sy = window.scrollY;
      currentY = sy;
      targetY = sy;
      lastAppliedY = sy;
      stopLoop();
    };

    const tick = (now: number) => {
      const dt = Math.min(Math.max((now - lastNow) / 1000, 0.001), 0.05);
      lastNow = now;

      // Abort smoothly if external scroll (anchor jump, scrollbar drag) moved window.scrollY
      if (Math.abs(window.scrollY - lastAppliedY) > 4) {
        syncFromWindow();
        return;
      }

      const maxScroll = getMaxScroll();
      targetY = clamp(targetY, 0, maxScroll);

      const damp = 1 - Math.exp(-8.8 * dt);
      currentY += (targetY - currentY) * damp;
      const diff = targetY - currentY;

      if (Math.abs(diff) < 0.35) {
        currentY = targetY;
        lastAppliedY = currentY;
        window.scrollTo({ top: currentY, behavior: "instant" });
        stopLoop();
        return;
      }

      lastAppliedY = currentY;
      window.scrollTo({ top: currentY, behavior: "instant" });
      worldTelemetry.scrollVelocity = clamp(diff / 420, -1, 1);
      rafId = requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const dy = normalizeDeltaY(e);
      if (Math.abs(dy) < 0.01) return;
      if (hasScrollableAncestor(e.target, dy)) return;

      e.preventDefault();
      if (!rafId) {
        currentY = window.scrollY;
        targetY = window.scrollY;
        lastAppliedY = window.scrollY;
      }

      const maxScroll = getMaxScroll();
      targetY = clamp(targetY + dy * 1.05, 0, maxScroll);

      if (!rafId) {
        lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const onExternalScroll = () => {
      if (!rafId || Math.abs(window.scrollY - lastAppliedY) > 4) {
        syncFromWindow();
      }
    };

    const NAV_KEYS = new Set([
      "PageUp",
      "PageDown",
      "Home",
      "End",
      "ArrowUp",
      "ArrowDown",
      " ",
    ]);

    const onKeyDown = (e: KeyboardEvent) => {
      if (NAV_KEYS.has(e.key)) {
        stopLoop();
        currentY = window.scrollY;
        targetY = window.scrollY;
        lastAppliedY = window.scrollY;
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onExternalScroll, { passive: true });
    window.addEventListener("pointerdown", syncFromWindow, { passive: true });
    window.addEventListener("keydown", onKeyDown, { passive: true });

    return () => {
      stopLoop();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onExternalScroll);
      window.removeEventListener("pointerdown", syncFromWindow);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [prefersReducedMotion]);

  return null;
}
