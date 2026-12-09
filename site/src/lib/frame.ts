/**
 * One requestAnimationFrame loop for the whole page, split into phases:
 *
 *   input  → may change the scroll position (inertial wheel scroll)
 *   read   → DOM measurements only (getBoundingClientRect, offset*)
 *   update → pure math, no DOM
 *   write  → style / text mutations only
 *   render → WebGL draw calls
 *
 * Every read of a frame happens before every write of that frame, so the
 * browser computes layout at most once per frame instead of once per
 * component. `scrollY` and the viewport size are cached from the scroll and
 * resize events (which the browser fires before animation frame callbacks),
 * so nobody has to read `window.scrollY` inside a frame.
 *
 * The loop only runs while something asks for it: scroll, resize, layout
 * changes, or a callback returning `true` ("I still have work next frame").
 */

export type FramePhase = "input" | "read" | "update" | "write" | "render";

export interface FrameState {
  /** rAF timestamp of the current frame, ms. */
  now: number;
  /** Seconds since the previous frame, clamped to [0.001, 0.05]. */
  dt: number;
  /** Frame counter. */
  frame: number;
  /** Document scroll position, cached from scroll events. */
  scrollY: number;
  /** scrollY differs from the previous frame (computed after the input phase). */
  scrollChanged: boolean;
  /** Viewport size, cached from resize events. */
  vw: number;
  vh: number;
  /** Bumped on resize, body size change, load and font load. */
  layoutVersion: number;
  /** layoutVersion differs from the previous frame. */
  layoutChanged: boolean;
}

export type FrameCallback = (state: FrameState) => boolean | void;

const PHASES: readonly FramePhase[] = ["input", "read", "update", "write", "render"];

export const frameState: FrameState = {
  now: 0,
  dt: 1 / 60,
  frame: 0,
  scrollY: 0,
  scrollChanged: true,
  vw: 1024,
  vh: 768,
  layoutVersion: 0,
  layoutChanged: true,
};

const subscribers: Record<FramePhase, Set<FrameCallback>> = {
  input: new Set(),
  read: new Set(),
  update: new Set(),
  write: new Set(),
  render: new Set(),
};

let installed = false;
let rafId = 0;
let lastScrollY = Number.NaN;
let lastLayoutVersion = -1;

function readViewport(): void {
  frameState.vw = Math.max(window.innerWidth, 1);
  frameState.vh = Math.max(window.innerHeight, 1);
}

function install(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  frameState.scrollY = window.scrollY;
  readViewport();

  // Scroll events run in the "scroll steps" of a frame, before animation frame
  // callbacks, while layout is still clean: reading scrollY here is free.
  window.addEventListener(
    "scroll",
    () => {
      frameState.scrollY = window.scrollY;
      requestFrame();
    },
    { passive: true }
  );
  window.addEventListener(
    "resize",
    () => {
      readViewport();
      frameState.scrollY = window.scrollY;
      invalidateLayout();
    },
    { passive: true }
  );
  window.addEventListener("load", invalidateLayout, { passive: true });

  if (typeof ResizeObserver !== "undefined" && document.body) {
    new ResizeObserver(invalidateLayout).observe(document.body);
  }
  document.fonts?.ready.then(invalidateLayout).catch(() => {});
}

function tick(now: number): void {
  rafId = 0;
  const s = frameState;

  const gap = s.now > 0 ? now - s.now : 1000 / 60;
  // After the loop slept, pretend one regular frame passed instead of a huge step.
  s.dt = gap > 100 ? 1 / 60 : Math.min(Math.max(gap / 1000, 0.001), 0.05);
  s.now = now;
  s.frame++;
  s.layoutChanged = s.layoutVersion !== lastLayoutVersion;
  lastLayoutVersion = s.layoutVersion;

  let again = false;
  for (const phase of PHASES) {
    if (phase === "read") {
      // The input phase may have moved the page; compare after it ran.
      s.scrollChanged = s.scrollY !== lastScrollY;
      lastScrollY = s.scrollY;
    }
    for (const cb of subscribers[phase]) {
      try {
        if (cb(s) === true) again = true;
      } catch (err) {
        console.error(err);
      }
    }
  }

  if (again) requestFrame();
}

/** Schedules one frame (no-op if one is already scheduled). */
export function requestFrame(): void {
  install();
  if (!rafId && typeof requestAnimationFrame !== "undefined") {
    rafId = requestAnimationFrame(tick);
  }
}

/** Marks cached layout measurements stale and schedules a frame. */
export function invalidateLayout(): void {
  frameState.layoutVersion++;
  requestFrame();
}

/** For code that scrolled the page itself (scrollTo) and knows the new position. */
export function setFrameScrollY(y: number): void {
  frameState.scrollY = y;
}

/** Ensures the cached scroll and viewport values are live. */
export function ensureFrameState(): FrameState {
  install();
  return frameState;
}

/**
 * Runs `cb` in `phase` on every frame the loop runs. Return `true` from it to
 * keep the loop running next frame. Returns an unsubscribe function.
 */
export function onFrame(phase: FramePhase, cb: FrameCallback): () => void {
  install();
  subscribers[phase].add(cb);
  requestFrame();
  return () => {
    subscribers[phase].delete(cb);
  };
}

export interface ScrollFrameHandle {
  stop: () => void;
  /** Forces one more run even if scroll and layout did not change. */
  invalidate: () => void;
}

/**
 * Like onFrame, but `cb` only runs when the scroll position or layout changed
 * since its last run (or after invalidate()). The first frame always runs.
 */
export function onScrollFrame(phase: FramePhase, cb: FrameCallback): ScrollFrameHandle {
  let dirty = true;
  const wrapped: FrameCallback = (s) => {
    if (!dirty && !s.scrollChanged && !s.layoutChanged) return;
    dirty = false;
    const more = cb(s) === true;
    if (more) dirty = true;
    return more;
  };
  const stop = onFrame(phase, wrapped);
  return {
    stop,
    invalidate: () => {
      dirty = true;
      requestFrame();
    },
  };
}
