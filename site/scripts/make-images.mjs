// Generates the raster images the site links to but can't draw at runtime:
//   public/icons/  — PNG app icons (manifest, iOS home screen)
//   public/og/     — share cards, one per released project and language
//
//   node scripts/make-images.mjs
//
// Run it again after changing the favicon or a project's title, badge or
// summary (src/data/projects.ts), then commit the output. Text is drawn with
// the system's fonts (Segoe UI on Windows; any sans with Cyrillic elsewhere).

import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const pub = fileURLToPath(new URL("../public/", import.meta.url));
mkdirSync(pub + "icons", { recursive: true });
mkdirSync(pub + "og", { recursive: true });

// ---------- Icons ----------
// The favicon's mark on the dark tile. "Full bleed" fills the whole square:
// iOS and maskable Android icons are cut to their own shape by the system.
const MARK = `<g transform="translate(8 14.5) scale(0.0378)" stroke="#a3e635" stroke-width="46" fill="none">
  <path d="M139.4 42.5L583.4 44.5L355.4 314.5L121.4 316.5L351.4 285.5L517.4 70.5Z" />
  <path d="M266.1 0.0L0.0 336.8L336.9 1.0Z" />
  <path d="M845.7 45.4L621.7 47.9L395.2 313.4L833.7 310.4L462.7 287.9L622.2 77.9Z" />
</g>`;
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <rect x="2" y="2" width="44" height="44" rx="12" fill="#111114" stroke="#27272a" stroke-width="2" />${MARK}</svg>`;
const fullBleed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <rect width="48" height="48" fill="#111114" />
  <g transform="translate(4.8 4.8) scale(0.8)">${MARK}</g></svg>`;

const icon = (svg, size, file) =>
  sharp(Buffer.from(svg), { density: (72 * size) / 48 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(pub + "icons/" + file);

await Promise.all([
  icon(rounded, 192, "icon-192.png"),
  icon(rounded, 512, "icon-512.png"),
  icon(fullBleed, 512, "icon-maskable-512.png"),
  icon(fullBleed, 180, "apple-touch-icon.png"),
]);

// ---------- Share cards ----------
const projectsSrc = readFileSync(
  fileURLToPath(new URL("../src/data/projects.ts", import.meta.url)),
  "utf8"
);
// Load the data module without a TS toolchain: Node strips the types itself.
const { RELEASED_PROJECTS } = await import(
  "data:text/javascript;base64," +
    Buffer.from((await import("node:module")).stripTypeScriptTypes(projectsSrc)).toString(
      "base64"
    )
);

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Greedy word wrap by an average glyph width. */
function wrap(text, maxChars, maxLines) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars && line) {
      lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s,.:;—-]*\S*$/, "") + "…";
  }
  return lines;
}

const W = 1200;
const H = 630;
const SANS = "'Segoe UI', 'Inter', 'DejaVu Sans', Arial, sans-serif";
const MONO = "'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace";

async function card(project, lang) {
  const label = lang === "en" ? "PROJECT" : "ПРОЕКТ";
  const summary = wrap(project.summary[lang], 34, 5);
  const grid = Array.from({ length: 13 }, (_, i) => i * 100)
    .map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="${H}" />`)
    .concat(
      Array.from({ length: 7 }, (_, i) => i * 100).map(
        (y) => `<line x1="0" y1="${y}" x2="${W}" y2="${y}" />`
      )
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#09090b" />
  <g stroke="#ffffff" stroke-opacity="0.05" stroke-width="1">${grid}</g>
  <rect x="64" y="64" width="6" height="40" fill="#a3e635" />
  <text x="88" y="94" font-family="${MONO}" font-size="24" letter-spacing="4" fill="#a3e635">DIORHC // ${label}</text>
  <text x="64" y="210" font-family="${SANS}" font-weight="700" font-size="84" fill="#fafafa">${esc(project.title)}</text>
  <rect x="64" y="244" rx="18" width="${project.badge[lang].length * 15 + 40}" height="40" fill="#a3e635" />
  <text x="84" y="272" font-family="${SANS}" font-weight="600" font-size="22" fill="#09090b">${esc(project.badge[lang])}</text>
  ${summary
    .map(
      (l, i) =>
        `<text x="64" y="${352 + i * 42}" font-family="${SANS}" font-size="30" fill="#bdbdc7">${esc(l)}</text>`
    )
    .join("\n  ")}
  <text x="64" y="${H - 52}" font-family="${MONO}" font-size="22" fill="#9898a6">diorhc.github.io/diorhc</text>
</svg>`;

  // Right side: the project's still, or the memoji for projects without one.
  const art =
    project.media.kind === "image"
      ? await sharp(pub + project.media.dark)
          .resize(440, 440, { fit: "inside" })
          .toBuffer()
      : await sharp(pub + "models/memoji-poster-dark.webp")
          .resize(420, 420)
          .toBuffer();
  const meta = await sharp(art).metadata();

  const file = `og/${lang}-${project.id}.png`;
  await sharp(Buffer.from(svg))
    .composite([
      {
        input: art,
        left: Math.round(W - 64 - meta.width),
        top: Math.round((H - meta.height) / 2),
      },
    ])
    .png({ compressionLevel: 9, palette: true, quality: 90 })
    .toFile(pub + file);
  return file;
}

const files = [];
for (const p of RELEASED_PROJECTS) {
  for (const lang of ["ru", "en"]) files.push(await card(p, lang));
}
console.log("icons: 4, share cards:", files.join(", "));
