// Size budget for the built site: fails (exit 1) when dist/ grows past it, so
// a heavy import or an unoptimized asset is caught in CI instead of in the field.
//
//   npm run build && npm run budget
//
// Sizes are gzip (what GitHub Pages sends) unless marked "raw". Limits leave
// ~10% headroom over the current build; raise one on purpose, in review.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const KB = 1024;

const BUDGET = {
  jsTotal: 440 * KB, // every JS chunk together
  jsChunk: 105 * KB, // the largest single chunk (three.core today)
  cssTotal: 16 * KB,
  htmlPage: 45 * KB, // any one HTML page
  fontsRaw: 160 * KB, // woff2 is already compressed
  memojiRaw: 110 * KB, // models/memoji.bin
};

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
  );
}

const files = walk(dist);
const gz = (f) => gzipSync(readFileSync(f), { level: 9 }).length;
const raw = (f) => statSync(f).size;
const rel = (f) => relative(dist, f).replace(/\\/g, "/");
const fmt = (n) => `${(n / KB).toFixed(1)} KB`;

const js = files.filter((f) => f.endsWith(".js") && rel(f).startsWith("_astro/"));
const css = files.filter((f) => f.endsWith(".css"));
const html = files.filter((f) => f.endsWith(".html"));
const fonts = files.filter((f) => f.endsWith(".woff2"));

const jsSizes = js.map((f) => [rel(f), gz(f)]).sort((a, b) => b[1] - a[1]);
const htmlSizes = html.map((f) => [rel(f), gz(f)]).sort((a, b) => b[1] - a[1]);

const checks = [
  ["JS total (gzip)", jsSizes.reduce((a, [, s]) => a + s, 0), BUDGET.jsTotal],
  [`Largest JS chunk: ${jsSizes[0]?.[0]}`, jsSizes[0]?.[1] ?? 0, BUDGET.jsChunk],
  ["CSS total (gzip)", css.reduce((a, f) => a + gz(f), 0), BUDGET.cssTotal],
  [`Largest HTML page: ${htmlSizes[0]?.[0]}`, htmlSizes[0]?.[1] ?? 0, BUDGET.htmlPage],
  ["Fonts (raw)", fonts.reduce((a, f) => a + raw(f), 0), BUDGET.fontsRaw],
  ["models/memoji.bin (raw)", raw(join(dist, "models/memoji.bin")), BUDGET.memojiRaw],
];

let failed = 0;
for (const [name, size, limit] of checks) {
  const ok = size <= limit;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}: ${fmt(size)} / ${fmt(limit)}`);
}
if (failed) {
  console.log("\nLargest JS chunks (gzip):");
  for (const [f, s] of jsSizes.slice(0, 8)) console.log(`  ${fmt(s).padStart(9)}  ${f}`);
  console.error(`\n${failed} budget(s) exceeded.`);
  process.exit(1);
}
