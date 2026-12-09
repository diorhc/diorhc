export interface ResolutionGovernor {
  /** Re-applies the current level (call after a resize). */
  apply: () => void;
  /** Feeds one frame's timestamp; `renderedEveryFrame` is false while idling. */
  frame: (now: number, renderedEveryFrame: boolean) => void;
}

/**
 * Adaptive resolution: render scale steps applied to the device pixel ratio
 * when frames keep missing the display's refresh, raised again once frames
 * are comfortably fast. `onApply` receives the new pixel ratio.
 */
export function createResolutionGovernor({
  viewportWidth,
  onApply,
}: {
  viewportWidth: () => number;
  onApply: (dpr: number) => void;
}): ResolutionGovernor {
  // Point sprites are sized by the same ratio, so they keep their
  // on-screen size at any scale.
  const QUALITY_STEPS = [1, 0.85, 0.72, 0.6];
  let qualityLevel = 0;

  const dprFor = (level: number) => {
    const base = Math.min(
      window.devicePixelRatio || 1,
      viewportWidth() < 768 ? 1.5 : 1.75
    );
    return Math.max(0.75, base * QUALITY_STEPS[level]);
  };
  // Lowest level that still lowers the ratio (steps under the 0.75 floor are no-ops).
  const maxUsefulLevel = () => {
    let lvl = 0;
    for (let i = 1; i < QUALITY_STEPS.length; i++) {
      if (dprFor(i) < dprFor(lvl) - 0.01) lvl = i;
    }
    return lvl;
  };

  const applyResolution = () => {
    qualityLevel = Math.min(qualityLevel, maxUsefulLevel());
    onApply(dprFor(qualityLevel));
  };

  // Frame pacing, measured only while rendering every frame.
  const governorStartAt = performance.now();
  let lastRawNow = 0;
  let vsyncMs = 1000 / 60; // shortest recent frame gap ≈ refresh interval
  let gapEma = vsyncMs;
  let slowSince = 0;
  let fastSince = 0;
  let lastQualityChangeAt = 0;
  let lastUpscaleAt = -Infinity;
  let upscaleLocked = false;

  const governFrame = (now: number, renderedEveryFrame: boolean) => {
    const gap = lastRawNow > 0 ? now - lastRawNow : 0;
    lastRawNow = now;
    if (!renderedEveryFrame || gap <= 0 || gap > 100) {
      slowSince = 0;
      fastSince = 0;
      return;
    }
    // Track the refresh interval: snap down to the shortest gap, drift up slowly.
    vsyncMs = Math.min(gap, vsyncMs + 0.002);
    gapEma += (gap - gapEma) * 0.08;

    // Ignore start-up (hydration, decoding, shader warm-up spikes).
    if (now - governorStartAt < 4000 || now - lastQualityChangeAt < 2000) return;

    // Steady 60 fps is fine even on a 120/144 Hz screen: never trade
    // sharpness to chase refresh rates above 60.
    const budget = Math.max(vsyncMs, 1000 / 60);
    if (gapEma > budget * 1.4 && qualityLevel < maxUsefulLevel()) {
      fastSince = 0;
      if (!slowSince) slowSince = now;
      if (now - slowSince > 1500) {
        // Lowering right after raising: that level is too heavy, stay here.
        if (now - lastUpscaleAt < 6000) upscaleLocked = true;
        qualityLevel++;
        applyResolution();
        lastQualityChangeAt = now;
        slowSince = 0;
        gapEma = budget;
      }
    } else if (gapEma < budget * 1.12 && qualityLevel > 0 && !upscaleLocked) {
      slowSince = 0;
      if (!fastSince) fastSince = now;
      if (now - fastSince > 8000) {
        qualityLevel--;
        applyResolution();
        lastQualityChangeAt = now;
        lastUpscaleAt = now;
        fastSince = 0;
      }
    } else {
      slowSince = 0;
      fastSince = 0;
    }
  };

  return { apply: applyResolution, frame: governFrame };
}
