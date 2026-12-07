import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  Download,
  EyeOff,
  Gauge,
  ImageOff,
  PanelLeftClose,
  RotateCcw,
  SkipBack,
  SkipForward,
  SplitSquareHorizontal,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import type { ProjectItem } from "@/data/projects";
import { useLang, useT } from "@/lib/store";
import { cn } from "@/lib/utils";

const SPEEDS = [0.5, 1, 1.25, 1.5, 2] as const;
const DURATION_SEC = 540;

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function YouTubeDemo({ lang }: { lang: "ru" | "en" }) {
  const [speedIdx, setSpeedIdx] = useState(1);
  const [timeSec, setTimeSec] = useState(252);
  const [tabview, setTabview] = useState(true);
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null);
  const snapTimer = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(snapTimer.current), []);

  const triggerSnapshot = (currentTime: number) => {
    setSnapshotAt(fmtTime(currentTime));
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => setSnapshotAt(null), 1600);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "[" || e.key === "-") {
        e.preventDefault();
        setSpeedIdx((i) => Math.max(0, i - 1));
      } else if (key === "]" || e.key === "=" || e.key === "+") {
        e.preventDefault();
        setSpeedIdx((i) => Math.min(SPEEDS.length - 1, i + 1));
      } else if (key === "j") {
        e.preventDefault();
        setTimeSec((t) => Math.max(0, t - 10));
      } else if (key === "l") {
        e.preventDefault();
        setTimeSec((t) => Math.min(DURATION_SEC, t + 10));
      } else if (key === "t") {
        e.preventDefault();
        setTabview((v) => !v);
      } else if (key === "s") {
        e.preventDefault();
        setTimeSec((cur) => {
          triggerSnapshot(cur);
          return cur;
        });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const speed = SPEEDS[speedIdx];
  const progressPct = Math.round((timeSec / DURATION_SEC) * 100);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2 font-mono-code text-[11px] text-[var(--text-muted)]">
          <span>youtube.com/watch · YouTube +</span>
          <span>
            {speed}x · {fmtTime(timeSec)} / {fmtTime(DURATION_SEC)}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto]">
          {/* Simulated video canvas */}
          <div className="relative flex min-h-[150px] flex-col justify-between overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <AnimatePresence>
              {snapshotAt && (
                <motion.div
                  initial={{ opacity: 0.9 }}
                  animate={{ opacity: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.45 }}
                  className="pointer-events-none absolute inset-0 border-2 border-[var(--accent)] bg-[var(--accent-soft)]"
                />
              )}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-2">
              <span className="rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-[var(--accent)]">
                {speed}x
              </span>
              {snapshotAt && (
                <span className="inline-flex items-center gap-1 rounded border border-[var(--accent-border)] bg-[var(--bg-base)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--accent)]">
                  <Check className="h-3 w-3" />
                  1920×1080 PNG ({snapshotAt})
                </span>
              )}
            </div>

            <div className="my-4 text-center font-mono-code text-xs text-[var(--text-muted)]">
              {lang === "en"
                ? "Try keys: [ / ] speed · J / L seek · S frame · T tabview"
                : "Клавиши: [ / ] скорость · J / L перемотка · S кадр · T tabview"}
            </div>

            <div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Tabview compact drawer */}
          <AnimatePresence initial={false}>
            {tabview && (
              <motion.div
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: "auto" }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.22 }}
                className="overflow-hidden sm:w-48"
              >
                <div className="h-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                  <div className="mb-2 flex items-center justify-between font-mono-code text-[10px] uppercase tracking-wider text-[var(--accent)]">
                    <span>Tabview</span>
                    <span>ON</span>
                  </div>
                  <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                    <div className="rounded bg-[var(--bg-base)] px-2 py-1">
                      01 · {lang === "en" ? "Overview" : "Обзор"}
                    </div>
                    <div className="rounded bg-[var(--bg-base)] px-2 py-1">
                      02 · {lang === "en" ? "Chapters" : "Главы"}
                    </div>
                    <div className="rounded bg-[var(--bg-base)] px-2 py-1">
                      03 · {lang === "en" ? "Comments" : "Комментарии"}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Clickable + keyboard action controls */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] cursor-pointer"
        >
          <Gauge className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>{lang === "en" ? "Speed" : "Скорость"}</span>
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
            [ / ]
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => setTimeSec((t) => Math.max(0, t - 10))}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] cursor-pointer"
        >
          <SkipBack className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span>-10s</span>
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
            J
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => setTimeSec((t) => Math.min(DURATION_SEC, t + 10))}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] cursor-pointer"
        >
          <SkipForward className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span>+10s</span>
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
            L
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => triggerSnapshot(timeSec)}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] cursor-pointer"
        >
          <Camera className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>{lang === "en" ? "Snapshot" : "Скриншот"}</span>
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
            S
          </kbd>
        </button>

        <button
          type="button"
          aria-pressed={tabview}
          onClick={() => setTabview((v) => !v)}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            tabview
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-primary)] hover:border-[var(--accent-border)]"
          )}
        >
          <SplitSquareHorizontal className="h-3.5 w-3.5" />
          <span>Tabview</span>
          <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
            T
          </kbd>
        </button>
      </div>
    </div>
  );
}

