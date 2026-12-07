#!/usr/bin/env node
/**
 * Rebuilds all non-Discord WebP README cards (`memoji`, `ytdl`, `youtube`, `telegram`)
 * so every card shares the exact Titanium Graphite (#141417 -> #09090b) /
 * Titanium Light (#ffffff -> #f4f5f6) surfaces, strokes, and dimensions.
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require(path.resolve(__dirname, "../../site/node_modules/sharp"));
sharp.cache(false);

const THEMES = {
  dark: {
    bg1: "#141417",
    bg2: "#09090b",
    stroke: "#27272a",
    innerStroke: "#27272a",
    title: "#fafafa",
    sub: "#a1a1aa",
    accent: "#a3e635",
    chipBg: "#18181b",
    chipBorder: "#27272a",
    chipText: "#a1a1aa",
    stageBg: "#0c0c0f",
    stageGlow: "rgba(163, 230, 53, 0.10)",
    inputBg: "#111114",
    inputBorder: "#2e2e36",
    inputText: "#a1a1aa",
    inputIcon: "#a1a1aa",
  },
  light: {
    bg1: "#ffffff",
    bg2: "#f4f5f6",
    stroke: "#d4d4d8",
    innerStroke: "#e4e4e7",
    title: "#09090b",
    sub: "#52525b",
    accent: "#3f680c",
    chipBg: "#f4f4f5",
    chipBorder: "#d4d4d8",
    chipText: "#52525b",
    stageBg: "#0e0e11",
    stageGlow: "rgba(163, 230, 53, 0.08)",
    inputBg: "#141418",
    inputBorder: "#2e2e36",
    inputText: "#b4b4bd",
    inputIcon: "#a1a1aa",
  },
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

async function roundMask(w, h, rx) {
  return Buffer.from(
    `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="${rx}" fill="#fff"/></svg>`
  );
}

/**
 * Extracts crisp anti-aliased RGBA Memoji foreground from existing dark/light cards
 * via bilinear two-background difference matting, then composites onto new card surfaces.
 */
