import { useEffect, useSyncExternalStore } from "react";

let audioCtx: AudioContext | null = null;
let masterBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let soundEnabled = false;
let initializedFromStorage = false;
const listeners = new Set<() => void>();

let lastHoverAt = 0;
let lastClickAt = 0;
let lastScrambleAt = 0;
let lastNoteAt = 0;
let lastSectionAt = 0;
let unlockedOnce = false;

/** Set by our own gesture listeners; fallback where userActivation is missing. */
let gestured = false;

/**
 * True once the visitor has interacted with the page. Before that, creating
 * or resuming an AudioContext only makes the browser log an autoplay
 * warning, so every path below checks this first.
 */
function hasActivation(): boolean {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
    .userActivation;
  return ua ? ua.hasBeenActive : gestured;
}

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66] as const;

function ensureContextAndBus(allowCreate: boolean): boolean {
  if (typeof window === "undefined") return false;
  if (!audioCtx) {
    if (!allowCreate || !hasActivation()) return false;
    const Ctor =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return false;
    try {
      audioCtx = new Ctor({ latencyHint: "interactive" });
      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-14, audioCtx.currentTime);
      comp.knee.setValueAtTime(12, audioCtx.currentTime);
      comp.ratio.setValueAtTime(4, audioCtx.currentTime);
      comp.attack.setValueAtTime(0.003, audioCtx.currentTime);
      comp.release.setValueAtTime(0.12, audioCtx.currentTime);
      comp.connect(audioCtx.destination);

      masterBus = audioCtx.createGain();
      masterBus.gain.setValueAtTime(0.85, audioCtx.currentTime);
      masterBus.connect(comp);

      // Cached 0.16s white noise buffer for tactile mechanical transients
      const sr = audioCtx.sampleRate || 44100;
      const len = Math.floor(sr * 0.16);
      noiseBuf = audioCtx.createBuffer(1, len, sr);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = Math.random() * 2 - 1;
      }
    } catch {
      return false;
    }
  }
  return Boolean(audioCtx && masterBus);
}

function primeSilentPulse(ctx: AudioContext, bus: AudioNode): void {
  if (unlockedOnce) return;
  unlockedOnce = true;
  try {
    const empty = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
    const src = ctx.createBufferSource();
    src.buffer = empty;
    src.connect(bus);
    src.start(0);
  } catch {
    /* ignore */
  }
}

type CtxState = AudioContextState | "interrupted";

function isLive(ctx: AudioContext): boolean {
  return ctx.state === "running";
}

/**
 * Runs `fn` against the shared audio graph.
 *
 * - Context running: plays immediately.
 * - Context suspended/interrupted and `queue` is true (gesture-driven sounds
 *   such as clicks): resumes, then plays. Inside a user gesture the resume
 *   resolves within a frame, so the note still lands on the click.
 * - `queue` false (hover, scramble): the sound is dropped instead. Outside a
 *   gesture the browser keeps resume() pending until the next click, and a
 *   queued hover tick would then fire late, out of sync with the pointer.
 */
function runWithAudio(
  fn: (ctx: AudioContext, bus: AudioNode) => void,
  allowCreate = true,
  queue = true
): void {
  if (!ensureContextAndBus(allowCreate) || !audioCtx || !masterBus) return;
  const ctx = audioCtx;
  const bus = masterBus;
  if (isLive(ctx)) {
    primeSilentPulse(ctx, bus);
    fn(ctx, bus);
    return;
  }
  if ((ctx.state as CtxState) === "closed" || !hasActivation()) return;
  const pending = ctx.resume().catch(() => {});
  if (!queue) return;
  pending.then(() => {
    if (isLive(ctx)) {
      primeSilentPulse(ctx, bus);
      fn(ctx, bus);
    }
  });
}

/** Creates and resumes the context ahead of the first sound. */
function warmUp(): void {
  if (!soundEnabled || !hasActivation()) return;
  if (!ensureContextAndBus(true) || !audioCtx || !masterBus) return;
  if (isLive(audioCtx)) {
    primeSilentPulse(audioCtx, masterBus);
    return;
  }
  const ctx = audioCtx;
  const bus = masterBus;
  ctx
    .resume()
    .then(() => {
      if (isLive(ctx)) primeSilentPulse(ctx, bus);
    })
    .catch(() => {});
}

function tone(
  ctx: AudioContext,
  bus: AudioNode,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "sine",
  delaySec = 0
): void {
  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(freqEnd, 36),
        now + durationSec
      );
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  } catch {
    /* ignore */
  }
}

