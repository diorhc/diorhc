import { ensureFrameState, frameState, invalidateLayout, onFrame } from "@/lib/frame";

export const PAGE_SECTIONS = [
  "home",
  "about",
  "projects",
  "skills",
  "reviews",
  "contact",
] as const;

export type PageSectionId = (typeof PAGE_SECTIONS)[number];

export interface PageLayoutMetrics {
  docHeight: number;
  vh: number;
  maxScroll: number;
  sectionTops: Record<PageSectionId, number>;
  footerTop: number;
}

let cachedMetrics: PageLayoutMetrics | null = null;
let cachedVersion = -1;

export function invalidatePageLayoutMetrics(): void {
  invalidateLayout();
}

function measureMetrics(): PageLayoutMetrics {
  // Paired with getBoundingClientRect below, so it must be the live value.
  const sy = window.scrollY;
  const vh = Math.max(window.innerHeight, 1);
  const docHeight = document.documentElement.scrollHeight;
  const maxScroll = Math.max(docHeight - vh, 0);

  const sectionTops = {
    home: 0,
    about: vh * 2.25,
    projects: vh * 3.25,
    skills: vh * 6.85,
    reviews: vh * 7.85,
    contact: Math.max(vh * 8.85, maxScroll),
  } as Record<PageSectionId, number>;

  for (const id of PAGE_SECTIONS) {
    const el = document.getElementById(id);
    if (el) {
      sectionTops[id] = el.getBoundingClientRect().top + sy;
    }
  }

  const footer = document.querySelector("footer");
  const footerTop = footer ? footer.getBoundingClientRect().top + sy : docHeight;

  cachedMetrics = {
    docHeight,
    vh,
    maxScroll,
    sectionTops,
    footerTop,
  };
  return cachedMetrics;
}

/**
 * Returns cached document-space layout metrics. They are re-measured once per
 * layout change (resize, body size change, load, fonts), never per scroll.
 * Call it from the read phase of the frame loop when layout may be stale.
 */
export function getPageLayoutMetrics(): PageLayoutMetrics {
  const s = ensureFrameState();
  if (!cachedMetrics || cachedVersion !== s.layoutVersion) {
    cachedVersion = s.layoutVersion;
    return measureMetrics();
  }
  return cachedMetrics;
}

// Re-measure stale metrics at the start of a frame, before any component writes
// styles, so a later getPageLayoutMetrics() in a write phase never forces layout.
if (typeof window !== "undefined") {
  onFrame("read", (s) => {
    if (s.layoutChanged || !cachedMetrics) getPageLayoutMetrics();
  });
}

/**
 * Computes the active section at every scroll depth from cached layout
 * metrics and the cached scroll position (zero DOM reads on scroll).
 */
export function detectActiveSection(): PageSectionId {
  const { maxScroll, vh, sectionTops } = getPageLayoutMetrics();
  const sy = frameState.scrollY;
  if (maxScroll > 0 && sy >= maxScroll - 36) {
    return "contact";
  }

  const probeY = sy + vh * 0.38;
  let active: PageSectionId = "home";
  for (const id of PAGE_SECTIONS) {
    if (sectionTops[id] <= probeY) {
      active = id;
    }
  }
  return active;
}
