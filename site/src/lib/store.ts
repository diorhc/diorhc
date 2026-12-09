import { useEffect, useSyncExternalStore } from "react";
import { I18N_SCRIPT_ID, translations, type Lang, type Translations } from "@/data/i18n";
import { withBase } from "@/lib/utils";

export type Theme = "dark" | "light";

export interface ToastItem {
  id: number;
  message: string;
}

// ---------- Language Store ----------
// Each language has its own static page: "/" is Russian, "/en/" is English
// (same for projects/…). The URL alone decides the language; switching loads
// the other page, so canonical, title, meta and every line of text always
// match a page the server actually rendered.
let ssrLang: Lang = "ru";
let langInitialized = false;

function pageLang(): Lang {
  if (typeof document === "undefined") return ssrLang;
  return document.documentElement.lang === "en" ? "en" : "ru";
}

const currentLang: Lang = pageLang();

/** Server only: set the language the current page is rendered in. */
export function setSSRLang(lang: Lang) {
  ssrLang = lang;
}

/** Path of the home page for a language, e.g. "/diorhc/" or "/diorhc/en/". */
export function langPath(lang: Lang): string {
  return withBase(lang === "en" ? "en/" : "");
}

function normalizeLang(val: string | null | undefined): Lang | null {
  if (!val) return null;
  const base = val.trim().toLowerCase().split("-")[0];
  return base === "en" ? "en" : base === "ru" ? "ru" : null;
}

/** The other-language URL of this page, from its <link rel="alternate">. */
function alternatePath(lang: Lang): string | null {
  const link = document.querySelector<HTMLLinkElement>(
    `link[rel="alternate"][hreflang="${lang}"]`
  );
  return link ? new URL(link.href).pathname : null;
}

function goToLang(lang: Lang, replace = false) {
  const path = alternatePath(lang);
  if (!path) return;
  try {
    sessionStorage.setItem("vt_nav", "lang");
  } catch {
    /* ignore */
  }
  const target = path + window.location.hash;
  if (replace) window.location.replace(target);
  else window.location.assign(target);
}

// Old links with ?lang=en keep working: they forward to that language's page.
function initLangFromClient() {
  if (langInitialized || typeof window === "undefined") return;
  langInitialized = true;
  const paramLang = normalizeLang(
    new URLSearchParams(window.location.search).get("lang")
  );
  if (paramLang && paramLang !== currentLang) goToLang(paramLang, true);
}

/** Loads this page in the other language (the browser crossfades if it can). */
export function toggleLang() {
  if (typeof window === "undefined") return;
  goToLang(currentLang === "ru" ? "en" : "ru");
}

export function useLang(): Lang {
  useEffect(() => {
    initLangFromClient();
  }, []);
  // Fixed for the page's lifetime: the server value, then <html lang>.
  return typeof document === "undefined" ? ssrLang : currentLang;
}

// The client never bundles the dictionaries: the server inlines only this
// page's language as JSON (BaseLayout), and the browser parses it once.
// `import.meta.env.SSR` is a build-time constant, so the client build drops
// the `translations` import entirely.
let clientDict: Translations | null = null;

function dictFor(lang: Lang): Translations {
  if (import.meta.env.SSR) return translations[lang];
  if (!clientDict) {
    const el = document.getElementById(I18N_SCRIPT_ID);
    clientDict = JSON.parse(el?.textContent || "{}") as Translations;
  }
  return clientDict;
}

export function useT(): Translations {
  return dictFor(useLang());
}

type DocWithVT = Document & {
  startViewTransition?: (cb: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

// ---------- Theme Store ----------
let currentTheme: Theme = "dark";
const themeListeners = new Set<() => void>();
let themeInitialized = false;

function initThemeFromClient() {
  if (themeInitialized || typeof window === "undefined") return;
  themeInitialized = true;
  const attr = document.documentElement.getAttribute("data-theme");
  const resolved: Theme = attr === "light" ? "light" : "dark";
  if (resolved !== currentTheme) {
    currentTheme = resolved;
    themeListeners.forEach((cb) => cb());
  }
}

function applyThemeToDOM(theme: Theme, persist: boolean) {
  currentTheme = theme;
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "light" ? "#f4f5f6" : "#09090b");
    }
    if (persist) {
      try {
        localStorage.setItem("theme", theme);
      } catch {
        /* ignore */
      }
    }
  }
  themeListeners.forEach((cb) => cb());
}

export async function toggleTheme(anchorEl?: HTMLElement | null) {
  const next: Theme = currentTheme === "dark" ? "light" : "dark";
  if (typeof document === "undefined") return;

  const reduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    const x = ((rect.left + rect.width / 2) / window.innerWidth) * 100;
    const y = ((rect.top + rect.height / 2) / window.innerHeight) * 100;
    document.documentElement.style.setProperty("--ripple-x", `${x}%`);
    document.documentElement.style.setProperty("--ripple-y", `${y}%`);
  }

  const docWithVT = document as DocWithVT;

  if (docWithVT.startViewTransition && !reduced) {
    document.documentElement.classList.add("theme-ripple");
    const transition = docWithVT.startViewTransition(() => {
      applyThemeToDOM(next, true);
    });
    transition.ready.catch(() => {});
    try {
      await transition.finished;
    } finally {
      document.documentElement.classList.remove("theme-ripple");
    }
  } else {
    applyThemeToDOM(next, true);
  }
}

export function useTheme(): Theme {
  useEffect(() => {
    initThemeFromClient();
  }, []);
  return useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    () => currentTheme,
    () => "dark"
  );
}

// ---------- Toast Store ----------
let toastSeq = 0;
let toasts: ToastItem[] = [];
/** Stable server snapshot: a fresh [] per call makes React warn about loops. */
const NO_TOASTS: ToastItem[] = [];
const toastListeners = new Set<() => void>();

export function showToast(message: string) {
  if (!message) return;
  const id = ++toastSeq;
  toasts = [...toasts.slice(-2), { id, message }];
  toastListeners.forEach((cb) => cb());
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    toastListeners.forEach((cb) => cb());
  }, 2600);
}

export function useToasts(): ToastItem[] {
  return useSyncExternalStore(
    (cb) => {
      toastListeners.add(cb);
      return () => toastListeners.delete(cb);
    },
    () => toasts,
    () => NO_TOASTS
  );
}