function noiseBurst(
  ctx: AudioContext,
  bus: AudioNode,
  filterType: BiquadFilterType,
  freqStart: number,
  freqEnd: number,
  q: number,
  durationSec: number,
  gainPeak: number,
  delaySec = 0
): void {
  if (!noiseBuf) return;
  try {
    const now = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(freqEnd, 60),
        now + durationSec
      );
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(now);
    src.stop(now + durationSec + 0.01);
  } catch {
    /* ignore */
  }
}

function syncFromStorage(): void {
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
  const next = !soundEnabled;
  if (!next) {
    // Soft descending power-down tick before muting
    runWithAudio((ctx, bus) => {
      tone(ctx, bus, 620, 320, 0.065, 0.075, "sine", 0);
      tone(ctx, bus, 410, 210, 0.075, 0.06, "triangle", 0.035);
    }, true);
  }

  soundEnabled = next;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem("sfx", soundEnabled ? "on" : "off");
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((cb) => cb());

  if (soundEnabled) {
    // Crisp ascending titanium activation chime (awaits resume if needed!)
    runWithAudio((ctx, bus) => {
      noiseBurst(ctx, bus, "bandpass", 3400, 4800, 2.2, 0.016, 0.06, 0);
      tone(ctx, bus, 523.25, 659.25, 0.06, 0.095, "triangle", 0);
      tone(ctx, bus, 783.99, 1046.5, 0.09, 0.085, "sine", 0.048);
    }, true);
  }
  return soundEnabled;
}

let hoverPitchStep = 0;

export function playHoverTick(): void {
  if (!soundEnabled) return;
  const now = performance.now();
  if (now - lastHoverAt < 40) return;
  lastHoverAt = now;
  // Tiny alternating pitch offset so a fast sweep across a list reads as a
  // ripple instead of one identical machine-gun tick.
  hoverPitchStep = (hoverPitchStep + 1) % 3;
  const detune = 1 + (hoverPitchStep - 1) * 0.045;
  runWithAudio(
    (ctx, bus) => {
      noiseBurst(ctx, bus, "bandpass", 3800 * detune, 2600 * detune, 3.0, 0.011, 0.04, 0);
      tone(ctx, bus, 1680 * detune, 1280 * detune, 0.018, 0.046, "triangle", 0);
    },
    true,
    false
  );
}

export function playClick(): void {
  if (!soundEnabled) return;
  const now = performance.now();
  if (now - lastClickAt < 38) return;
  lastClickAt = now;
  runWithAudio((ctx, bus) => {
    // Machined titanium switch: body thump + transient crisp snap
    tone(ctx, bus, 195, 72, 0.045, 0.13, "triangle", 0);
    tone(ctx, bus, 1380, 960, 0.022, 0.065, "sine", 0);
    noiseBurst(ctx, bus, "bandpass", 2900, 1900, 1.8, 0.014, 0.075, 0);
  }, true);
}

export function playThemeShift(toDark: boolean): void {
  if (!soundEnabled) return;
  runWithAudio((ctx, bus) => {
    if (toDark) {
      noiseBurst(ctx, bus, "lowpass", 1800, 320, 1.0, 0.08, 0.055, 0);
      tone(ctx, bus, 660, 330, 0.095, 0.085, "sine", 0);
      tone(ctx, bus, 440, 240, 0.11, 0.065, "triangle", 0.03);
    } else {
      noiseBurst(ctx, bus, "bandpass", 500, 3400, 1.2, 0.08, 0.055, 0);
      tone(ctx, bus, 360, 720, 0.095, 0.085, "sine", 0);
      tone(ctx, bus, 540, 880, 0.11, 0.065, "triangle", 0.03);
    }
  }, true);
}

export function playScrambleBlip(): void {
  if (!soundEnabled) return;
  const now = performance.now();
  if (now - lastScrambleAt < 65) return;
  lastScrambleAt = now;
  runWithAudio(
    (ctx, bus) => {
      const jitter = (Math.random() - 0.5) * 320;
      tone(ctx, bus, 1880 + jitter, 1480 + jitter, 0.014, 0.042, "sine", 0);
    },
    false,
    false
  );
}

export function playSlideStep(index: number): void {
  if (!soundEnabled) return;
  runWithAudio((ctx, bus) => {
    const f = 410 + (Math.max(0, index) % 6) * 65;
    tone(ctx, bus, f, f * 1.18, 0.055, 0.085, "triangle", 0);
    noiseBurst(ctx, bus, "bandpass", 2400, 3200, 2.6, 0.015, 0.05, 0);
  }, true);
}

