// Particle targets for the project slides: each project icon is drawn on a
// small canvas and sampled into 2D points the particle shader morphs into.

/** Official Discord Clyde SVG path (viewBox 127.14 x 96.36). */
const DISCORD_CLYDE_PATH =
  "M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z";

function drawPlusGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  arm = 58,
  thick = 18
): void {
  const halfA = arm / 2;
  const halfT = thick / 2;
  ctx.fillStyle = "#00ff00";
  ctx.beginPath();
  ctx.roundRect(cx - halfA, cy - halfT, arm, thick, 3);
  ctx.roundRect(cx - halfT, cy - halfA, thick, arm, 3);
  ctx.fill();
}

function sampleProjectIconParticles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  count: number,
  pRand: Float32Array
): Float32Array {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);
  draw(ctx);
  ctx.restore();

  const img = ctx.getImageData(0, 0, w, h).data;
  const isRed = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const o = (y * w + x) * 4;
    return img[o] > 140 && img[o + 1] < 70 && img[o + 3] > 110;
  };
  const isGreen = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const o = (y * w + x) * 4;
    return img[o + 1] > 140 && img[o] < 70 && img[o + 3] > 110;
  };

  const emblemEdge: number[] = [];
  const emblemFill: number[] = [];
  const accentEdge: number[] = [];
  const accentFill: number[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const wx = (x / (w - 1) - 0.5) * 4.25;
      const wy = -(y / (h - 1) - 0.5) * 2.55;
      if (isRed(x, y)) {
        const edge =
          !isRed(x - 1, y) ||
          !isRed(x + 1, y) ||
          !isRed(x, y - 1) ||
          !isRed(x, y + 1) ||
          !isRed(x - 2, y) ||
          !isRed(x + 2, y) ||
          !isRed(x, y - 2) ||
          !isRed(x, y + 2);
        if (edge) emblemEdge.push(wx, wy);
        else emblemFill.push(wx, wy);
      } else if (isGreen(x, y)) {
        const edge =
          !isGreen(x - 1, y) ||
          !isGreen(x + 1, y) ||
          !isGreen(x, y - 1) ||
          !isGreen(x, y + 1);
        if (edge) accentEdge.push(wx, wy);
        else accentFill.push(wx, wy);
      }
    }
  }

  const pick = (pool: number[], u: number): [number, number] => {
    if (pool.length < 2) return [0, 0];
    const n = pool.length / 2;
    const k = Math.min(Math.floor(u * n), n - 1) * 2;
    return [pool[k], pool[k + 1]];
  };

  const ePool = emblemEdge.length > 0 ? emblemEdge : emblemFill;
  const fPool = emblemFill.length > 0 ? emblemFill : emblemEdge;
  const aePool = accentEdge.length > 0 ? accentEdge : accentFill;
  const afPool = accentFill.length > 0 ? accentFill : accentEdge;

  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const r1 = pRand[i * 4];
    const r2 = pRand[i * 4 + 1];
    const r3 = pRand[i * 4 + 2];
    const r4 = pRand[i * 4 + 3];
    const u = (r1 + r3 * 0.618034) % 1;

    let pt: [number, number];
    if (r4 < 0.78) {
      pt = r4 < 0.45 ? pick(ePool, u) : pick(fPool, u);
    } else {
      pt = r4 < 0.88 ? pick(aePool, u) : pick(afPool, u);
    }
    out[i * 2] = pt[0] + (r2 - 0.5) * 0.014;
    out[i * 2 + 1] = pt[1] + (r3 - 0.5) * 0.014;
  }
  return out;
}

export function buildProjectIconAttributes(
  count: number,
  pRand: Float32Array
): { pProj01: Float32Array; pProj23: Float32Array } {
  const W = 300;
  const H = 180;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  const pProj01 = new Float32Array(count * 4);
  const pProj23 = new Float32Array(count * 4);
  if (!ctx) return { pProj01, pProj23 };

  const yt = sampleProjectIconParticles(
    ctx,
    W,
    H,
    (c) => {
      c.fillStyle = "#ff0000";
      c.beginPath();
      c.roundRect(42, 38, 146, 104, 26);
      c.fill();
      c.globalCompositeOperation = "destination-out";
      c.beginPath();
      c.moveTo(98, 65);
      c.lineTo(98, 115);
      c.lineTo(143, 90);
      c.closePath();
      c.fill();
      c.globalCompositeOperation = "source-over";
      drawPlusGlyph(c, 232, 90);
    },
    count,
    pRand
  );

  const tg = sampleProjectIconParticles(
    ctx,
    W,
    H,
    (c) => {
      c.fillStyle = "#ff0000";
      c.beginPath();
      c.moveTo(180, 38);
      c.lineTo(42, 86);
      c.lineTo(90, 104);
      c.lineTo(96, 138);
      c.lineTo(117, 114);
      c.lineTo(150, 140);
      c.closePath();
      c.fill();
      c.globalCompositeOperation = "destination-out";
      c.strokeStyle = "#000000";
      c.lineWidth = 5.5;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(174, 42);
      c.lineTo(95, 102);
      c.stroke();
      c.globalCompositeOperation = "source-over";
      drawPlusGlyph(c, 232, 90);
    },
    count,
    pRand
  );

  const dl = sampleProjectIconParticles(
    ctx,
    W,
    H,
    (c) => {
      c.fillStyle = "#ff0000";
      c.fillRect(134, 24, 32, 60);
      c.beginPath();
      c.moveTo(102, 76);
      c.lineTo(198, 76);
      c.lineTo(150, 124);
      c.closePath();
      c.fill();
      c.fillRect(78, 136, 144, 16);
      c.fillRect(78, 108, 16, 44);
      c.fillRect(206, 108, 16, 44);

      c.fillStyle = "#00ff00";
      c.fillRect(144, 30, 12, 74);
      c.fillRect(98, 140, 104, 8);
    },
    count,
    pRand
  );

  const dc = sampleProjectIconParticles(
    ctx,
    W,
    H,
    (c) => {
      c.save();
      c.translate(40, 34);
      c.scale(1.16, 1.16);
      c.fillStyle = "#ff0000";
      c.fill(new Path2D(DISCORD_CLYDE_PATH), "evenodd");
      c.restore();
      drawPlusGlyph(c, 232, 90);
    },
    count,
    pRand
  );

  for (let i = 0; i < count; i++) {
    pProj01[i * 4] = yt[i * 2];
    pProj01[i * 4 + 1] = yt[i * 2 + 1];
    pProj01[i * 4 + 2] = tg[i * 2];
    pProj01[i * 4 + 3] = tg[i * 2 + 1];

    pProj23[i * 4] = dl[i * 2];
    pProj23[i * 4 + 1] = dl[i * 2 + 1];
    pProj23[i * 4 + 2] = dc[i * 2];
    pProj23[i * 4 + 3] = dc[i * 2 + 1];
  }

  return { pProj01, pProj23 };
}
