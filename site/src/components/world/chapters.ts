import { getPageLayoutMetrics } from "@/lib/activeSection";
import { clamp } from "./math";

/**
 * Scroll position → world chapter: 0 hero, 0–1 into #about, 1 while projects
 * are pinned, 1–2 into #skills, 2–3 into #reviews, 3 for the rest of the page.
 */
export function computeChapterTarget(sy: number, vh: number): number {
  const { sectionTops } = getPageLayoutMetrics();
  const aboutTop = sectionTops.about;
  const projectsTop = sectionTops.projects;
  const skillsTop = sectionTops.skills;
  const reviewsTop = sectionTops.reviews;

  const projUnpinY = Math.max(projectsTop + 1, skillsTop - vh * 0.92);
  const anchor = sy + vh * 0.45;
  if (anchor <= aboutTop) return 0;
  if (sy < projectsTop) {
    return clamp(
      (anchor - aboutTop) / Math.max(projectsTop - aboutTop + vh * 0.45, 1),
      0,
      1
    );
  }
  if (sy <= projUnpinY) {
    return 1;
  }
  if (anchor <= skillsTop) {
    return (
      1 + clamp((sy - projUnpinY) / Math.max(skillsTop - vh * 0.45 - projUnpinY, 1), 0, 1)
    );
  }
  if (anchor <= reviewsTop) {
    return 2 + clamp((anchor - skillsTop) / Math.max(reviewsTop - skillsTop, 1), 0, 1);
  }
  return 3;
}
