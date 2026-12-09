import { MONOLITH_FRAGMENT_SHADER, MONOLITH_VERTEX_SHADER } from "./shaders";
import { worldPalette } from "./theme";

export function drawMonolithCanvas(canvas: HTMLCanvasElement, isLight: boolean): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const label = "PORTFOLIO";
  const chars = Array.from(label);
  let fontSize = 270;
  let tracking = fontSize * 0.11;

  const measureTrackedWidth = (fs: number, tr: number) => {
    ctx.font = `700 ${fs}px "Space Grotesk", "Inter", system-ui, sans-serif`;
    let total = 0;
    for (let i = 0; i < chars.length; i++) {
      total += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) total += tr;
    }
    return total;
  };

  let totalW = measureTrackedWidth(fontSize, tracking);
  const maxAllowed = w * 0.92;
  if (totalW > maxAllowed) {
    fontSize = Math.floor((fontSize * maxAllowed) / totalW);
    tracking = fontSize * 0.11;
    totalW = measureTrackedWidth(fontSize, tracking);
  }

  const cy = h * 0.51;
  const fillGrad = ctx.createLinearGradient(
    0,
    cy - fontSize * 0.48,
    0,
    cy + fontSize * 0.46
  );
  const strokeGrad = ctx.createLinearGradient(
    0,
    cy - fontSize * 0.48,
    0,
    cy + fontSize * 0.46
  );

  if (isLight) {
    fillGrad.addColorStop(0.0, "rgba(9, 9, 11, 0.28)");
    fillGrad.addColorStop(0.55, "rgba(9, 9, 11, 0.11)");
    fillGrad.addColorStop(1.0, "rgba(9, 9, 11, 0.015)");

    strokeGrad.addColorStop(0.0, "rgba(9, 9, 11, 0.38)");
    strokeGrad.addColorStop(0.65, "rgba(9, 9, 11, 0.14)");
    strokeGrad.addColorStop(1.0, "rgba(9, 9, 11, 0.02)");
  } else {
    fillGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.13)");
    fillGrad.addColorStop(0.55, "rgba(255, 255, 255, 0.045)");
    fillGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.008)");

    strokeGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.20)");
    strokeGrad.addColorStop(0.65, "rgba(255, 255, 255, 0.06)");
    strokeGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.01)");
  }

  ctx.lineJoin = "round";
  ctx.lineWidth = 1.25;
  ctx.fillStyle = fillGrad;
  ctx.strokeStyle = strokeGrad;

  let cursorX = (w - totalW) / 2;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    ctx.fillText(ch, cursorX, cy);
    ctx.strokeText(ch, cursorX, cy);
    cursorX += ctx.measureText(ch).width + tracking;
  }
}

export interface Monolith {
  canvas: HTMLCanvasElement;
  texture: import("three").CanvasTexture;
  geometry: import("three").PlaneGeometry;
  material: import("three").ShaderMaterial;
  mesh: import("three").Mesh;
}

/** 3D monumental "DIORHC+" typography plane, occluded physically behind the memoji. */
export function createMonolith(
  THREE: typeof import("three"),
  isLight: boolean
): Monolith {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 512;
  drawMonolithCanvas(canvas, isLight);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const geometry = new THREE.PlaneGeometry(1, 0.25);
  const material = new THREE.ShaderMaterial({
    vertexShader: MONOLITH_VERTEX_SHADER,
    fragmentShader: MONOLITH_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMap: { value: texture },
      uReveal: { value: 0 },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uAccent: { value: new THREE.Color(worldPalette(isLight).monolithAccent) },
      uIsLight: { value: isLight ? 1.0 : 0.0 },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, 0, -1.65);
  mesh.visible = false;
  return { canvas, texture, geometry, material, mesh };
}
