import { type PointerEvent, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { BrandIcon } from "@/components/ui/brand-icon";
import { SectionLabel } from "@/components/ui/section-label";
import { CONTACTS } from "@/data/contacts";
import { playConfirmChime } from "@/lib/sound";
import { showToast, useLang, useT } from "@/lib/store";
import { copyToClipboard } from "@/lib/utils";
import { setWorldAccentShift, triggerWorldImpulse } from "@/lib/worldBridge";
import { ScatterReady } from "@/components/ui/scatter-ready";

const CONTACT_ACCENT_SHIFTS = [0.2, 0.78, -0.55, 0.5] as const;

export function ContactHeader() {
  const t = useT();
  return (
    <div data-scatter-group="" className="mb-8">
      <ScatterReady />
      <div data-scatter="up" data-scatter-order="0">
        <SectionLabel id="contact-title" text={t.contact.eyebrow} />
      </div>
      <h3
        data-scatter="up"
        data-scatter-order="1"
        className="font-sans text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl"
      >
        {t.contact.title}
      </h3>
    </div>
  );
}

export function ContactLinksAndFooter() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const t = useT();
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const timerRef = useRef<number>(0);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      setWorldAccentShift(0);
    },
    []
  );

  const handleCopy = async (name: string, handle: string) => {
    const ok = await copyToClipboard(handle);
    if (!ok) return;
    playConfirmChime();
    setCopiedName(name);
    showToast(`${t.ui.copiedToast}: ${handle}`);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedName(null), 1600);
  };

  const handleRowEnter = (idx: number, e: PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion) return;
    setWorldAccentShift(CONTACT_ACCENT_SHIFTS[idx] ?? 0);
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((rect.left + rect.width / 2) / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ny = -(
      ((rect.top + rect.height / 2) / Math.max(window.innerHeight, 1)) * 2 -
      1
    );
    triggerWorldImpulse(nx, ny, 0.5);
  };

  const handleRowLeave = () => {
    if (prefersReducedMotion) return;
    setWorldAccentShift(0);
  };

  return (
    <MotionConfig reducedMotion="user">
      <ScatterReady />
      <div data-scatter-group="" className="mt-16">
        <div
          data-scatter="up"
          data-scatter-order="0"
          className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3"
        >
          <p className="font-mono-code text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">
            {t.contact.connectTitle}
          </p>
          <span className="font-mono-code text-[11px] tabular-nums text-[var(--text-muted)]">
            {String(CONTACTS.length).padStart(2, "0")}
          </span>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
          {CONTACTS.map((item, idx) => {
            const isCopied = copiedName === item.name;
            return (
              <div
                key={item.name}
                data-sound-group=""
                data-scatter={idx % 2 === 0 ? "left" : "right"}
                data-scatter-order={idx + 1}
                onPointerEnter={(e) => handleRowEnter(idx, e)}
                onPointerLeave={handleRowLeave}
                className="group relative overflow-hidden"
              >
                {/* Full-row electric-lime wipe inversion */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 origin-bottom scale-y-0 bg-[var(--accent)] transition-transform duration-300 ease-out group-hover:scale-y-100 group-focus-within:scale-y-100"
                />

                <div className="relative z-10 flex items-center justify-between gap-3 px-2 py-5 transition-colors duration-200 sm:gap-5 sm:px-5 sm:py-7">
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-6"
                  >
                    <span className="font-mono-code text-xs tabular-nums text-[var(--text-muted)] transition-colors group-hover:text-[var(--accent-fg)]/75 group-focus-within:text-[var(--accent-fg)]/75">
                      {String(idx + 1).padStart(2, "0")}
                    </span>

                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-[var(--accent)] transition-colors group-hover:border-[var(--accent-fg)]/25 group-hover:bg-[var(--accent-fg)]/12 group-hover:text-[var(--accent-fg)] group-focus-within:border-[var(--accent-fg)]/25 group-focus-within:bg-[var(--accent-fg)]/12 group-focus-within:text-[var(--accent-fg)] sm:h-12 sm:w-12">
                      <BrandIcon icon={item.icon} className="h-5 w-5 sm:h-6 sm:w-6" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="font-display truncate text-2xl font-bold uppercase tracking-[-0.03em] text-[var(--text-primary)] transition-all duration-300 group-hover:translate-x-2 group-hover:text-[var(--accent-fg)] group-focus-within:translate-x-2 group-focus-within:text-[var(--accent-fg)] sm:text-4xl lg:text-5xl">
                        {item.name}
                      </div>
                      <div className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--text-secondary)] transition-colors group-hover:text-[var(--accent-fg)]/80 group-focus-within:text-[var(--accent-fg)]/80 md:hidden">
                        {item.handle}
                      </div>
                    </div>
                  </a>

                  <div className="flex shrink-0 items-center gap-2.5 sm:gap-5">
                    <span className="hidden font-mono-code text-xs text-[var(--text-secondary)] transition-colors group-hover:text-[var(--accent-fg)]/85 group-focus-within:text-[var(--accent-fg)]/85 sm:text-sm md:inline-block">
                      {item.handle}
                    </span>

                    <button
                      type="button"
                      onClick={() => void handleCopy(item.name, item.handle)}
                      aria-label={`${t.ui.copyHandle} ${item.name} (${item.handle})`}
                      title={t.ui.copyHandle}
                      className="relative z-10 inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-border)] active:scale-95 group-hover:border-[var(--accent-fg)]/30 group-hover:bg-[var(--accent-fg)]/15 group-hover:text-[var(--accent-fg)] group-focus-within:border-[var(--accent-fg)]/30 group-focus-within:bg-[var(--accent-fg)]/15 group-focus-within:text-[var(--accent-fg)] sm:h-10 sm:w-10"
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span
                          key={isCopied ? "check" : "copy"}
                          initial={{ opacity: 0, scale: 0.7 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.7 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex"
                        >
                          {isCopied ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </motion.span>
                      </AnimatePresence>
                    </button>

                    <ArrowUpRight
                      className="h-5 w-5 shrink-0 text-[var(--text-muted)] transition-transform duration-300 group-hover:translate-x-1 group-hover:-translate-y-1 group-hover:text-[var(--accent-fg)] group-focus-within:translate-x-1 group-focus-within:-translate-y-1 group-focus-within:text-[var(--accent-fg)] sm:h-7 sm:w-7"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </MotionConfig>
  );
}

/** Page footer: who, when it was last built, and where the source lives. */
export function SiteFooter({ builtAt }: { builtAt: string }) {
  const t = useT();
  const lang = useLang();
  const date = new Date(builtAt);
  // Fixed time zone: the server (UTC build) and the visitor's browser must
  // print the same day, or React throws a hydration mismatch (#418).
  const updated = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);

  return (
    // pb-36 on phones clears the dock and the floating back-to-top button.
    <footer className="relative z-10 border-t border-[var(--border-subtle)] pb-36 pt-6 lg:pb-8">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col items-center gap-2 px-5 text-center font-mono-code text-[11px] text-[var(--text-muted)] sm:flex-row sm:justify-between sm:px-7 sm:text-left">
        <p>
          © {date.getUTCFullYear()} Dior E (diorhc) · {t.contact.footer}
        </p>
        <p className="flex items-center gap-3">
          <span>
            {t.contact.footerUpdated}: <time dateTime={builtAt}>{updated}</time>
          </span>
          <a
            href="https://github.com/diorhc/diorhc"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--accent)] hover:decoration-[var(--accent)]"
          >
            {t.contact.footerSource}
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </a>
        </p>
      </div>
    </footer>
  );
}