function TelegramDemo({ lang }: { lang: "ru" | "en" }) {
  const [privacyBlur, setPrivacyBlur] = useState(true);
  const [compactSidebar, setCompactSidebar] = useState(false);
  const [hideMedia, setHideMedia] = useState(false);

  const chats = [
    {
      initials: "AK",
      name: "Alexey K.",
      preview: lang === "en" ? "Sent build notes for v2.4" : "Скинул заметки по релизу v2.4",
      unread: 2,
    },
    {
      initials: "DS",
      name: "Design Sync",
      preview: lang === "en" ? "Updated icon tokens" : "Обновили токены иконок",
      unread: 0,
    },
    {
      initials: "DP",
      name: "Dev Notes",
      preview: lang === "en" ? "Check the privacy toggle" : "Проверь режим приватности",
      unread: 1,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={privacyBlur}
          onClick={() => setPrivacyBlur((v) => !v)}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            privacyBlur
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-primary)]"
          )}
        >
          <EyeOff className="h-3.5 w-3.5" />
          <span>{lang === "en" ? "Privacy Blur" : "Блюр приватности"}</span>
        </button>

        <button
          type="button"
          aria-pressed={compactSidebar}
          onClick={() => setCompactSidebar((v) => !v)}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            compactSidebar
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-primary)]"
          )}
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
          <span>{lang === "en" ? "Compact Rail" : "Компактная панель"}</span>
        </button>

        <button
          type="button"
          aria-pressed={hideMedia}
          onClick={() => setHideMedia((v) => !v)}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
            hideMedia
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-primary)]"
          )}
        >
          <ImageOff className="h-3.5 w-3.5" />
          <span>{lang === "en" ? "Hide Media Previews" : "Скрыть медиа-превью"}</span>
        </button>
      </div>

      <div className="flex overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]">
        {/* Chat sidebar */}
        <motion.div
          layout
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className={cn(
            "shrink-0 divide-y divide-[var(--border-subtle)] border-r border-[var(--border-subtle)] bg-[var(--bg-elevated)]",
            compactSidebar ? "w-14" : "w-44 sm:w-56"
          )}
        >
          {chats.map((chat) => (
            <div
              key={chat.initials}
              className="group/row flex items-center gap-2.5 px-3 py-2.5"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-base)] font-mono-code text-[11px] font-semibold text-[var(--text-primary)]">
                {chat.initials}
              </span>
              {!compactSidebar && (
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "truncate text-xs font-semibold text-[var(--text-primary)] transition-[filter] duration-150",
                      privacyBlur && "blur-[4px] group-hover/row:blur-none"
                    )}
                  >
                    {chat.name}
                  </div>
                  <div
                    className={cn(
                      "truncate text-[11px] text-[var(--text-secondary)] transition-[filter] duration-150",
                      privacyBlur && "blur-[4px] group-hover/row:blur-none"
                    )}
                  >
                    {chat.preview}
                  </div>
                </div>
              )}
              {!compactSidebar && chat.unread > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono-code text-[10px] font-bold text-[var(--accent-fg)]">
                  {chat.unread}
                </span>
              )}
            </div>
          ))}
        </motion.div>

        {/* Active thread preview */}
        <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
          <div className="space-y-2.5">
            <div className="group/msg w-fit max-w-[90%] rounded-xl rounded-tl-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)]">
              <span
                className={cn(
                  "block transition-[filter] duration-150",
                  privacyBlur && "blur-[4px] group-hover/msg:blur-none"
                )}
              >
                {lang === "en"
                  ? "Hover any blurred chat or message to peek safely."
                  : "Наведите на размытый чат или сообщение, чтобы прочитать."}
              </span>
            </div>

            {hideMedia ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono-code text-[11px] text-[var(--text-muted)]">
                <ImageOff className="h-3 w-3" />
                <span>[Media · 1280×720]</span>
              </div>
            ) : (
              <div className="group/media flex h-16 max-w-[220px] items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-mono-code text-[11px] text-[var(--text-secondary)]">
                <span
                  className={cn(
                    "transition-[filter] duration-150",
                    privacyBlur && "blur-[4px] group-hover/media:blur-none"
                  )}
                >
                  attachment_preview.webp
                </span>
              </div>
            )}
          </div>

          <div className="mt-3 font-mono-code text-[10px] text-[var(--text-muted)]">
            Telegram + · {privacyBlur ? "Privacy ON" : "Privacy OFF"}
          </div>
        </div>
      </div>
    </div>
  );
}

