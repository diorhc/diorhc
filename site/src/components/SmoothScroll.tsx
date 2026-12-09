import { useEffect } from "react";
import { useReducedMotion } from "motion/react";
import { getPageLayoutMetrics } from "@/lib/activeSection";
import {
  type FrameState,
  ensureFrameState,
  onFrame,
  requestFrame,
  setFrameScrollY,
} from "@/lib/frame";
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
  // Wheel events dispatched on window/document have no element to walk up from.
  let el = target instanceof HTMLElement ? target : null;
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

    const fs = ensureFrameState();
    let currentY = fs.scrollY;
    let targetY = fs.scrollY;
    let lastAppliedY = fs.scrollY;
    let stopTick: (() => void) | null = null;

    const getMaxScroll = () => getPageLayoutMetrics().maxScroll;

    const stopLoop = () => {
      if (stopTick) {
        stopTick();
        stopTick = null;
      }
      worldTelemetry.scrollVelocity = 0;
    };

    const syncFromWindow = () => {
      const sy = fs.scrollY;
      currentY = sy;
      targetY = sy;
      lastAppliedY = sy;
      stopLoop();
    };

    const applyScroll = (y: number) => {
      lastAppliedY = y;
      window.scrollTo({ top: y, behavior: "instant" });
      // Everyone else reads this frame's position from the frame state.
      setFrameScrollY(y);
    };

    // Runs in the input phase: before any component reads the scroll position.
    const tick = (st: FrameState): boolean => {
      const dt = st.dt;

      // Abort smoothly if external scroll (anchor jump, scrollbar drag) moved the page
      if (Math.abs(st.scrollY - lastAppliedY) > 4) {
        syncFromWindow();
        return false;
      }

      const maxScroll = getMaxScroll();
      targetY = clamp(targetY, 0, maxScroll);

      const damp = 1 - Math.exp(-8.8 * dt);
      currentY += (targetY - currentY) * damp;
      const diff = targetY - currentY;

      if (Math.abs(diff) < 0.35) {
        currentY = targetY;
        applyScroll(currentY);
        stopLoop();
        return false;
      }

      applyScroll(currentY);
      worldTelemetry.scrollVelocity = clamp(diff / 420, -1, 1);
      return true;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const dy = normalizeDeltaY(e);
      if (Math.abs(dy) < 0.01) return;
      if (hasScrollableAncestor(e.target, dy)) return;

      e.preventDefault();
      if (!stopTick) {
        currentY = fs.scrollY;
        targetY = fs.scrollY;
        lastAppliedY = fs.scrollY;
      }

      const maxScroll = getMaxScroll();
      targetY = clamp(targetY + dy * 1.05, 0, maxScroll);

      if (!stopTick) {
        stopTick = onFrame("input", tick);
      } else {
        requestFrame();
      }
    };

    const onExternalScroll = () => {
      if (!stopTick || Math.abs(fs.scrollY - lastAppliedY) > 4) {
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
        syncFromWindow();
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