async function rebuildMemojiCards() {
  const brandDir = path.resolve(__dirname, "../brand");
  const darkMeta = await sharp(path.join(brandDir, "memoji-dark.webp"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const lightMeta = await sharp(path.join(brandDir, "memoji-light.webp"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const W = darkMeta.info.width; // 600
  const H = darkMeta.info.height; // 380
  const dBuf = darkMeta.data;
  const lBuf = lightMeta.data;

  const sampleAvg = (buf, cx, cy) => {
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const idx = ((cy + dy) * W + (cx + dx)) * 4;
        r += buf[idx];
        g += buf[idx + 1];
        b += buf[idx + 2];
        n++;
      }
    }
    return [r / n, g / n, b / n];
  };

  // Sample 4 clean interior corners well clear of border radius and hair
  const cX0 = 36,
    cY0 = 18,
    cX1 = 582,
    cY1 = 342;
  const bd00 = sampleAvg(dBuf, cX0, cY0);
  const bd10 = sampleAvg(dBuf, cX1, cY0);
  const bd01 = sampleAvg(dBuf, cX0, cY1);
  const bd11 = sampleAvg(dBuf, cX1, cY1);

  const bl00 = sampleAvg(lBuf, cX0, cY0);
  const bl10 = sampleAvg(lBuf, cX1, cY0);
  const bl01 = sampleAvg(lBuf, cX0, cY1);
  const bl11 = sampleAvg(lBuf, cX1, cY1);

  const bilerp = (c00, c10, c01, c11, tx, ty) => [
    (c00[0] * (1 - tx) + c10[0] * tx) * (1 - ty) +
      (c01[0] * (1 - tx) + c11[0] * tx) * ty,
    (c00[1] * (1 - tx) + c10[1] * tx) * (1 - ty) +
      (c01[1] * (1 - tx) + c11[1] * tx) * ty,
    (c00[2] * (1 - tx) + c10[2] * tx) * (1 - ty) +
      (c01[2] * (1 - tx) + c11[2] * tx) * ty,
  ];

  const fgRaw = Buffer.alloc(W * H * 4);

  for (let y = 0; y < H; y++) {
    const ty = clamp((y - cY0) / (cY1 - cY0), 0, 1);
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      // Outside interior (border & outer transparent margin) stays transparent
      if (x < 28 || x >= 592 || y < 8 || y >= 352) continue;

      const tx = clamp((x - cX0) / (cX1 - cX0), 0, 1);
      const bd = bilerp(bd00, bd10, bd01, bd11, tx, ty);
      const bl = bilerp(bl00, bl10, bl01, bl11, tx, ty);

      const dr = dBuf[idx],
        dg = dBuf[idx + 1],
        db = dBuf[idx + 2];
      const lr = lBuf[idx],
        lg = lBuf[idx + 1],
        lb = lBuf[idx + 2];

      const num =
        (lr - dr) * (bl[0] - bd[0]) +
        (lg - dg) * (bl[1] - bd[1]) +
        (lb - db) * (bl[2] - bd[2]);
      const den =
        (bl[0] - bd[0]) ** 2 + (bl[1] - bd[1]) ** 2 + (bl[2] - bd[2]) ** 2;

      let alpha = 1 - num / Math.max(den, 1);
      alpha = clamp(alpha, 0, 1);

      // Clean WebP quantization dust near background while keeping hair AA soft
      if (alpha < 0.03) continue;
      if (alpha > 0.98) alpha = 1;

      const invA = 1 / alpha;
      const fd = [
        (dr - (1 - alpha) * bd[0]) * invA,
        (dg - (1 - alpha) * bd[1]) * invA,
        (db - (1 - alpha) * bd[2]) * invA,
      ];
      const fl = [
        (lr - (1 - alpha) * bl[0]) * invA,
        (lg - (1 - alpha) * bl[1]) * invA,
        (lb - (1 - alpha) * bl[2]) * invA,
      ];

      fgRaw[idx] = Math.round(clamp((fd[0] + fl[0]) * 0.5, 0, 255));
      fgRaw[idx + 1] = Math.round(clamp((fd[1] + fl[1]) * 0.5, 0, 255));
      fgRaw[idx + 2] = Math.round(clamp((fd[2] + fl[2]) * 0.5, 0, 255));
      fgRaw[idx + 3] = Math.round(alpha * 255);
    }
  }

  const fgPng = await sharp(fgRaw, {
    raw: { width: W, height: H, channels: 4 },
  })
    .png()
    .toBuffer();

  for (const [name, t] of Object.entries(THEMES)) {
    const cardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
    <clipPath id="card"><rect x="21" y="1" width="578" height="358" rx="26"/></clipPath>
  </defs>
  <g clip-path="url(#card)">
    <rect x="20" y="0" width="580" height="360" fill="url(#surface)"/>
  </g>
  <rect x="21" y="1" width="578" height="358" rx="26" fill="none" stroke="${t.stroke}" stroke-width="1.4" stroke-opacity=".95"/>
</svg>`;

    const outBuf = await sharp(Buffer.from(cardSvg))
      .composite([{ input: fgPng, left: 0, top: 0 }])
      .webp({ quality: 94 })
      .toBuffer();
    await fs.writeFile(path.join(brandDir, `memoji-${name}.webp`), outBuf);
  }
}

function ytdlDesktopSvg(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="570" viewBox="0 0 2000 570">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
    <radialGradient id="limeGlow" cx="72%" cy="15%" r="75%">
      <stop stop-color="${t.stageGlow}"/>
      <stop offset="1" stop-color="rgba(0,0,0,0)"/>
    </radialGradient>
    <clipPath id="stageClip"><rect x="708" y="30" width="1256" height="490" rx="22"/></clipPath>
  </defs>
  <rect x="2" y="2" width="1996" height="546" rx="28" fill="url(#surface)" stroke="${t.stroke}" stroke-width="2"/>
  <text x="68" y="122" fill="${t.title}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="68" font-weight="700" letter-spacing="-1.5">YTDL</text>
  <g transform="translate(572 78) scale(1.65)" fill="none" stroke="${t.title}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17L17 7M7 7h10v10"/>
  </g>
  <text x="68" y="210" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="38" font-weight="400">Video downloads,</text>
  <text x="68" y="260" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="38" font-weight="400">kept simple.</text>
  <rect x="68" y="424" width="184" height="52" rx="26" fill="${t.chipBg}" stroke="${t.chipBorder}" stroke-width="2"/>
  <text x="160" y="458" text-anchor="middle" fill="${t.chipText}" font-family="Consolas, Menlo, monospace" font-size="21" font-weight="600">Rust · CLI</text>

  <!-- Right UI Mockup Stage -->
  <g clip-path="url(#stageClip)">
    <rect x="708" y="30" width="1256" height="490" fill="${t.stageBg}"/>
    <rect x="708" y="30" width="1256" height="490" fill="url(#limeGlow)"/>
    <rect x="854" y="220" width="964" height="110" rx="55" fill="${t.inputBg}" stroke="${t.inputBorder}" stroke-width="2.2"/>
    <text x="904" y="287" fill="${t.inputText}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="33" font-weight="400">Enter video URL (VK, Yandex, Dzen...)</text>
    <rect x="1484" y="253" width="3" height="44" rx="1.5" fill="#a3e635"/>
    <g transform="translate(1674 256) scale(1.55)" fill="none" stroke="${t.inputIcon}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </g>
    <g transform="translate(1748 256) scale(1.55)" fill="none" stroke="#fafafa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="m9 18 6-6-6-6"/>
    </g>
  </g>
  <rect x="708" y="30" width="1256" height="490" rx="22" fill="none" stroke="${t.innerStroke}" stroke-width="2"/>
</svg>`;
}

function ytdlMobileSvg(t) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1400" viewBox="0 0 2000 1400">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
    <radialGradient id="limeGlow" cx="72%" cy="15%" r="75%">
      <stop stop-color="${t.stageGlow}"/>
      <stop offset="1" stop-color="rgba(0,0,0,0)"/>
    </radialGradient>
    <clipPath id="stageClip"><rect x="76" y="366" width="1848" height="946" rx="28"/></clipPath>
  </defs>
  <rect x="2" y="2" width="1996" height="1376" rx="34" fill="url(#surface)" stroke="${t.stroke}" stroke-width="2.5"/>
  <text x="80" y="160" fill="${t.title}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="104" font-weight="700" letter-spacing="-2">YTDL</text>
  <g transform="translate(1845 92) scale(2.8)" fill="none" stroke="${t.title}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17L17 7M7 7h10v10"/>
  </g>
  <text x="80" y="272" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="52" font-weight="400">Video downloads, kept simple.</text>

  <g clip-path="url(#stageClip)">
    <rect x="76" y="366" width="1848" height="946" fill="${t.stageBg}"/>
    <rect x="76" y="366" width="1848" height="946" fill="url(#limeGlow)"/>
    <rect x="236" y="758" width="1528" height="162" rx="81" fill="${t.inputBg}" stroke="${t.inputBorder}" stroke-width="3"/>
    <text x="314" y="857" fill="${t.inputText}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="48" font-weight="400">Enter video URL (VK, Yandex, Dzen...)</text>
    <rect x="1156" y="807" width="4" height="64" rx="2" fill="#a3e635"/>
    <g transform="translate(1494 812) scale(2.2)" fill="none" stroke="${t.inputIcon}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </g>
    <g transform="translate(1604 812) scale(2.2)" fill="none" stroke="#fafafa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="m9 18 6-6-6-6"/>
    </g>
  </g>
  <rect x="76" y="366" width="1848" height="946" rx="28" fill="none" stroke="${t.innerStroke}" stroke-width="2.5"/>
</svg>`;
}

async function rebuildYtdlCards() {
  const outDir = path.resolve(__dirname, "../projects");
  for (const [name, t] of Object.entries(THEMES)) {
    await sharp(Buffer.from(ytdlDesktopSvg(t)))
      .webp({ quality: 92 })
      .toFile(path.join(outDir, `ytdl-${name}.webp`));

    await sharp(Buffer.from(ytdlMobileSvg(t)))
      .webp({ quality: 92 })
      .toFile(path.join(outDir, `ytdl-mobile-${name}.webp`));
  }
}

async function buildHalfProjectCard({
  outName,
  cardX,
  title,
  subDesktop,
  subMobileLines,
  artFile,
  t,
}) {
  const outDir = path.resolve(__dirname, "../projects");
  const artPath = path.resolve(__dirname, "../../site/public/projects", artFile);

  // Desktop 1000x660 (card w=988, h=638 at y=1, bottom gutter 20px, side gutter 10px)
  const artX = cardX + 38;
  const artY = 216;
  const artW = 912;
  const artH = 384; // 912/384 = 2.375:1 exact match for 960x404

  const deskBaseSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="660" viewBox="0 0 1000 660">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
  </defs>
  <rect x="${cardX}" y="1" width="988" height="638" rx="26" fill="url(#surface)" stroke="${t.stroke}" stroke-width="2"/>
  <text x="${cardX + 44}" y="106" fill="${t.title}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="60" font-weight="700" letter-spacing="-1.2">${title}</text>
  <g transform="translate(${cardX + 894} 66) scale(1.5)" fill="none" stroke="${t.title}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17L17 7M7 7h10v10"/>
  </g>
  <text x="${cardX + 44}" y="168" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="33" font-weight="400">${subDesktop}</text>
</svg>`;

  const deskOverlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="660" viewBox="0 0 1000 660">
  <rect x="${artX}" y="${artY}" width="${artW}" height="${artH}" rx="20" fill="none" stroke="${t.innerStroke}" stroke-width="1.8"/>
</svg>`;

  const deskArt = await sharp(artPath)
    .resize(artW, artH, { fit: "cover", position: "center" })
    .composite([{ input: await roundMask(artW, artH, 20), blend: "dest-in" }])
    .png()
    .toBuffer();

  await sharp(Buffer.from(deskBaseSvg))
    .composite([
      { input: deskArt, left: artX, top: artY },
      { input: Buffer.from(deskOverlaySvg), left: 0, top: 0 },
    ])
    .webp({ quality: 92 })
    .toFile(path.join(outDir, `${outName}.webp`));

  // Mobile 1000x868 (card w=988, h=846 at y=1, bottom gutter 20px, side gutter 10px)
  const mArtX = cardX + 38;
  const mArtY = 414;
  const mArtW = 912;
  const mArtH = 396;

  const mobBaseSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="868" viewBox="0 0 1000 868">
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${t.bg1}"/>
      <stop offset="1" stop-color="${t.bg2}"/>
    </linearGradient>
  </defs>
  <rect x="${cardX}" y="1" width="988" height="846" rx="28" fill="url(#surface)" stroke="${t.stroke}" stroke-width="2"/>
  <text x="${cardX + 46}" y="146" fill="${t.title}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="88" font-weight="700" letter-spacing="-1.8">${title}</text>
  <g transform="translate(${cardX + 860} 82) scale(2.4)" fill="none" stroke="${t.title}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 17L17 7M7 7h10v10"/>
  </g>
  <text x="${cardX + 46}" y="256" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="52" font-weight="400">${subMobileLines[0]}</text>
  <text x="${cardX + 46}" y="324" fill="${t.sub}" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="52" font-weight="400">${subMobileLines[1]}</text>
</svg>`;

  const mobOverlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="868" viewBox="0 0 1000 868">
  <rect x="${mArtX}" y="${mArtY}" width="${mArtW}" height="${mArtH}" rx="22" fill="none" stroke="${t.innerStroke}" stroke-width="2"/>
</svg>`;

  const mobArt = await sharp(artPath)
    .resize(mArtW, mArtH, { fit: "cover", position: "center" })
    .composite([{ input: await roundMask(mArtW, mArtH, 22), blend: "dest-in" }])
    .png()
    .toBuffer();

  const mobName = outName.replace(/-(dark|light)$/, "-mobile-$1");
  await sharp(Buffer.from(mobBaseSvg))
    .composite([
      { input: mobArt, left: mArtX, top: mArtY },
      { input: Buffer.from(mobOverlaySvg), left: 0, top: 0 },
    ])
    .webp({ quality: 92 })
    .toFile(path.join(outDir, `${mobName}.webp`));
}

async function rebuildSplitProjectCards() {
  for (const [name, t] of Object.entries(THEMES)) {
    await buildHalfProjectCard({
      outName: `youtube-${name}`,
      cardX: 1,
      title: "YouTube +",
      subDesktop: "A better YouTube experience.",
      subMobileLines: ["A better YouTube", "experience."],
      artFile: `youtube-${name}.webp`,
      t,
    });
    await buildHalfProjectCard({
      outName: `telegram-${name}`,
      cardX: 11,
      title: "Telegram +",
      subDesktop: "Extra tools for Telegram Web.",
      subMobileLines: ["Extra tools for", "Telegram Web."],
      artFile: `telegram-${name}.webp`,
      t,
    });
  }
}

async function main() {
  await rebuildMemojiCards();
  await rebuildYtdlCards();
  await rebuildSplitProjectCards();
  console.log("Rebuilt all Memoji, YTDL, YouTube +, and Telegram + README WebP cards.");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
