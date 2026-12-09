import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { onFrame } from "@/lib/frame";

type CursorState = "hidden" | "default" | "interactive" | "drag";

const INTERACTIVE_QUERY = 'a, button, [role="button"], [data-cursor="pointer"]';
const INPUT_QUERY = 'input, textarea, select, [contenteditable="true"]';

/**
 * Desktop fine-pointer precision reticle cursor: hides the native OS pointer
 * cleanly (except inside text inputs) and pairs a 0ms center pinpoint dot
 * with a trailing outer ring.
 */
export function IndustrialCursor() {
  const prefersReducedMotion = useReducedMotion();
  const [enabled, setEnabled] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia?.(
      "(hover: hover) and (pointer: fine) and (min-width: 1024px)"
    );
    const update = () => {
      setEnabled(Boolean(mq?.matches) && !prefersReducedMotion);
    };
    update();
    mq?.addEventListener?.("change", update);
    return () => mq?.removeEventListener?.("change", update);
  }, [prefersReducedMotion]);

  useEffect(() => {
    const el = rootRef.current;
    const dot = dotRef.current;
    if (!enabled || !el || !dot) return;

    document.documentElement.dataset.customCursor = "true";

    let visible = false;
    let state: CursorState = "hidden";
    let pressed = false;
    let targetX = -100;
    let targetY = -100;
    let curX = -100;
    let curY = -100;

    const applyAttrs = () => {
      const nextState = visible ? state : "hidden";
      const pressedAttr = pressed ? "true" : "false";
      el.dataset.state = nextState;
      el.dataset.pressed = pressedAttr;
      dot.dataset.state = nextState;
      dot.dataset.pressed = pressedAttr;
    };

    const resolveState = (target: EventTarget | null): CursorState => {
      const node = target as Element | null;
      if (!node || !node.closest) return "default";
      if (node.closest(INPUT_QUERY)) return "hidden";
      if (node.closest('[data-cursor="360"]')) return "drag";
      if (node.closest(INTERACTIVE_QUERY)) return "interactive";
      return "default";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        visible = false;
        state = "hidden";
        delete document.documentElement.dataset.customCursor;
        applyAttrs();
        return;
      }
      if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") {
        return;
      }
      if (document.documentElement.dataset.customCursor !== "true") {
        document.documentElement.dataset.customCursor = "true";
      }
      targetX = e.clientX;
      targetY = e.clientY;
      dot.style.transform = `translate3d(${targetX.toFixed(1)}px, ${targetY.toFixed(1)}px, 0)`;

      if (!visible) {
        curX = targetX;
        curY = targetY;
        visible = true;
      }
      const nextState = resolveState(e.target);
      if (nextState !== state) {
        state = nextState;
      }
      applyAttrs();
      wake();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") {
        return;
      }
      pressed = true;
      applyAttrs();
    };

    const onPointerUp = () => {
      if (!pressed) return;
      pressed = false;
      applyAttrs();
    };

    const onDocLeave = () => {
      visible = false;
      state = "hidden";
      applyAttrs();
    };

    // Write phase of the shared frame loop; sleeps once the ring caught up.
    const tick = (): boolean => {
      if (!visible || document.hidden) {
        stopTick?.();
        stopTick = null;
        return false;
      }
      curX += (targetX - curX) * 0.24;
      curY += (targetY - curY) * 0.24;
      const settled = Math.abs(targetX - curX) < 0.05 && Math.abs(targetY - curY) < 0.05;
      if (settled) {
        curX = targetX;
        curY = targetY;
      }
      el.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
      if (settled) {
        stopTick?.();
        stopTick = null;
        return false;
      }
      return true;
    };
    let stopTick: (() => void) | null = null;
    const wake = () => {
      if (!stopTick) stopTick = onFrame("write", tick);
    };

    applyAttrs();
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    document.addEventListener("mouseleave", onDocLeave, { passive: true });
    window.addEventListener("blur", onDocLeave);

    return () => {
      delete document.documentElement.dataset.customCursor;
      stopTick?.();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("mouseleave", onDocLeave);
      window.removeEventListener("blur", onDocLeave);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <>
      <div
        id="industrial-cursor"
        ref={rootRef}
        aria-hidden="true"
        data-state="hidden"
        data-pressed="false"
        className="group pointer-events-none fixed left-0 top-0 z-[60] -ml-6 -mt-6 flex h-12 w-12 items-center justify-center opacity-0 transition-opacity duration-150 will-change-transform data-[state=default]:opacity-100 data-[state=interactive]:opacity-100 data-[state=drag]:opacity-100"
      >
        {/* Precision ring + interactive corner reticle */}
        <div className="relative flex h-[22px] w-[22px] items-center justify-center rounded-full border border-[var(--text-primary)]/25 transition-all duration-200 ease-out group-data-[pressed=true]:scale-[0.84] group-data-[state=interactive]:h-[38px] group-data-[state=interactive]:w-[38px] group-data-[state=interactive]:border-[var(--accent)]/85 group-data-[state=interactive]:bg-[var(--accent-soft)]/35 group-data-[state=drag]:h-[26px] group-data-[state=drag]:w-[46px] group-data-[state=drag]:border-[var(--accent-border)] group-data-[state=drag]:bg-[var(--glass-bg)] group-data-[state=drag]:backdrop-blur-md">
          {/* Default '+' hairline ticks */}
          <span className="absolute h-[1px] w-1.5 -left-1 bg-[var(--text-primary)]/35 transition-opacity duration-150 group-data-[state=drag]:opacity-0 group-data-[state=interactive]:bg-[var(--accent)]/80" />
          <span className="absolute h-[1px] w-1.5 -right-1 bg-[var(--text-primary)]/35 transition-opacity duration-150 group-data-[state=drag]:opacity-0 group-data-[state=interactive]:bg-[var(--accent)]/80" />
          <span className="absolute h-1.5 w-[1px] -top-1 bg-[var(--text-primary)]/35 transition-opacity duration-150 group-data-[state=drag]:opacity-0 group-data-[state=interactive]:bg-[var(--accent)]/80" />
          <span className="absolute h-1.5 w-[1px] -bottom-1 bg-[var(--text-primary)]/35 transition-opacity duration-150 group-data-[state=drag]:opacity-0 group-data-[state=interactive]:bg-[var(--accent)]/80" />

          {/* 360° telemetry badge over 3D stages */}
          <span className="hidden font-mono-code text-[10px] font-semibold tracking-widest text-[var(--accent)] group-data-[state=drag]:inline">
            360°
          </span>
        </div>
      </div>

      {/* Zero-lag center pinpoint dot for exact click targeting */}
      <div
        id="industrial-cursor-dot"
        ref={dotRef}
        aria-hidden="true"
        data-state="hidden"
        data-pressed="false"
        className="pointer-events-none fixed left-0 top-0 z-[61] -ml-[2.5px] -mt-[2.5px] h-[5px] w-[5px] rounded-full bg-[var(--accent)] opacity-0 transition-opacity duration-100 will-change-transform data-[state=default]:opacity-100 data-[state=interactive]:opacity-100 data-[state=pressed=true]:scale-75 data-[state=drag]:opacity-0 data-[state=hidden]:opacity-0"
      />
    </>
  );
}