export function playConstellationNote(index: number): void {
  if (!soundEnabled) return;
  const now = performance.now();
  if (now - lastNoteAt < 50) return;
  lastNoteAt = now;
  runWithAudio(
    (ctx, bus) => {
      const hz = PENTATONIC_HZ[Math.abs(index) % PENTATONIC_HZ.length];
      tone(ctx, bus, hz, hz * 1.004, 0.14, 0.072, "sine", 0);
      tone(ctx, bus, hz * 2, hz * 2, 0.075, 0.022, "triangle", 0);
    },
    true,
    false
  );
}

export function playConfirmChime(): void {
  if (!soundEnabled) return;
  runWithAudio((ctx, bus) => {
    tone(ctx, bus, 587.33, 587.33, 0.07, 0.085, "triangle", 0);
    tone(ctx, bus, 880, 1174.66, 0.12, 0.09, "sine", 0.055);
  }, true);
}

export function playSectionWhoosh(): void {
  if (!soundEnabled) return;
  const now = performance.now();
  if (now - lastSectionAt < 320) return;
  lastSectionAt = now;
  runWithAudio(
    (ctx, bus) => {
      noiseBurst(ctx, bus, "bandpass", 240, 720, 1.1, 0.095, 0.045, 0);
      tone(ctx, bus, 130, 195, 0.08, 0.048, "sine", 0);
    },
    true,
    false
  );
}

export function playDragReset(): void {
  if (!soundEnabled) return;
  runWithAudio((ctx, bus) => {
    tone(ctx, bus, 380, 760, 0.075, 0.08, "triangle", 0);
    tone(ctx, bus, 760, 1140, 0.06, 0.05, "sine", 0.035);
  }, true);
}

const INTERACTIVE_SELECTOR = 'a, button, [role="button"], [data-sound]';
/**
 * A container whose whole surface lights up on hover (a contact row, say)
 * gets one tick when the pointer enters it anywhere, not one per child link.
 */
const GROUP_SELECTOR = "[data-sound-group]";

function hoverTargetOf(node: EventTarget | null): Element | null {
  const el = node as Element | null;
  if (!el?.closest) return null;
  return el.closest(GROUP_SELECTOR) ?? el.closest(INTERACTIVE_SELECTOR);
}

/** Hovers this soon after a scroll, with the pointer at rest, are ignored. */
const SCROLL_QUIET_MS = 180;

export function initSoundDelegation(): () => void {
  if (typeof document === "undefined") return () => {};
  syncFromStorage();

  let lastHoverEl: Element | null = null;
  let lastRealMoveAt = 0;
  let lastScrollAt = -Infinity;

  // If the browser already allows audio (autoplay permitted, or the visitor
  // interacted before hydration), the context is live before the first hover.
  warmUp();

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    // Synthetic moves the browser fires during scroll carry no movement.
    if (e.movementX !== 0 || e.movementY !== 0) {
      lastRealMoveAt = performance.now();
    }
  };

  const onPointerOver = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const target = hoverTargetOf(e.target);
    if (target === lastHoverEl) return;
    lastHoverEl = target;
    if (!target) return;
    // Elements gliding under a resting cursor during (smooth) scroll are not
    // a hover the visitor made: stay quiet unless the pointer moved since.
    const now = performance.now();
    const scrolling = now - lastScrollAt < SCROLL_QUIET_MS;
    if (scrolling && lastRealMoveAt < lastScrollAt) return;
    playHoverTick();
  };

  const onPointerOut = (e: PointerEvent) => {
    if (!lastHoverEl) return;
    const rel = e.relatedTarget as Node | null;
    if (!rel || !lastHoverEl.contains(rel)) {
      lastHoverEl = null;
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    gestured = true;
    warmUp();
    const target = (e.target as Element | null)?.closest?.(INTERACTIVE_SELECTOR);
    if (!target) return;
    if (target.id === "audioToggle" || target.id === "themeToggle") return;
    playClick();
  };

  // Every event that grants user activation unlocks the context, so the
  // first hover after any interaction is already audible.
  const onGesture = () => {
    gestured = true;
    warmUp();
  };
  const onScroll = () => {
    lastScrollAt = performance.now();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") warmUp();
  };

  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerover", onPointerOver, { passive: true });
  document.addEventListener("pointerout", onPointerOut, { passive: true });
  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("pointerup", onGesture, { passive: true });
  document.addEventListener("touchend", onGesture, { passive: true });
  document.addEventListener("keydown", onGesture, { passive: true });
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("scroll", onScroll, { passive: true, capture: true });

  return () => {
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerover", onPointerOver);
    document.removeEventListener("pointerout", onPointerOut);
    document.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointerup", onGesture);
    document.removeEventListener("touchend", onGesture);
    document.removeEventListener("keydown", onGesture);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("scroll", onScroll, { capture: true });
  };
}
