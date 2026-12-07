import { useEffect } from "react";

type ScatterDirection = "left" | "right" | "up" | "down" | "center";

interface CachedItem {
  el: HTMLElement;
  dir: ScatterDirection;
  order: number;
  mode: "both" | "exit-only";
  mobileOnly: boolean;
}

interface CachedGroup {
  groupEl: HTMLElement;
  items: CachedItem[];
  wires: HTMLElement[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function parseDirection(raw: string | undefined): ScatterDirection {
  switch (raw) {
    case "left":
    case "right":
    case "up":
    case "down":
      return raw;
    default:
      return "center";
  }
}

function clearItemStyles(el: HTMLElement): void {
  if (el.dataset.scatterActive !== "1") return;
  el.style.transform = "";
  el.style.filter = "";
  el.style.opacity = "";
  el.style.willChange = "";
  delete el.dataset.scatterActive;
}

function clearWireStyles(el: HTMLElement): void {
  if (el.dataset.scatterWireActive !== "1") return;
  el.style.opacity = "";
  delete el.dataset.scatterWireActive;
}

/**
 * Scroll-scrubbed reversible DOM assemble/scatter engine ("Cinema Dissolve").
 * Always measures untransformed [data-scatter-group] containers to avoid layout feedback loops.
 */
export function ScrollScatterEngine() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) return;

    let groups: CachedGroup[] = [];
    const touchedItems = new Set<HTMLElement>();
    const touchedWires = new Set<HTMLElement>();

    const collectGroups = () => {
      const root = document.getElementById("main-content") ?? document.body;
      const groupNodes = root.querySelectorAll<HTMLElement>("[data-scatter-group]");
      const nextGroups: CachedGroup[] = [];

      groupNodes.forEach((groupEl) => {
        const items: CachedItem[] = [];
        groupEl
          .querySelectorAll<HTMLElement>("[data-scatter]")
          .forEach((el) => {
            if (el.closest("[data-scatter-group]") !== groupEl) return;
            items.push({
              el,
              dir: parseDirection(el.dataset.scatter),
              order: Number(el.dataset.scatterOrder ?? "0") || 0,
              mode: el.dataset.scatterMode === "exit-only" ? "exit-only" : "both",
              mobileOnly: el.dataset.scatterScope === "mobile",
            });
          });

        const wires: HTMLElement[] = [];
        groupEl
          .querySelectorAll<HTMLElement>("[data-scatter-wires]")
          .forEach((el) => {
            if (el.closest("[data-scatter-group]") !== groupEl) return;
            wires.push(el);
          });

        if (items.length > 0 || wires.length > 0) {
          nextGroups.push({ groupEl, items, wires });
        }
      });

      groups = nextGroups;
    };

    const update = () => {
      const vh = Math.max(window.innerHeight, 320);
      const vw = Math.max(window.innerWidth, 320);
      const isDesktop = vw >= 1024;
      const dxScale = vw < 640 ? 18 : 34;
      const dyScale = vw < 640 ? 28 : 42;

      const docHeight = document.documentElement.scrollHeight;
      const remaining = Math.max(0, docHeight - (window.scrollY + vh));

      for (const { groupEl, items, wires } of groups) {
        const rect = groupEl.getBoundingClientRect();
        const bottomBoost =
          rect.top < vh * 0.96 ? 1 - smoothstep(0, 180, remaining) : 0;

        const rawEnter = Math.max(
          smoothstep(vh * 1.04, vh * 0.62, rect.top),
          bottomBoost
        );
        const rawExit = smoothstep(vh * 0.3, vh * -0.1, rect.bottom);

        for (const item of items) {
          if (item.mobileOnly && isDesktop) {
            clearItemStyles(item.el);
            touchedItems.delete(item.el);
            continue;
          }

          const stagger = clamp(item.order, 0, 5) * 0.055;
          const enterT =
            item.mode === "exit-only"
              ? 1
              : rawEnter >= 0.999
                ? 1
                : smoothstep(stagger, Math.min(1, 0.72 + stagger), rawEnter);
          const exitT =
            rawExit <= 0.001
              ? 0
              : smoothstep(
                  stagger * 0.8,
                  Math.min(1, 0.74 + stagger * 0.8),
                  rawExit
                );

          const enterScatter = 1 - enterT;
          const isExiting = exitT > enterScatter;
          const rawScatter = Math.max(enterScatter, exitT);

          if (rawScatter < 0.004) {
            clearItemStyles(item.el);
            touchedItems.delete(item.el);
            continue;
          }

          const s = rawScatter * rawScatter;
          const dirX =
            item.dir === "left" ? -1 : item.dir === "right" ? 1 : 0;
          const dirY =
            item.dir === "up"
              ? isExiting
                ? -1.15
                : 0.9
              : item.dir === "down"
                ? isExiting
                  ? -0.85
                  : 1.15
                : isExiting
                  ? -1
                  : 1;

          const tx = dirX * s * dxScale;
          const ty = dirY * s * dyScale;
          const rot = dirX * s * 2.4;
          const scale = 1 - s * 0.06;
          const blur = s * 4.5;
          const opacity = 1 - s * 0.92;

          item.el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
          item.el.style.filter = blur > 0.15 ? `blur(${blur.toFixed(1)}px)` : "";
          item.el.style.opacity = opacity.toFixed(3);
          item.el.style.willChange = "transform, opacity";
          item.el.dataset.scatterActive = "1";
          touchedItems.add(item.el);
        }

        const groupScatter = Math.max(1 - rawEnter, rawExit);
        for (const wireEl of wires) {
          if (groupScatter < 0.004) {
            clearWireStyles(wireEl);
            touchedWires.delete(wireEl);
          } else {
            wireEl.style.opacity = Math.pow(1 - groupScatter, 2.4).toFixed(3);
            wireEl.dataset.scatterWireActive = "1";
            touchedWires.add(wireEl);
          }
        }
      }
    };

    let rafId = 0;
    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        update();
      });
    };

    collectGroups();
    update();

    const mainEl = document.getElementById("main-content") ?? document.body;
    const mo = new MutationObserver(() => {
      collectGroups();
      scheduleUpdate();
    });
    mo.observe(mainEl, { childList: true, subtree: true });

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    const onMotionChange = () => {
      if (mq.matches) {
        touchedItems.forEach(clearItemStyles);
        touchedWires.forEach(clearWireStyles);
      } else {
        collectGroups();
        scheduleUpdate();
      }
    };
    mq.addEventListener("change", onMotionChange);

    return () => {
      cancelAnimationFrame(rafId);
      mo.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      mq.removeEventListener("change", onMotionChange);
      touchedItems.forEach(clearItemStyles);
      touchedWires.forEach(clearWireStyles);
    };
  }, []);

  return null;
}
