import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowUpRight } from "lucide-react";
import { useReducedMotion } from "motion/react";
import {
  siAstro,
  siCloudflare,
  siCss,
  siGithubactions,
  siHtml5,
  siJavascript,
  siPython,
  siReact,
  siRust,
  siTailwindcss,
  siTauri,
  siThreedotjs,
  siTypescript,
  type SimpleIcon,
} from "simple-icons";
import { SectionLabel } from "@/components/ui/section-label";
import { PROJECTS } from "@/data/projects";
import {
  STACK_GROUPS,
  STACK_PROJECT_FILTERS,
  STACK_TOOLS,
  type StackIconId,
  type StackProjectId,
  type StackTool,
} from "@/data/skills";
import { useLang, useT } from "@/lib/store";
import { cn, withBase } from "@/lib/utils";
import { setWorldAccentShift, triggerWorldImpulse } from "@/lib/worldBridge";

type ProjectHubId = Exclude<StackProjectId, "all">;

interface ConstellationWire {
  key: string;
  hubId: ProjectHubId;
  toolId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  d: string;
}

const PROJECT_HUBS: readonly ProjectHubId[] = [
  "youtube-plus",
  "telegram-plus",
  "ytdl",
  "discord-plus",
  "portfolio",
];

const STACK_ACCENT_SHIFT: Record<StackProjectId, number> = {
  all: 0,
  "youtube-plus": 0.15,
  "telegram-plus": 1.0,
  ytdl: -0.85,
  "discord-plus": 0.78,
  portfolio: 0.45,
};

const ICONS: Record<StackIconId, SimpleIcon> = {
  js: siJavascript,
  html: siHtml5,
  css: siCss,
  rust: siRust,
  tauri: siTauri,
  python: siPython,
  ts: siTypescript,
  react: siReact,
  astro: siAstro,
  tailwind: siTailwindcss,
  three: siThreedotjs,
  cloudflare: siCloudflare,
  actions: siGithubactions,
};

const HUB_DIRS = ["left", "left", "up", "right", "right"] as const;
const GROUP_DIRS = ["left", "down", "right"] as const;

function getOffsetRelativeTo(
  el: HTMLElement,
  ancestor: HTMLElement
): { left: number; top: number } {
  let left = 0;
  let top = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== ancestor) {
    left += cur.offsetLeft;
    top += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return { left, top };
}

/**
 * Near-black brand colours (Rust, Three.js) would vanish on the dark theme.
 */
function isTooDark(hex: string): boolean {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 40;
}

/**
 * Interactive Signal Constellation: connects project hubs to their real tools
 * via measured curved SVG signal lines synced with the WebGL Toroidal Reactor.
 */
