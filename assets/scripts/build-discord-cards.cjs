#!/usr/bin/env node
/**
 * Generates full-width README Bento cards for Discord + matching YTDL card dimensions:
 *   - desktop dark/light: 2000x570 (20px bottom transparent gutter)
 *   - mobile  dark/light: 2000x1400 (20px bottom transparent gutter)
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require(path.resolve(__dirname, "../../site/node_modules/sharp"));

const THEMES = {
  dark: {
    bg1: "#141417",
    bg2: "#09090b",
    stroke: "#27272a",
    innerStroke: "#27272a",
    title: "#fafafa",
    sub: "#a1a1aa",
    accent: "#a3e635",
    accentBg: "rgba(163, 230, 53, 0.14)",
    accentBorder: "rgba(163, 230, 53, 0.45)",
    chipBg: "#18181b",
    chipBorder: "#27272a",
    chipText: "#a1a1aa",
    artwork: path.resolve(__dirname, "../../site/public/projects/discord-dark.webp"),
  },
  light: {
    bg1: "#ffffff",
    bg2: "#f4f5f6",
    stroke: "#d4d4d8",
    innerStroke: "#e4e4e7",
    title: "#09090b",
    sub: "#52525b",
    accent: "#3f680c",
    accentBg: "rgba(63, 104, 12, 0.11)",
    accentBorder: "rgba(63, 104, 12, 0.36)",
    chipBg: "#f4f4f5",
    chipBorder: "#d4d4d8",
    chipText: "#52525b",
    artwork: path.resolve(__dirname, "../../site/public/projects/discord-light.webp"),
  },
};

function desktopBaseSvg(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="570" viewBox="0 0 2000 570">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="1996" height="546" rx="28" fill="url(#surface)" stroke="${t.stroke}" stroke-width="2"/>
  <text x="68" y="122" fill="${t.title}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="68" font-weight="700" letter-spacing="-1.5">Discord +</text>
  <g transform="translate(572 78) scale(1.65)" fill="none" stroke="${t.title}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17L17 7M7 7h10v10"/>
  </g>
  <text x="68" y="210" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="38" font-weight="400">Custom Discord client</text>
  <text x="68" y="260" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="38" font-weight="400">on Rust &amp; Tauri.</text>
  <rect x="68" y="424" width="124" height="52" rx="26" fill="${t.accentBg}" stroke="${t.accentBorder}" stroke-width="2"/>
  <circle cx="96" cy="450" r="5" fill="${t.accent}"/>
  <text x="114" y="458" fill="${t.accent}" font-family="Consolas, Menlo, monospace" font-size="22" font-weight="700" letter-spacing="1.8">SOON</text>
  <rect x="208" y="424" width="234" height="52" rx="26" fill="${t.chipBg}" stroke="${t.chipBorder}" stroke-width="2"/>
  <text x="325" y="458" text-anchor="middle" fill="${t.chipText}" font-family="Consolas, Menlo, monospace" font-size="21" font-weight="600">Rust · Tauri v2</text>
</svg>`;
}

function desktopOverlaySvg(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="570" viewBox="0 0 2000 570">
  <rect x="708" y="30" width="1256" height="490" rx="22" fill="none" stroke="${t.innerStroke}" stroke-width="2"/>
</svg>`;
}

function mobileBaseSvg(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1400" viewBox="0 0 2000 1400">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="1996" height="1376" rx="34" fill="url(#surface)" stroke="${t.stroke}" stroke-width="2.5"/>
  <text x="80" y="160" fill="${t.title}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="104" font-weight="700" letter-spacing="-2">Discord +</text>
  <rect x="615" y="96" width="190" height="72" rx="36" fill="${t.accentBg}" stroke="${t.accentBorder}" stroke-width="2.5"/>
  <circle cx="655" cy="132" r="7" fill="${t.accent}"/>
  <text x="678" y="142" fill="${t.accent}" font-family="Consolas, Menlo, monospace" font-size="30" font-weight="700" letter-spacing="2">SOON</text>
  <g transform="translate(1845 92) scale(2.8)" fill="none" stroke="${t.title}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17L17 7M7 7h10v10"/>
  </g>
  <text x="80" y="272" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="52" font-weight="400">Custom Discord client on Rust &amp; Tauri.</text>
</svg>`;
}

function mobileOverlaySvg(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1400" viewBox="0 0 2000 1400">
  <rect x="76" y="366" width="1848" height="946" rx="28" fill="none" stroke="${t.innerStroke}" stroke-width="2.5"/>
</svg>`;
}

async function roundMask(w, h, rx) {
  return Buffer.from(
    `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="${rx}" fill="#fff"/></svg>`
  );
}

async function buildTheme(name, t) {
  const outDir = path.resolve(__dirname, "../projects");
  await fs.mkdir(outDir, { recursive: true });

  // Desktop 2000x570
  const artDesk = await sharp(t.artwork)
    .resize(1256, 490, { fit: "cover", position: "center" })
    .composite([{ input: await roundMask(1256, 490, 22), blend: "dest-in" }])
    .png()
    .toBuffer();

  await sharp(Buffer.from(desktopBaseSvg(t)))
    .composite([
      { input: artDesk, left: 708, top: 30 },
      { input: Buffer.from(desktopOverlaySvg(t)), left: 0, top: 0 },
    ])
    .webp({ quality: 92 })
    .toFile(path.join(outDir, `discord-${name}.webp`));

  // Mobile 2000x1400
  const artMob = await sharp(t.artwork)
    .resize(1848, 946, { fit: "cover", position: "center" })
    .composite([{ input: await roundMask(1848, 946, 28), blend: "dest-in" }])
    .png()
    .toBuffer();

  await sharp(Buffer.from(mobileBaseSvg(t)))
    .composite([
      { input: artMob, left: 76, top: 366 },
      { input: Buffer.from(mobileOverlaySvg(t)), left: 0, top: 0 },
    ])
    .webp({ quality: 92 })
    .toFile(path.join(outDir, `discord-mobile-${name}.webp`));
}

async function main() {
  await buildTheme("dark", THEMES.dark);
  await buildTheme("light", THEMES.light);
  console.log("Generated Discord + README WebP cards in assets/projects/");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
