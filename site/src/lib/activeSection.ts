export const PAGE_SECTIONS = [
  "home",
  "about",
  "projects",
  "skills",
  "reviews",
  "contact",
] as const;

export type PageSectionId = (typeof PAGE_SECTIONS)[number];

/**
 * Computes the active section reliably at every scroll depth, including the
 * exact bottom of the page where IntersectionObserver control lines miss short
 * final sections.
 */
export function detectActiveSection(): PageSectionId {
  const maxScroll = Math.max(
    document.documentElement.scrollHeight - window.innerHeight,
    0
  );
  if (maxScroll > 0 && window.scrollY >= maxScroll - 36) {
    return "contact";
  }

  const probeY = window.scrollY + window.innerHeight * 0.38;
  let active: PageSectionId = "home";
  for (const id of PAGE_SECTIONS) {
    const el = document.getElementById(id);
    if (!el) continue;
    const top = el.getBoundingClientRect().top + window.scrollY;
    if (top <= probeY) {
      active = id;
    }
  }
  return active;
}