export function SkillsGrid() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const lang = useLang();
  const t = useT();

  const [selectedProject, setSelectedProject] = useState<StackProjectId>("all");
  const [hoveredHub, setHoveredHub] = useState<ProjectHubId | null>(null);
  const [hoveredToolId, setHoveredToolId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const hubRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const toolRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const [wires, setWires] = useState<ConstellationWire[]>([]);
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const projectLabels = useMemo<Record<StackProjectId, string>>(() => {
    const map: Record<StackProjectId, string> = {
      all: t.skills.filterAll,
      "youtube-plus": "YouTube +",
      "telegram-plus": "Telegram +",
      ytdl: "YTDL",
      "discord-plus": "Discord +",
      portfolio: t.skills.portfolioLabel,
    };
    for (const p of PROJECTS) {
      map[p.id] = p.title;
    }
    return map;
  }, [t.skills.filterAll, t.skills.portfolioLabel]);

  const focusedProject: ProjectHubId | null =
    hoveredHub ?? (selectedProject !== "all" ? selectedProject : null);

  const hoveredTool: StackTool | null = useMemo(
    () =>
      hoveredToolId
        ? STACK_TOOLS.find((item) => item.id === hoveredToolId) ?? null
        : null,
    [hoveredToolId]
  );

  const hasFocus = hoveredTool !== null || focusedProject !== null;

  const activeCount = useMemo(() => {
    if (hoveredTool) return 1;
    if (focusedProject) {
      return STACK_TOOLS.filter((tool) => tool.projects.includes(focusedProject)).length;
    }
    return STACK_TOOLS.length;
  }, [hoveredTool, focusedProject]);

  useEffect(() => () => setWorldAccentShift(0), []);

  // Measure real hub pin -> tool pin Bezier paths on desktop viewports
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    let rafId = 0;

    const recomputeWires = () => {
      if (!stageRef.current || window.innerWidth < 1024) {
        setWires([]);
        setSvgSize({ w: 0, h: 0 });
        return;
      }

      const stageW = stageRef.current.offsetWidth;
      const stageH = stageRef.current.offsetHeight;
      const nextWires: ConstellationWire[] = [];

      for (const tool of STACK_TOOLS) {
        const toolEl = toolRefs.current[tool.id];
        if (!toolEl) continue;
        const toolPos = getOffsetRelativeTo(toolEl, stageRef.current);
        const x2 = toolPos.left + toolEl.offsetWidth / 2;
        const y2 = toolPos.top;

        for (const hubId of tool.projects) {
          const hubEl = hubRefs.current[hubId];
          if (!hubEl) continue;
          const hubPos = getOffsetRelativeTo(hubEl, stageRef.current);
          const x1 = hubPos.left + hubEl.offsetWidth / 2;
          const y1 = hubPos.top + hubEl.offsetHeight;
          const dy = Math.max(48, Math.abs(y2 - y1) * 0.52);

          const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + dy).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - dy).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          nextWires.push({
            key: `${hubId}:${tool.id}`,
            hubId,
            toolId: tool.id,
            x1,
            y1,
            x2,
            y2,
            d,
          });
        }
      }

      setSvgSize({
        w: Math.round(stageW),
        h: Math.round(stageH),
      });
      setWires(nextWires);
    };

    const scheduleRecompute = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(recomputeWires);
    };

    scheduleRecompute();

    const ro = new ResizeObserver(scheduleRecompute);
    ro.observe(stageEl);
    window.addEventListener("resize", scheduleRecompute);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("resize", scheduleRecompute);
    };
  }, [lang]);

  const isWireActive = (hubId: ProjectHubId, toolId: string): boolean => {
    if (hoveredTool) return toolId === hoveredTool.id;
    if (focusedProject) return hubId === focusedProject;
    return false;
  };

  const isHubActive = (hubId: ProjectHubId): boolean => {
    if (hoveredTool) return hoveredTool.projects.includes(hubId);
    if (focusedProject) return hubId === focusedProject;
    return false;
  };

  const isToolMatch = (tool: StackTool): boolean => {
    if (hoveredTool) return tool.id === hoveredTool.id;
    if (focusedProject) return tool.projects.includes(focusedProject);
    return true;
  };

  const fireImpulseFromEl = (el: HTMLElement, strength: number) => {
    if (prefersReducedMotion) return;
    const rect = el.getBoundingClientRect();
    const nx = ((rect.left + rect.width / 2) / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -(((rect.top + rect.height / 2) / Math.max(window.innerHeight, 1)) * 2 - 1);
    triggerWorldImpulse(nx, ny, strength);
  };

  const handleFilterClick = (id: StackProjectId) => {
    const next: StackProjectId =
      selectedProject === id && id !== "all" ? "all" : id;
    setSelectedProject(next);
    if (!prefersReducedMotion) {
      setWorldAccentShift(STACK_ACCENT_SHIFT[next] ?? 0);
      triggerWorldImpulse(0, 0, 1.0);
    }
  };

  const handleHubEnter = (
    hubId: ProjectHubId,
    e: ReactPointerEvent<HTMLButtonElement>
  ) => {
    setHoveredHub(hubId);
    if (!prefersReducedMotion) {
      setWorldAccentShift(STACK_ACCENT_SHIFT[hubId] ?? 0);
      fireImpulseFromEl(e.currentTarget, 0.45);
    }
  };

  const handleHubLeave = () => {
    setHoveredHub(null);
    if (!prefersReducedMotion) {
      setWorldAccentShift(STACK_ACCENT_SHIFT[selectedProject] ?? 0);
    }
  };

  const handleToolEnter = (
    toolId: string,
    e: ReactPointerEvent<HTMLLIElement>
  ) => {
    setHoveredToolId(toolId);
    fireImpulseFromEl(e.currentTarget, 0.35);
  };

  const handleToolLeave = () => {
    setHoveredToolId(null);
  };

  const inactiveWires = wires.filter((w) => !isWireActive(w.hubId, w.toolId));
  const activeWires = wires.filter((w) => isWireActive(w.hubId, w.toolId));

  return (
    <section
      id="skills"
      aria-labelledby="skills-title"
      className="relative flex min-h-[100svh] items-center py-24"
    >
      <div className="mx-auto w-full max-w-[1180px] px-5 sm:px-7">
        <div data-scatter-group="">
          <div data-scatter="up" data-scatter-order="0">
            <SectionLabel id="skills-title" text={t.skills.eyebrow} />
          </div>

          {/* Frameless Header Row */}
          <div
            data-scatter="up"
            data-scatter-order="1"
            className="mb-8 flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-6 lg:flex-row lg:items-end lg:justify-between"
          >
            <div>
              <h3 className="font-sans text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                {t.skills.title}
              </h3>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {t.skills.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {selectedProject !== "all" && (
                <button
                  type="button"
                  onClick={() => handleFilterClick("all")}
                  className="cursor-pointer rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1 font-mono-code text-[11px] font-semibold text-[var(--text-primary)] backdrop-blur-sm transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
                >
                  {t.skills.filterAll}
                </button>
              )}

              <span className="font-mono-code text-xs tabular-nums text-[var(--text-muted)]">
                {activeCount}/{STACK_TOOLS.length} {t.skills.countLabel}
              </span>

              {(selectedProject === "youtube-plus" ||
                selectedProject === "telegram-plus" ||
                selectedProject === "ytdl") && (
                <a
                  href={withBase(
                    `${lang === "en" ? "en/" : ""}projects/${selectedProject}/`
                  )}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1 font-mono-code text-[11px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]"
                >
                  <span>{t.skills.openProject}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {/* Mobile Project Filter Pills */}
          <div
            data-scatter="up"
            data-scatter-order="2"
            role="group"
            aria-label={t.skills.filterAria}
            className="mb-6 flex flex-wrap items-center gap-1.5 lg:hidden"
          >
            {STACK_PROJECT_FILTERS.map((id) => {
              const active = selectedProject === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleFilterClick(id)}
                  className={cn(
                    "cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {projectLabels[id]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Signal Constellation Stage */}
        <div ref={stageRef} data-scatter-group="" className="relative">
          {/* Live SVG Signal Layer (desktop only) */}
          {svgSize.w > 0 && svgSize.h > 0 && (
            <div
              data-scatter-wires="true"
              className="pointer-events-none absolute inset-0 z-0 hidden overflow-visible lg:block"
            >
                <svg
                  width={svgSize.w}
                  height={svgSize.h}
                  viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
                  className="h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  {inactiveWires.map((w) => (
                    <path
                      key={w.key}
                      d={w.d}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth={1}
                      opacity={hasFocus ? 0.14 : 0.45}
                    />
                  ))}

                  {activeWires.map((w) => (
                    <g key={w.key}>
                      <path
                        d={w.d}
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth={1.6}
                        opacity={0.55}
                      />
                      {!prefersReducedMotion && (
                        <path
                          d={w.d}
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          strokeDasharray="8 18"
                          className="circuit-pulse"
                        />
                      )}
                      <circle cx={w.x1} cy={w.y1} r={3} fill="var(--accent)" />
                      <circle cx={w.x2} cy={w.y2} r={3} fill="var(--accent)" />
                    </g>
                  ))}
                </svg>
              </div>
            )}

            {/* Tier 1: Desktop Project Hub Bus */}
            <div
              role="group"
              aria-label={t.skills.filterAria}
              className="relative z-10 hidden lg:grid lg:grid-cols-5 lg:gap-4"
            >
              {PROJECT_HUBS.map((hubId, idx) => {
                const active = isHubActive(hubId);
                const pinned = selectedProject === hubId;
                const dimmed = hasFocus && !active;
                const hubToolCount = STACK_TOOLS.filter((tool) =>
                  tool.projects.includes(hubId)
                ).length;

                return (
                  <div
                    key={hubId}
                    data-scatter={HUB_DIRS[idx]}
                    data-scatter-order={idx}
                    className="min-w-0"
                  >
                    <button
                      ref={(el) => {
                        hubRefs.current[hubId] = el;
                      }}
                      type="button"
                      aria-pressed={pinned}
                      onClick={() => handleFilterClick(hubId)}
                      onPointerEnter={(e) => handleHubEnter(hubId, e)}
                      onPointerLeave={handleHubLeave}
                      className={cn(
                        "group relative w-full cursor-pointer rounded-xl border px-4 py-3.5 text-left backdrop-blur-md transition-all duration-200",
                        active || pinned
                          ? "border-[var(--accent-border)] bg-[var(--accent-soft)]/70 text-[var(--text-primary)] shadow-[0_0_28px_-8px_var(--accent-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-[var(--text-primary)] hover:border-[var(--accent-border)]",
                        dimmed && "opacity-45"
                      )}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono-code text-[10px] tracking-[0.16em] text-[var(--text-muted)]">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span
                          className={cn(
                            "font-mono-code text-[10px] tabular-nums",
                            active || pinned
                              ? "font-semibold text-[var(--accent)]"
                              : "text-[var(--text-muted)]"
                          )}
                        >
                          {String(hubToolCount).padStart(2, "0")}
                        </span>
                      </div>

                      <div className="font-sans truncate text-sm font-bold tracking-tight">
                        {projectLabels[hubId]}
                      </div>

                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute -bottom-[5px] left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full border transition-colors",
                          active || pinned
                            ? "border-[var(--accent)] bg-[var(--accent)]"
                            : "border-[var(--border-strong)] bg-[var(--bg-base)]"
                        )}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Open Signal Conduit over 3D Toroidal Reactor */}
            <div className="hidden lg:block lg:h-16" aria-hidden="true" />

            {/* Tier 2: Frameless Spatial Tech Matrix */}
            <div className="relative z-10 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-6">
              {STACK_GROUPS.map((groupId, groupIdx) => {
                const tools = STACK_TOOLS.filter((tool) => tool.group === groupId);
                const colSpanClass =
                  groupId === "web" ? "lg:col-span-6" : "lg:col-span-3";
                const listGridClass =
                  groupId === "web"
                    ? "grid-cols-1 sm:grid-cols-2"
                    : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-1";

                return (
                  <div
                    key={groupId}
                    data-scatter={GROUP_DIRS[groupIdx]}
                    data-scatter-order={groupIdx + 1}
                    className={colSpanClass}
                  >
                    <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 bg-[var(--accent)]"
                        />
                        <span className="font-mono-code text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-primary)]">
                          {t.skills.groups[groupId]}
                        </span>
                      </div>
                      <span className="font-mono-code text-[11px] tabular-nums text-[var(--text-muted)]">
                        {String(tools.length).padStart(2, "0")}
                      </span>
                    </div>

                    <ul className={cn("grid gap-2.5", listGridClass)}>
                      {tools.map((tool) => {
                        const icon = ICONS[tool.icon];
                        const isMatch = isToolMatch(tool);
                        const isHighlighted = hasFocus && isMatch;
                        const isDimmed = hasFocus && !isMatch;

                        return (
                          <li
                            key={tool.id}
                            ref={(el) => {
                              toolRefs.current[tool.id] = el;
                            }}
                            onPointerEnter={(e) => handleToolEnter(tool.id, e)}
                            onPointerLeave={handleToolLeave}
                            className={cn(
                              "group relative flex items-start gap-3 rounded-xl border p-3 backdrop-blur-md transition-all duration-200",
                              isHighlighted
                                ? "border-[var(--accent-border)] bg-[var(--accent-soft)]/50"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 hover:border-[var(--accent-border)]",
                              isDimmed &&
                                "scale-[0.985] border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 opacity-25 grayscale-[0.6]"
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "absolute -top-[4px] left-1/2 hidden h-2 w-2 -translate-x-1/2 rounded-full border transition-colors lg:block",
                                isHighlighted
                                  ? "border-[var(--accent)] bg-[var(--accent)]"
                                  : "border-[var(--border-strong)] bg-[var(--bg-base)]"
                              )}
                            />

                            <span
                              aria-hidden="true"
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                            >
                              <svg viewBox="0 0 24 24" className="h-4 w-4">
                                <path
                                  d={icon.path}
                                  fill={
                                    isTooDark(icon.hex)
                                      ? "var(--text-primary)"
                                      : `#${icon.hex}`
                                  }
                                />
                              </svg>
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="font-display truncate text-sm font-bold tracking-tight text-[var(--text-primary)]">
                                {tool.name}
                              </div>
                              <div className="text-xs leading-snug text-[var(--text-secondary)]">
                                {tool.role[lang]}
                              </div>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {tool.projects.map((pId) => {
                                  const chipActive =
                                    focusedProject === pId || selectedProject === pId;
                                  return (
                                    <button
                                      key={pId}
                                      type="button"
                                      onClick={() => handleFilterClick(pId)}
                                      className={cn(
                                        "inline-flex min-h-6 cursor-pointer items-center rounded px-2 py-0.5 font-mono-code text-[10px] transition-colors",
                                        chipActive
                                          ? "bg-[var(--accent)] font-semibold text-[var(--accent-fg)]"
                                          : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                      )}
                                    >
                                      {projectLabels[pId]}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
  );
}
