export type StackGroupId = "scripts" | "desktop" | "web";

export type StackProjectId =
  | "all"
  | "youtube-plus"
  | "telegram-plus"
  | "ytdl"
  | "discord-plus"
  | "portfolio";

export type StackIconId =
  | "js"
  | "html"
  | "css"
  | "rust"
  | "tauri"
  | "python"
  | "ts"
  | "react"
  | "astro"
  | "tailwind"
  | "three"
  | "cloudflare"
  | "actions";

export interface StackTool {
  id: string;
  name: string;
  group: StackGroupId;
  icon: StackIconId;
  role: {
    ru: string;
    en: string;
  };
  projects: Exclude<StackProjectId, "all">[];
}

export const STACK_GROUPS: readonly StackGroupId[] = ["scripts", "desktop", "web"];

export const STACK_PROJECT_FILTERS: readonly StackProjectId[] = [
  "all",
  "youtube-plus",
  "telegram-plus",
  "ytdl",
  "discord-plus",
  "portfolio",
];

export const STACK_TOOLS: StackTool[] = [
  {
    id: "javascript",
    name: "JavaScript",
    group: "scripts",
    icon: "js",
    role: {
      ru: "DOM, хоткеи, userscripts",
      en: "DOM, hotkeys, userscripts",
    },
    projects: ["youtube-plus", "telegram-plus"],
  },
  {
    id: "html",
    name: "HTML5",
    group: "scripts",
    icon: "html",
    role: {
      ru: "Инжекция UI и панели",
      en: "UI injection & panels",
    },
    projects: ["youtube-plus", "telegram-plus", "portfolio"],
  },
  {
    id: "css",
    name: "CSS & Themes",
    group: "scripts",
    icon: "css",
    role: {
      ru: "Адаптивные скины и стили",
      en: "Adaptive skins & layout",
    },
    projects: ["youtube-plus", "telegram-plus", "portfolio"],
  },
  {
    id: "rust",
    name: "Rust",
    group: "desktop",
    icon: "rust",
    role: {
      ru: "Нативное ядро и CLI",
      en: "Native core & CLI",
    },
    projects: ["ytdl", "discord-plus"],
  },
  {
    id: "tauri",
    name: "Tauri",
    group: "desktop",
    icon: "tauri",
    role: {
      ru: "Лёгкая десктоп-оболочка",
      en: "Lightweight desktop shell",
    },
    projects: ["discord-plus"],
  },
  {
    id: "python",
    name: "Python",
    group: "desktop",
    icon: "python",
    role: {
      ru: "Автоматизация и медиа-утилиты",
      en: "Automation & media tooling",
    },
    projects: ["ytdl"],
  },
  {
    id: "typescript",
    name: "TypeScript",
    group: "web",
    icon: "ts",
    role: {
      ru: "Типизированный UI и Workers",
      en: "Typed UI & Workers",
    },
    projects: ["portfolio", "discord-plus"],
  },
  {
    id: "react",
    name: "React",
    group: "web",
    icon: "react",
    role: {
      ru: "Интерактивные острова",
      en: "Interactive UI islands",
    },
    projects: ["portfolio", "discord-plus"],
  },
  {
    id: "astro",
    name: "Astro",
    group: "web",
    icon: "astro",
    role: {
      ru: "Статика, i18n и SEO",
      en: "Static output, i18n & SEO",
    },
    projects: ["portfolio"],
  },
  {
    id: "tailwind",
    name: "Tailwind v4",
    group: "web",
    icon: "tailwind",
    role: {
      ru: "Токены и дизайн-система",
      en: "Design tokens & layout",
    },
    projects: ["portfolio"],
  },
  {
    id: "three",
    name: "Three.js",
    group: "web",
    icon: "three",
    role: {
      ru: "3D-мемоджи и воксели",
      en: "3D memoji & voxel board",
    },
    projects: ["portfolio"],
  },
  {
    id: "cloudflare",
    name: "Cloudflare Workers",
    group: "web",
    icon: "cloudflare",
    role: {
      ru: "Edge API и KV-хранилище",
      en: "Edge API & KV storage",
    },
    projects: ["portfolio"],
  },
  {
    id: "actions",
    name: "GitHub Actions",
    group: "web",
    icon: "actions",
    role: {
      ru: "Релизы и автодеплой",
      en: "Releases & CI deploy",
    },
    projects: ["youtube-plus", "telegram-plus", "ytdl", "portfolio"],
  },
];
