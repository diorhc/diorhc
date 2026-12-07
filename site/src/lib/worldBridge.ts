function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// ---------- World Ready State ----------
let worldReady = false;
const readyListeners = new Set<() => void>();

export function getWorldReady(): boolean {
  return worldReady;
}

export function setWorldReady(next: boolean): void {
  if (next && typeof document !== "undefined") {
    document.documentElement.dataset.worldReady = "true";
  }
  if (worldReady === next) return;
  worldReady = next;
  readyListeners.forEach((cb) => cb());
}

export function subscribeWorldReady(cb: () => void): () => void {
  readyListeners.add(cb);
  return () => readyListeners.delete(cb);
}

// ---------- Deferred Enable Trigger (Save-Data / 2G) ----------
const enableListeners = new Set<() => void>();
let enableRequested = false;

export function getWorldEnableRequested(): boolean {
  return enableRequested;
}

export function requestWorldEnable(): void {
  enableRequested = true;
  enableListeners.forEach((cb) => cb());
}

export function subscribeWorldEnable(cb: () => void): () => void {
  enableListeners.add(cb);
  return () => enableListeners.delete(cb);
}

// ---------- Hero DOM Stage & Slot Anchors ----------
let heroSlotEl: HTMLElement | null = null;
let heroStageEl: HTMLElement | null = null;
const slotListeners = new Set<() => void>();

export function registerHeroSlot(el: HTMLElement | null): void {
  heroSlotEl = el;
  slotListeners.forEach((cb) => cb());
}

export function getHeroSlot(): HTMLElement | null {
  return heroSlotEl;
}

export function registerHeroStage(el: HTMLElement | null): void {
  heroStageEl = el;
  slotListeners.forEach((cb) => cb());
}

export function getHeroStage(): HTMLElement | null {
  return heroStageEl;
}

export function subscribeHeroSlot(cb: () => void): () => void {
  slotListeners.add(cb);
  return () => slotListeners.delete(cb);
}

// ---------- Act 0 Assembly Progress & Fallback ----------
let assemblyPercent = 0;
const assemblyListeners = new Set<() => void>();

export function getAssemblyPercent(): number {
  return assemblyPercent;
}

export function setAssemblyPercent(next: number): void {
  const clamped = Math.round(clamp(next, 0, 100));
  if (assemblyPercent === clamped) return;
  assemblyPercent = clamped;
  assemblyListeners.forEach((cb) => cb());
}

export function subscribeAssemblyPercent(cb: () => void): () => void {
  assemblyListeners.add(cb);
  return () => assemblyListeners.delete(cb);
}

let worldFallback = false;
const fallbackListeners = new Set<() => void>();

export function getWorldFallback(): boolean {
  return worldFallback;
}

export function setWorldFallback(next: boolean): void {
  if (next && typeof document !== "undefined") {
    document.documentElement.dataset.worldReady = "true";
  }
  if (worldFallback === next) return;
  worldFallback = next;
  fallbackListeners.forEach((cb) => cb());
}

export function subscribeWorldFallback(cb: () => void): () => void {
  fallbackListeners.add(cb);
  return () => fallbackListeners.delete(cb);
}

// ---------- 360° Interactive Spin State ----------
export const heroSpinState = {
  dragging: false,
  yaw: 0,
  pitch: 0.04,
  velYaw: 0,
  velPitch: 0,
  lastInteractAt: 0,
};

export function setHeroDragging(active: boolean): void {
  heroSpinState.dragging = active;
  if (active) {
    heroSpinState.velYaw = 0;
    heroSpinState.velPitch = 0;
  }
  heroSpinState.lastInteractAt = performance.now();
}

export function applyHeroDragDelta(dx: number, dy: number): void {
  const dYaw = dx * 0.011;
  const dPitch = dy * 0.008;
  heroSpinState.yaw += dYaw;
  heroSpinState.pitch = clamp(heroSpinState.pitch + dPitch, -0.65, 0.65);
  heroSpinState.velYaw = dYaw;
  heroSpinState.velPitch = dPitch;
  heroSpinState.lastInteractAt = performance.now();
}

export function resetHeroSpin(): void {
  heroSpinState.yaw = 0;
  heroSpinState.pitch = 0.04;
  heroSpinState.velYaw = 0;
  heroSpinState.velPitch = 0;
  heroSpinState.lastInteractAt = 0;
}

// ---------- Boot Preloader Completion State ----------
let bootComplete = false;
const bootListeners = new Set<() => void>();

export function getBootComplete(): boolean {
  return bootComplete;
}

export function setBootComplete(next: boolean): void {
  if (bootComplete === next) return;
  bootComplete = next;
  bootListeners.forEach((cb) => cb());
}

export function subscribeBootComplete(cb: () => void): () => void {
  bootListeners.add(cb);
  return () => bootListeners.delete(cb);
}

// ---------- Stage 3 & TITANIUM ENGINE Live World Reactivity ----------
export const worldTelemetry = {
  /** Accent tint shift: 0 = electric lime, +1 = cool cyan, -1 = warm Rust amber */
  targetAccentShift: 0,
  /** Expanding 3D particle shockwave impulse (0..1), decayed in GlobalWebGLWorld RAF */
  impulse: 0,
  /** Normalized viewport origin (-1..1) of the shockwave */
  impulseX: 0,
  impulseY: 0,
  /** Signed smooth scroll velocity (-1..+1) from SmoothScroll / scroll loop */
  scrollVelocity: 0,
  /** Boosts the #about 3D Orbital Core spin and luminosity on metric hover (0..1) */
  coreBoost: 0,
  /** Normalized progress across the 4 #projects showcase slides (0..3) */
  projectProgress: 0,
};

export function setWorldCoreBoost(v: number): void {
  worldTelemetry.coreBoost = clamp(v, 0, 1);
}

export function setWorldProjectProgress(p: number): void {
  worldTelemetry.projectProgress = clamp(p, 0, 3);
}

export function setWorldAccentShift(shift: number): void {
  worldTelemetry.targetAccentShift = clamp(shift, -1, 1);
}

export function triggerWorldImpulse(
  normX = 0,
  normY = 0,
  strength = 0.85
): void {
  worldTelemetry.impulseX = clamp(normX, -1, 1);
  worldTelemetry.impulseY = clamp(normY, -1, 1);
  worldTelemetry.impulse = Math.max(
    worldTelemetry.impulse,
    clamp(strength, 0, 1)
  );
}