const YTDL_SOURCES = [
  { id: "youtube", label: "YouTube", url: "https://youtube.com/watch?v=dQw4w9…" },
  { id: "vk", label: "VK Video", url: "https://vkvideo.ru/video-215849…" },
  { id: "dzen", label: "Dzen", url: "https://dzen.ru/video/watch/66a8…" },
] as const;

const YTDL_FORMATS = [
  { id: "4k", label: "4K · MKV", size: "118.4 MB" },
  { id: "1080p", label: "1080p · MP4", size: "42.8 MB" },
  { id: "audio", label: "Audio · M4A", size: "11.4 MB" },
] as const;

function YtdlDemo({ lang }: { lang: "ru" | "en" }) {
  const [sourceIdx, setSourceIdx] = useState(0);
  const [formatIdx, setFormatIdx] = useState(1);
  const [status, setStatus] = useState<"idle" | "running" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number>(0);

  useEffect(() => () => window.clearInterval(timerRef.current), []);

  const runSimulation = () => {
    window.clearInterval(timerRef.current);
    setStatus("running");
    setProgress(8);
    timerRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          window.clearInterval(timerRef.current);
          setStatus("done");
          return 100;
        }
        return Math.min(100, prev + 23);
      });
    }, 220);
  };

  const reset = () => {
    window.clearInterval(timerRef.current);
    setStatus("idle");
    setProgress(0);
  };

  const source = YTDL_SOURCES[sourceIdx];
  const format = YTDL_FORMATS[formatIdx];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {YTDL_SOURCES.map((src, idx) => (
            <button
              key={src.id}
              type="button"
              onClick={() => {
                setSourceIdx(idx);
                reset();
              }}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                sourceIdx === idx
                  ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              {src.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {YTDL_FORMATS.map((fmt, idx) => (
            <button
              key={fmt.id}
              type="button"
              onClick={() => {
                setFormatIdx(idx);
                reset();
              }}
              className={cn(
                "rounded-lg border px-2.5 py-1 font-mono-code text-[11px] font-semibold transition-colors cursor-pointer",
                formatIdx === idx
                  ? "border-[var(--accent-border)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              {fmt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <code className="truncate font-mono-code text-xs text-[var(--text-secondary)]">
            {source.url}
          </code>

          <div className="flex items-center gap-2">
            {status === "done" ? (
              <button
                type="button"
                onClick={reset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{lang === "en" ? "Reset" : "Сброс"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={status === "running"}
                onClick={runSimulation}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-opacity disabled:opacity-60 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {status === "running"
                    ? lang === "en"
                      ? "Muxing…"
                      : "Сборка…"
                    : lang === "en"
                      ? "Simulate"
                      : "Тест"}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between font-mono-code text-[11px] text-[var(--text-muted)]">
            <span>
              {status === "idle" &&
                (lang === "en"
                  ? `Ready · ${format.label}`
                  : `Готово · ${format.label}`)}
              {status === "running" &&
                (progress < 50
                  ? lang === "en"
                    ? "Resolving stream…"
                    : "Получение потока…"
                  : lang === "en"
                    ? "Muxing media…"
                    : "Сборка контейнера…")}
              {status === "done" &&
                (lang === "en"
                  ? `Complete · ${format.size}`
                  : `Готово · ${format.size}`)}
            </span>
            <span>{progress}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProjectDemo({ projectId }: { projectId: ProjectItem["id"] }) {
  const lang = useLang();
  const t = useT();

  if (projectId === "discord-plus") return null;

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-labelledby="demo-title"
        className="card-rim mb-12 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="demo-title"
              className="font-sans text-lg font-bold tracking-tight text-[var(--text-primary)]"
            >
              {t.projects.demoTitle}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
              {t.projects.demoSubtitle}
            </p>
          </div>
          <span className="rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
            INTERACTIVE
          </span>
        </div>

        {projectId === "youtube-plus" && <YouTubeDemo lang={lang} />}
        {projectId === "telegram-plus" && <TelegramDemo lang={lang} />}
        {projectId === "ytdl" && <YtdlDemo lang={lang} />}
      </section>
    </MotionConfig>
  );
}
