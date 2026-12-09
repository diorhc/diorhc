import { useEffect, useRef } from "react";

/**
 * Marks the enclosing Astro island as hydrated for ScrollScatterEngine.
 *
 * Astro drops an island's `ssr` attribute as soon as React *starts*
 * hydrating, but React hydrates in a transition and finishes later. Styles
 * the engine writes in between make React report a hydration mismatch.
 * Effects run only after the hydration commit, so this is the earliest
 * moment the island's DOM is safe to touch.
 */
export function ScatterReady() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    ref.current?.closest("astro-island")?.setAttribute("data-scatter-ready", "");
  }, []);
  return <span ref={ref} hidden aria-hidden="true" />;
}
