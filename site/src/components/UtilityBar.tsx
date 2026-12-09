import { useEffect, useRef } from "react";
import { Moon, Sun, Volume2, VolumeX } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  initSoundDelegation,
  playThemeShift,
  toggleSound,
  useSoundEnabled,
} from "@/lib/sound";
import { langPath, toggleLang, toggleTheme, useLang, useT, useTheme } from "@/lib/store";
import { cn } from "@/lib/utils";

export function UtilityBar({
  altHref,
}: {
  /** The other language's URL of this page (defaults to the other home). */
  altHref?: string;
} = {}) {
  const lang = useLang();
  const otherLang = lang === "ru" ? "en" : "ru";
  const theme = useTheme();
  const t = useT();
  const soundEnabled = useSoundEnabled();
  const themeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => initSoundDelegation(), []);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="cinema-chrome fixed right-4 top-4 z-40 flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--glass-bg)] p-1.5 shadow-[var(--shadow-sm)] backdrop-blur-xl sm:right-6 sm:top-5"
        role="toolbar"
        aria-label={t.ui.quickControls}
      >
        <button
          id="audioToggle"
          type="button"
          aria-pressed={soundEnabled}
          aria-label={soundEnabled ? t.ui.soundOn : t.ui.soundOff}
          title={soundEnabled ? t.ui.soundOn : t.ui.soundOff}
          onClick={() => toggleSound()}
          className={cn(
            "relative inline-flex h-9 w-9 items-center justify-center rounded-full border transition-all hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] active:scale-95 cursor-pointer",
            soundEnabled
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-transparent text-[var(--text-secondary)]"
          )}
        >
          {soundEnabled ? (
            <>
              <Volume2 className="h-4 w-4" />
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
              />
            </>
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
        </button>

        {/* A real link to the other language's page; with JS the click keeps
            the #section across the switch. */}
        <a
          id="langToggle"
          data-vt-type="lang"
          href={altHref ?? langPath(otherLang)}
          hrefLang={otherLang}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
              return;
            event.preventDefault();
            toggleLang();
          }}
          aria-label={t.ui.langToggle}
          title={t.ui.langToggle}
          className="inline-flex h-9 min-w-9 items-center justify-center rounded-full border border-transparent px-2.5 font-mono-code text-xs font-semibold tracking-wider text-[var(--text-primary)] transition-all hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] active:scale-95 cursor-pointer"
        >
          {lang.toUpperCase()}
        </a>

        <button
          id="themeToggle"
          ref={themeBtnRef}
          type="button"
          onClick={() => {
            playThemeShift(theme === "light");
            void toggleTheme(themeBtnRef.current);
          }}
          aria-label={t.ui.themeToggle}
          title={t.ui.themeToggle}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-transparent text-[var(--text-primary)] transition-all hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] active:scale-95 cursor-pointer"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={theme}
              initial={{ rotate: -45, scale: 0.7, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ rotate: 45, scale: 0.7, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center justify-center"
            >
              {theme === "dark" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4 text-[var(--accent)]" />
              )}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>
    </MotionConfig>
  );
}
