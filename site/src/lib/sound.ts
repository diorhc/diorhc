import { useEffect, useSyncExternalStore } from "react";

let audioCtx: AudioContext | null = null;
let soundEnabled = false;
let initializedFromStorage = false;
const listeners = new Set<() => void>();

let lastHoverAt = 0;
let lastClickAt = 0;
let lastScrambleAt = 0;

function isReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

function getOrCreateContext(createIfMissing: boolean): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx && createIfMissing) {
    const Ctor =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "sine",
  delaySec = 0
) {
  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(freqEnd, 40),
        now + durationSec
      );
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  } catch {
    /* ignore */
  }
}

function syncFromStorage() {
  if (initializedFromStorage || typeof window === "undefined") return;
  initializedFromStorage = true;
  try {
    if (localStorage.getItem("sfx") === "on") {
      soundEnabled = true;
      listeners.forEach((cb) => cb());
    }
  } catch {
    /* ignore */
  }
}

export function useSoundEnabled(): boolean {
  useEffect(() => {
    syncFromStorage();
  }, []);
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => soundEnabled,
    () => false
  );
}

export function toggleSound(): boolean {
  soundEnabled = !soundEnabled;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem("sfx", soundEnabled ? "on" : "off");
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((cb) => cb());

  if (soundEnabled && !isReducedMotion()) {
    const ctx = getOrCreateContext(true);
    if (ctx) {
      playTone(ctx, 540, 680, 0.045, 0.045, "triangle", 0);
      playTone(ctx, 760, 880, 0.06, 0.042, "sine", 0.045);
    }
  }
  return soundEnabled;
}

export function playHoverTick(): void {
  if (!soundEnabled || isReducedMotion()) return;
  const now = performance.now();
  if (now - lastHoverAt < 55) return;
  lastHoverAt = now;
  const ctx = getOrCreateContext(false);
  if (!ctx || ctx.state !== "running") return;
  playTone(ctx, 2100, 1150, 0.014, 0.025, "triangle");
}

export function playClick(): void {
  if (!soundEnabled || isReducedMotion()) return;
  const now = performance.now();
  if (now - lastClickAt < 40) return;
  lastClickAt = now;
  const ctx = getOrCreateContext(true);
  if (!ctx) return;
  playTone(ctx, 640, 220, 0.032, 0.05, "triangle", 0);
  playTone(ctx, 2400, 1800, 0.01, 0.022, "sine", 0);
}

export function playThemeShift(toDark: boolean): void {
  if (!soundEnabled || isReducedMotion()) return;
  const ctx = getOrCreateContext(true);
  if (!ctx) return;
  if (toDark) {
    playTone(ctx, 540, 420, 0.055, 0.038, "sine", 0);
    playTone(ctx, 420, 340, 0.065, 0.032, "sine", 0.045);
  } else {
    playTone(ctx, 420, 540, 0.055, 0.038, "sine", 0);
    playTone(ctx, 540, 640, 0.065, 0.032, "sine", 0.045);
  }
}

export function playScrambleBlip(): void {
  if (!soundEnabled || isReducedMotion()) return;
  const now = performance.now();
  if (now - lastScrambleAt < 95) return;
  lastScrambleAt = now;
  const ctx = getOrCreateContext(false);
  if (!ctx || ctx.state !== "running") return;
  const jitter = (Math.random() - 0.5) * 300;
  playTone(ctx, 1750 + jitter, 1520 + jitter, 0.009, 0.014, "sine");
}

const INTERACTIVE_SELECTOR = 'a, button, [role="button"], [data-sound]';

export function initSoundDelegation(): () => void {
  if (typeof document === "undefined") return () => {};
  syncFromStorage();

  let lastHoverEl: Element | null = null;

  const unlockIfEnabled = () => {
    if (soundEnabled && !isReducedMotion()) {
      getOrCreateContext(true);
    }
  };

  const onMouseOver = (e: MouseEvent) => {
    const target = (e.target as Element | null)?.closest?.(INTERACTIVE_SELECTOR) ?? null;
    if (!target) {
      lastHoverEl = null;
      return;
    }
    if (target === lastHoverEl) return;
    lastHoverEl = target;
    playHoverTick();
  };

  const onMouseOut = (e: MouseEvent) => {
    if (!lastHoverEl) return;
    const rel = e.relatedTarget as Node | null;
    if (!rel || !lastHoverEl.contains(rel)) {
      lastHoverEl = null;
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    unlockIfEnabled();
    const target = (e.target as Element | null)?.closest?.(INTERACTIVE_SELECTOR);
    if (!target) return;
    if (target.id === "audioToggle" || target.id === "themeToggle") return;
    playClick();
  };

  const onKeyDown = () => unlockIfEnabled();

  document.addEventListener("mouseover", onMouseOver, { passive: true });
  document.addEventListener("mouseout", onMouseOut, { passive: true });
  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("keydown", onKeyDown, { passive: true });

  return () => {
    document.removeEventListener("mouseover", onMouseOver);
    document.removeEventListener("mouseout", onMouseOut);
    document.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("keydown", onKeyDown);
  };
}
