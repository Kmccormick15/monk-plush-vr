import * as THREE from 'three';
import { MirrorPose, MONK_SKINS, SkinDef } from '../types';

export type { MirrorPose };

export interface MonkPlushAvatar extends THREE.Group {
  torsoGroup: THREE.Group;
  headGroup: THREE.Group | null;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftPalm: THREE.Group;
  rightPalm: THREE.Group;
  crownGroup: THREE.Group | null;
  leftEyeGroup: THREE.Group | null;
  rightEyeGroup: THREE.Group | null;
  blink: (timeSeconds: number) => void;
  applySkin: (skinIdOrDef: string | SkinDef) => void;
}

export interface VRPlushArmRig {
  root: THREE.Group;
  upperSegment: THREE.Mesh;
  forearmSegment: THREE.Mesh;
  elbowJoint: THREE.Mesh;
  handGroup: THREE.Group;
  palmMesh: THREE.Mesh;
  wristAnchor: THREE.Group;
  weaponMount: THREE.Group;
  furMaterial: THREE.MeshLambertMaterial;
  bellyMaterial: THREE.MeshLambertMaterial;
  accentMaterial: THREE.MeshLambertMaterial;
  applySkin: (skin: SkinDef) => void;
}

const textureCache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  wrap = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function hexToCss(hex: number): string {
  return '#' + (hex & 0xffffff).toString(16).padStart(6, '0');
}

function shadeHex(hex: number, factor: number): string {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * factor)));
  return `rgb(${r},${g},${b})`;
}

export function getSkinDef(skinIdOrDef?: string | SkinDef): SkinDef {
  if (skinIdOrDef && typeof skinIdOrDef !== 'string') {
    return skinIdOrDef;
  }
  const found = MONK_SKINS.find((s) => s.id === skinIdOrDef);
  return found ?? MONK_SKINS[0];
}

/** Stitched cozy plush fleece texture */
export function getPlushTexture(baseHex = 0x8d5524, stitchHex = 0xfff3e0): THREE.CanvasTexture {
  const key = `plush_${baseHex}_${stitchHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = hexToCss(baseHex);
  ctx.fillRect(0, 0, 256, 256);

  // Soft fleece mottling for cozy toy fabric look
  let seed = (baseHex ^ 0x5f3759df) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < 720; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1.5 + rand() * 4.8;
    ctx.fillStyle = rand() > 0.5 ? shadeHex(baseHex, 1.14) : shadeHex(baseHex, 0.86);
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle woven fleece crosshatch
  ctx.globalAlpha = 0.08;
  ctx.strokeStyle = shadeHex(baseHex, 0.65);
  ctx.lineWidth = 1;
  for (let p = 0; p < 256; p += 16) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }

  // Plush seam line with cute hand-stitched dashes
  ctx.globalAlpha = 0.38;
  ctx.strokeStyle = shadeHex(baseHex, 0.52);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.stroke();

  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = hexToCss(stitchHex);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (let y = 8; y < 256; y += 18) {
    ctx.beginPath();
    ctx.moveTo(120, y);
    ctx.lineTo(136, y + 3);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  const tex = finalizeTexture(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

/** Vibrant sunlit cartoon grass texture */
export function getCartoonGrassTexture(repeat = 6): THREE.CanvasTexture {
  const key = `grass_${repeat}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#58c947');
  grad.addColorStop(0.5, '#4bb83d');
  grad.addColorStop(1, '#5cd14b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 24; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(139, 232, 82, 0.35)' : 'rgba(54, 150, 48, 0.28)';
    ctx.beginPath();
    ctx.ellipse(x, y, 22, 14, (i * 0.7) % Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 56; i++) {
    const x = ((i * 53 + 17) % 244) + 6;
    const y = ((i * 97 + 29) % 240) + 12;
    ctx.strokeStyle = i % 3 === 0 ? '#8ef05d' : '#2f8c31';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 4, y - 9);
    ctx.moveTo(x, y);
    ctx.lineTo(x + 1, y - 11);
    ctx.moveTo(x, y);
    ctx.lineTo(x + 5, y - 8);
    ctx.stroke();
  }

  for (let i = 0; i < 8; i++) {
    const x = ((i * 89 + 33) % 236) + 10;
    const y = ((i * 151 + 41) % 236) + 10;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffeb3b';
    ctx.beginPath();
    ctx.arc(x, y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = finalizeTexture(canvas, repeat, repeat, true);
  textureCache.set(key, tex);
  return tex;
}

/** Stylized snowy or warm canyon mountain rock texture */
export function getMountainRockTexture(snowy = true, repeat = 3): THREE.CanvasTexture {
  const key = `rock_${snowy ? 'snow' : 'mesa'}_${repeat}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = snowy ? '#6f7e91' : '#b86b43';
  ctx.fillRect(0, 0, 256, 256);

  const palette = snowy
    ? ['#7d8da1', '#5f6d80', '#8fa0b5', '#546070']
    : ['#c97b4f', '#9c5432', '#d98f5b', '#874528'];

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * 64;
      const y = row * 64;
      ctx.fillStyle = palette[(row * 3 + col * 5) % palette.length];
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 6);
      ctx.lineTo(x + 58, y + 2);
      ctx.lineTo(x + 62, y + 58);
      ctx.lineTo(x + 8, y + 62);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.strokeStyle = snowy ? '#3b4554' : '#5e2c16';
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 12; i++) {
    const sx = (i * 67) % 256;
    const sy = (i * 91) % 256;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 18, sy + 14);
    ctx.lineTo(sx + 10, sy + 32);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (snowy) {
    ctx.fillStyle = '#edf6ff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(256, 0);
    ctx.lineTo(256, 52);
    ctx.quadraticCurveTo(192, 82, 128, 56);
    ctx.quadraticCurveTo(64, 34, 0, 62);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#c8e4ff';
    ctx.fillRect(0, 0, 256, 12);
  }

  const tex = finalizeTexture(canvas, repeat, repeat, true);
  textureCache.set(key, tex);
  return tex;
}

/** Dark stylized stone laced with glowing crystal veins */
export function getCrystalVeinTexture(crystalHex = 0x00e5ff, repeat = 2): THREE.CanvasTexture {
  const key = `crystal_vein_${crystalHex}_${repeat}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#252940';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2e3352' : '#1d2033';
    ctx.fillRect((i * 47) % 220, (i * 83) % 220, 48, 44);
  }

  const glowColor = hexToCss(crystalHex);
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 12;
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const veins = [
    [
      [0, 40],
      [64, 72],
      [130, 56],
      [196, 108],
      [256, 94]
    ],
    [
      [28, 256],
      [88, 190],
      [148, 165],
      [220, 210],
      [256, 180]
    ],
    [
      [110, 0],
      [130, 56],
      [148, 165],
      [165, 256]
    ]
  ];
  for (const path of veins) {
    ctx.beginPath();
    path.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  for (const path of veins) {
    ctx.beginPath();
    path.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  const tex = finalizeTexture(canvas, repeat, repeat, true);
  textureCache.set(key, tex);
  return tex;
}

/** Warm cartoon timber wood planks */
export function getWoodPlankTexture(repeat = 2): THREE.CanvasTexture {
  const key = `wood_${repeat}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  const plankColors = ['#b97a45', '#a96c3b', '#c4854d', '#9e6234'];
  const plankH = 64;

  for (let i = 0; i < 4; i++) {
    const y = i * plankH;
    ctx.fillStyle = plankColors[i];
    ctx.fillRect(0, y, 256, plankH);

    ctx.strokeStyle = 'rgba(72, 38, 15, 0.25)';
    ctx.lineWidth = 2;
    for (let g = 10; g < plankH; g += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y + g);
      ctx.bezierCurveTo(80, y + g - 4, 170, y + g + 4, 256, y + g);
      ctx.stroke();
    }

    ctx.fillStyle = '#5c3317';
    ctx.fillRect(0, y + plankH - 4, 256, 4);

    const jointX = ((i * 93 + 64) % 210) + 20;
    ctx.fillRect(jointX, y, 4, plankH);

    ctx.fillStyle = '#3b2416';
    for (const nx of [jointX - 10, jointX + 14]) {
      ctx.beginPath();
      ctx.arc(nx, y + 14, 3, 0, Math.PI * 2);
      ctx.arc(nx, y + plankH - 16, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = finalizeTexture(canvas, repeat, repeat, true);
  textureCache.set(key, tex);
  return tex;
}

/** Crisp cartoon airfield asphalt runway with white dashes & yellow side lines */
export function getRunwayAsphaltTexture(repeatY = 4): THREE.CanvasTexture {
  const key = `runway_${repeatY}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#343b46';
  ctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 400; i++) {
    const x = (i * 67) % 256;
    const y = (i * 113) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y, 3, 3);
  }

  ctx.fillStyle = '#ffca28';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(232, 0, 10, 512);

  ctx.fillStyle = '#ffffff';
  for (let y = 20; y < 512; y += 96) {
    ctx.fillRect(120, y, 16, 56);
  }

  ctx.fillStyle = 'rgba(15, 18, 24, 0.35)';
  ctx.fillRect(88, 0, 18, 512);
  ctx.fillRect(150, 0, 18, 512);

  const tex = finalizeTexture(canvas, 1, repeatY, true);
  textureCache.set(key, tex);
  return tex;
}

/** Bold yellow-and-black cartoon caution stripes */
export function getCautionStripeTexture(repeat = 2): THREE.CanvasTexture {
  const key = `caution_${repeat}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#ffd600';
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = '#212121';
  ctx.beginPath();
  for (let offset = -128; offset < 256; offset += 42) {
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + 21, 0);
    ctx.lineTo(offset + 21 + 128, 128);
    ctx.lineTo(offset + 128, 128);
    ctx.closePath();
  }
  ctx.fill();

  const tex = finalizeTexture(canvas, repeat, 1, true);
  textureCache.set(key, tex);
  return tex;
}

/** Scrolling vibrant turquoise-blue & foaming white cartoon waterfall texture */
export function getWaterfallTexture(repeatX = 1, repeatY = 2): THREE.CanvasTexture {
  const key = `waterfall_${repeatX}_${repeatY}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#00b0ff');
  grad.addColorStop(0.25, '#29d8ff');
  grad.addColorStop(0.5, '#00c4ff');
  grad.addColorStop(0.75, '#40e8ff');
  grad.addColorStop(1, '#00b0ff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Flowing turquoise ribbons
  for (let i = 0; i < 16; i++) {
    const x = ((i * 37) % 244) + 6;
    const w = 6 + (i % 4) * 4;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(178, 245, 255, 0.45)' : 'rgba(0, 130, 210, 0.25)';
    ctx.fillRect(x, 0, w, 256);
  }

  // Sparkling cartoon foam streaks (seamlessly tile vertically)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (let i = 0; i < 28; i++) {
    const x = ((i * 59 + 13) % 236) + 10;
    const y = (i * 83) % 256;
    const h = 28 + (i % 5) * 14;
    const w = 4 + (i % 3) * 3;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    if (y + h > 256) {
      ctx.beginPath();
      ctx.roundRect(x, y - 256, w, h, 4);
      ctx.fill();
    }
  }

  // Bubble flecks
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 36; i++) {
    const x = (i * 71 + 19) % 256;
    const y = (i * 113 + 7) % 256;
    ctx.beginPath();
    ctx.arc(x, y, 2 + (i % 3) * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = finalizeTexture(canvas, repeatX, repeatY, true);
  textureCache.set(key, tex);
  return tex;
}

/** Volcanic dark basalt laced with blazing glowing orange-gold magma veins */
export function getLavaCrackTexture(repeat = 2): THREE.CanvasTexture {
  const key = `lava_crack_${repeat}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#241b24';
  ctx.fillRect(0, 0, 256, 256);

  // Chunky basalt plates
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * 64;
      const y = row * 64;
      ctx.fillStyle = (row + col) % 2 === 0 ? '#312530' : '#261d28';
      ctx.beginPath();
      ctx.moveTo(x + 5, y + 6);
      ctx.lineTo(x + 58, y + 4);
      ctx.lineTo(x + 60, y + 58);
      ctx.lineTo(x + 6, y + 60);
      ctx.closePath();
      ctx.fill();
    }
  }

  const cracks = [
    [
      [0, 60],
      [62, 68],
      [126, 54],
      [194, 76],
      [256, 60]
    ],
    [
      [0, 188],
      [74, 174],
      [136, 198],
      [204, 180],
      [256, 188]
    ],
    [
      [62, 0],
      [62, 68],
      [74, 174],
      [62, 256]
    ],
    [
      [194, 0],
      [194, 76],
      [204, 180],
      [194, 256]
    ]
  ];

  // Outer red-orange glow
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#ff3d00';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = '#ff5722';
  ctx.lineWidth = 10;
  for (const path of cracks) {
    ctx.beginPath();
    path.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  // Hot golden magma core
  ctx.shadowBlur = 8;
  ctx.shadowColor = '#ffea00';
  ctx.strokeStyle = '#ffab00';
  ctx.lineWidth = 5;
  for (const path of cracks) {
    ctx.beginPath();
    path.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  // White-hot center filament
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#fff59d';
  ctx.lineWidth = 2;
  for (const path of cracks) {
    ctx.beginPath();
    path.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }

  const tex = finalizeTexture(canvas, repeat, repeat, true);
  textureCache.set(key, tex);
  return tex;
}

/** Bold red/yellow striped cartoon TNT barrel wrap texture */
export function getTntBarrelTexture(): THREE.CanvasTexture {
  const key = 'tnt_barrel_v2';
  const cached = textureCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(512, 256);

  // Vibrant cartoon crimson body
  ctx.fillStyle = '#e53935';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle vertical barrel staves
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let x = 0; x < 512; x += 32) {
    ctx.fillRect(x, 0, 4, 256);
  }

  // Top & bottom dark iron hoops
  ctx.fillStyle = '#263238';
  ctx.fillRect(0, 0, 512, 24);
  ctx.fillRect(0, 232, 512, 24);

  // Bold yellow & black hazard bands
  const drawHazardBand = (y: number, h: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, 512, h);
    ctx.clip();
    ctx.fillStyle = '#ffd600';
    ctx.fillRect(0, y, 512, h);
    ctx.fillStyle = '#1b1b1b';
    for (let x = -40; x < 560; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 18, y);
      ctx.lineTo(x + 18 + h, y + h);
      ctx.lineTo(x + h, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  drawHazardBand(24, 28);
  drawHazardBand(204, 28);

  // Center bright label band with repeated TNT stencils (visible from every angle!)
  ctx.fillStyle = '#fff8e1';
  ctx.fillRect(0, 82, 512, 92);
  ctx.fillStyle = '#1b1b1b';
  ctx.fillRect(0, 78, 512, 6);
  ctx.fillRect(0, 172, 512, 6);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 72px "Fredoka", "Arial Black", sans-serif';
  for (const cx of [128, 384]) {
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#1b1b1b';
    ctx.strokeText('TNT', cx, 130);
    ctx.fillStyle = '#ff1744';
    ctx.fillText('TNT', cx, 130);
  }

  const tex = finalizeTexture(canvas, 1, 1, true);
  textureCache.set(key, tex);
  return tex;
}

/** Crisp high-res cartoon banner/sign texture helper for world signs & portals */
export function createSignTexture(
  title: string,
  subtitle = '',
  bgColor = '#3b2416',
  textColor = '#fff8e1',
  borderColor = '#ffca28'
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 320);

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 1024, 320);

  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, 'rgba(255,255,255,0.14)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 320);

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 18;
  ctx.strokeRect(14, 14, 996, 292);

  ctx.fillStyle = borderColor;
  for (const [cx, cy] of [
    [42, 42],
    [982, 42],
    [42, 278],
    [982, 278]
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 72px "Fredoka", "Nunito", "Arial Rounded MT Bold", sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  const titleY = subtitle ? 124 : 164;
  ctx.strokeText(title, 512, titleY, 920);
  ctx.fillStyle = textColor;
  ctx.fillText(title, 512, titleY, 920);

  if (subtitle) {
    ctx.font = '800 40px "Fredoka", "Nunito", sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeText(subtitle, 512, 224, 900);
    ctx.fillStyle = borderColor;
    ctx.fillText(subtitle, 512, 224, 900);
  }

  return finalizeTexture(canvas, 1, 1, false);
}

/** Quest 3 fast cartoon Lambert material helper */
export function createPlushMaterial(
  color: number,
  emissive = 0x000000,
  useFabricTexture = true
): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({
    color: useFabricTexture ? 0xffffff : color,
    map: useFabricTexture ? getPlushTexture(color) : null,
    emissive: new THREE.Color(emissive),
    emissiveIntensity: emissive ? 0.35 : 0
  });
}

/** Crisp vibrant Quest-3-optimized lighting rig (no costly multi-pass postprocessing!) */
export function setupCartoonLighting(scene: THREE.Scene): {
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
} {
  const hemi = new THREE.HemisphereLight(0xb3e5fc, 0x5d7a4a, 1.05);
  hemi.position.set(0, 60, 0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff7e0, 1.35);
  sun.position.set(38, 65, 28);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 160;
  sun.shadow.camera.left = -55;
  sun.shadow.camera.right = 55;
  sun.shadow.camera.top = 55;
  sun.shadow.camera.bottom = -55;
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0x80d8ff, 0.45);
  rim.position.set(-40, 25, -35);
  scene.add(rim);

  return { hemi, sun, rim };
}

/**
 * Builds an adorable, chunky, LEGLESS cartoonish Monk Plush monkey!
 * V2 upgrade: blinking glossy button eyes, sculpted nostrils, stitched ear rims,
 * glowing monk prayer bead collar, vibrant belly patch, and crisp stitched paws.
 */
export function createMonkPlushAvatar(
  colorVariant: string | SkinDef = 'classic',
  includeHead = true,
  options?: {
    scale?: number;
    teamTint?: 'red' | 'blue';
    withShopHat?: boolean;
  }
): MonkPlushAvatar {
  const skin = getSkinDef(colorVariant);
  const root = new THREE.Group() as MonkPlushAvatar;
  root.name = 'MonkPlushAvatar';

  const furColor =
    options?.teamTint === 'red'
      ? 0xd32f2f
      : options?.teamTint === 'blue'
        ? 0x1976d2
        : skin.furColor;
  const sashColor =
    options?.teamTint === 'red'
      ? 0xffeb3b
      : options?.teamTint === 'blue'
        ? 0x00e5ff
        : skin.sashColor;

  const furMat = createPlushMaterial(furColor, skin.emissive ?? 0x000000, true);
  const bellyMat = createPlushMaterial(skin.bellyColor, 0x000000, false);
  const sashMat = new THREE.MeshLambertMaterial({
    color: sashColor,
    emissive: new THREE.Color(sashColor),
    emissiveIntensity: 0.22
  });
  const accentMat = new THREE.MeshLambertMaterial({
    color: skin.accentColor,
    emissive: new THREE.Color(skin.accentColor),
    emissiveIntensity: 0.38
  });
  const stitchMat = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });
  const darkButtonMat = new THREE.MeshPhongMaterial({
    color: 0x14141d,
    shininess: 90,
    specular: 0x888899
  });
  const eyeShineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xff8a80 });
  const nostrilMat = new THREE.MeshLambertMaterial({ color: 0x3e2723 });

  // === LEGLESS CHUNKY PLUSH TORSO ===
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.55, 0);
  root.add(torsoGroup);

  const torsoGeo = new THREE.SphereGeometry(0.42, 20, 16);
  const torsoMesh = new THREE.Mesh(torsoGeo, furMat);
  torsoMesh.scale.set(1.02, 1.18, 0.94);
  torsoMesh.castShadow = true;
  torsoGroup.add(torsoMesh);

  // Soft vibrant plush belly patch + stitched trim ring
  const bellyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), bellyMat);
  bellyMesh.scale.set(0.96, 1.06, 0.56);
  bellyMesh.position.set(0, -0.04, 0.25);
  torsoGroup.add(bellyMesh);

  const bellyRim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.014, 6, 20), stitchMat);
  bellyRim.scale.set(0.95, 1.06, 0.45);
  bellyRim.position.set(0, -0.04, 0.39);
  torsoGroup.add(bellyRim);

  // Cute plush tail nub in the back (100% legless!)
  const tailNub = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), furMat);
  tailNub.position.set(0, -0.26, -0.37);
  torsoGroup.add(tailNub);

  // Monk diagonal cloth sash across torso
  const sashRing = new THREE.Mesh(new THREE.TorusGeometry(0.415, 0.068, 8, 22), sashMat);
  sashRing.rotation.set(Math.PI * 0.42, 0.48, 0.2);
  sashRing.position.set(0, 0.02, 0.01);
  torsoGroup.add(sashRing);

  // Glowing Monk prayer bead collar around neck
  const beadGeo = new THREE.SphereGeometry(0.072, 10, 8);
  const beadCount = 11;
  for (let i = 0; i < beadCount; i++) {
    const angle = (i / beadCount) * Math.PI * 2;
    const bead = new THREE.Mesh(beadGeo, accentMat);
    bead.position.set(Math.cos(angle) * 0.315, 0.37, Math.sin(angle) * 0.295);
    torsoGroup.add(bead);
  }

  // === HEAD ===
  let headGroup: THREE.Group | null = null;
  let crownGroup: THREE.Group | null = null;
  let leftEyeGroup: THREE.Group | null = null;
  let rightEyeGroup: THREE.Group | null = null;

  if (includeHead) {
    headGroup = new THREE.Group();
    headGroup.position.set(0, 1.18, 0.03);
    root.add(headGroup);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.38, 20, 16), furMat);
    headMesh.scale.set(1.06, 0.98, 0.98);
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    // Cream face mask & monkey muzzle
    const faceUpper = new THREE.Mesh(new THREE.SphereGeometry(0.285, 14, 12), bellyMat);
    faceUpper.scale.set(1.08, 0.86, 0.56);
    faceUpper.position.set(0, 0.04, 0.25);
    headGroup.add(faceUpper);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.225, 14, 10), bellyMat);
    muzzle.scale.set(1.2, 0.78, 0.66);
    muzzle.position.set(0, -0.1, 0.31);
    headGroup.add(muzzle);

    // Cute sculpted plush nostrils on the snout!
    for (const side of [-1, 1]) {
      const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), nostrilMat);
      nostril.scale.set(0.85, 1.25, 0.6);
      nostril.position.set(side * 0.048, -0.02, 0.445);
      nostril.rotation.z = -side * 0.22;
      headGroup.add(nostril);
    }

    // Big shiny blinking button eyes + double sparkle catchlights + stitched rims!
    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.135, 0.068, 0.352);

      const eyeRim = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.012, 6, 14), stitchMat);
      eyeRim.position.set(0, 0, -0.008);
      eyeGroup.add(eyeRim);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.074, 14, 12), darkButtonMat);
      eyeGroup.add(eye);

      const shineMain = new THREE.Mesh(new THREE.SphereGeometry(0.027, 8, 8), eyeShineMat);
      shineMain.position.set(0.022, 0.026, 0.056);
      eyeGroup.add(shineMain);

      const shineMini = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), eyeShineMat);
      shineMini.position.set(-0.02, -0.02, 0.062);
      eyeGroup.add(shineMini);

      headGroup.add(eyeGroup);
      if (side === -1) leftEyeGroup = eyeGroup;
      else rightEyeGroup = eyeGroup;

      // Rosy plush cheeks
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), cheekMat);
      cheek.scale.set(1.25, 0.72, 0.4);
      cheek.position.set(side * 0.225, -0.052, 0.335);
      headGroup.add(cheek);

      // Oversized fuzzy round monkey ears + stitched rim
      const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), furMat);
      earOuter.scale.set(0.55, 1.0, 0.95);
      earOuter.position.set(side * 0.405, 0.05, 0.0);
      headGroup.add(earOuter);

      const earInner = new THREE.Mesh(new THREE.SphereGeometry(0.098, 10, 8), bellyMat);
      earInner.scale.set(0.42, 0.9, 0.85);
      earInner.position.set(side * 0.418, 0.04, 0.042);
      headGroup.add(earInner);

      const earStitch = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.011, 6, 14), stitchMat);
      earStitch.rotation.y = Math.PI / 2;
      earStitch.position.set(side * 0.405, 0.05, 0.015);
      headGroup.add(earStitch);
    }

    // Cheerful cartoon smile arc
    const smile = new THREE.Mesh(
      new THREE.TorusGeometry(0.095, 0.019, 6, 14, Math.PI),
      darkButtonMat
    );
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.1, 0.435);
    headGroup.add(smile);

    // Cute twin plush hair tufts on top
    const tuft1 = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.165, 8), furMat);
    tuft1.position.set(0.02, 0.4, 0.02);
    tuft1.rotation.z = -0.18;
    headGroup.add(tuft1);

    const tuft2 = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.12, 7), furMat);
    tuft2.position.set(-0.07, 0.38, 0.03);
    tuft2.rotation.z = 0.34;
    headGroup.add(tuft2);

    // Optional Golden Crown
    crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.36, 0);
    const crownMat = new THREE.MeshLambertMaterial({
      color: 0xffd700,
      emissive: 0xffa000,
      emissiveIntensity: 0.48
    });
    const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.14, 12), crownMat);
    crownGroup.add(crownBand);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.14, 6), crownMat);
      spike.position.set(Math.cos(a) * 0.17, 0.12, Math.sin(a) * 0.17);
      crownGroup.add(spike);
    }
    crownGroup.visible = Boolean(skin.hasCrown);
    headGroup.add(crownGroup);

    if (options?.withShopHat) {
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.35, 0.07, 14),
        new THREE.MeshLambertMaterial({ color: 0x00c853 })
      );
      visor.position.set(0, 0.25, 0.08);
      visor.rotation.x = 0.18;
      headGroup.add(visor);
    }
  }

  // === ARTICULATED CHUNKY PLUSH ARMS & STITCHED BIG SLAP-READY PAWS ===
  const buildArm = (side: -1 | 1): { arm: THREE.Group; palm: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.44, 0.84, 0.02);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.34, 6, 10), furMat);
    upper.position.set(side * 0.14, -0.22, 0.04);
    upper.rotation.z = side * 0.36;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.34, 6, 10), furMat);
    forearm.position.set(side * 0.28, -0.58, 0.15);
    forearm.rotation.z = side * 0.12;
    forearm.rotation.x = -0.28;
    forearm.castShadow = true;
    arm.add(forearm);

    const palm = new THREE.Group();
    palm.position.set(side * 0.32, -0.82, 0.24);

    const palmCore = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), furMat);
    palmCore.scale.set(1.05, 0.65, 1.15);
    palm.add(palmCore);

    const palmPad = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), bellyMat);
    palmPad.scale.set(0.95, 0.45, 0.98);
    palmPad.position.set(0, -0.055, 0.02);
    palm.add(palmPad);

    // Glowing wrist bead bracelet
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.024, 6, 12), accentMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, 0.08, -0.03);
    palm.add(cuff);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.07, 4, 6), furMat);
    thumb.position.set(-side * 0.13, -0.02, 0.05);
    thumb.rotation.z = side * 0.85;
    palm.add(thumb);

    arm.add(palm);
    return { arm, palm };
  };

  const left = buildArm(-1);
  const right = buildArm(1);
  root.add(left.arm);
  root.add(right.arm);

  root.torsoGroup = torsoGroup;
  root.headGroup = headGroup;
  root.leftArm = left.arm;
  root.rightArm = right.arm;
  root.leftPalm = left.palm;
  root.rightPalm = right.palm;
  root.crownGroup = crownGroup;
  root.leftEyeGroup = leftEyeGroup;
  root.rightEyeGroup = rightEyeGroup;

  root.blink = (timeSeconds: number) => {
    if (!leftEyeGroup || !rightEyeGroup) return;
    // Cheerful natural blink every 3.6 seconds (duration ~0.14s)
    const cycle = timeSeconds % 3.6;
    let scaleY = 1;
    if (cycle > 3.44) {
      const t = (cycle - 3.44) / 0.16;
      scaleY = 1 - Math.sin(t * Math.PI) * 0.88;
    }
    leftEyeGroup.scale.y = scaleY;
    rightEyeGroup.scale.y = scaleY;
  };

  root.applySkin = (skinIdOrDef: string | SkinDef) => {
    const next = getSkinDef(skinIdOrDef);
    furMat.map = getPlushTexture(next.furColor);
    furMat.emissive.setHex(next.emissive ?? 0x000000);
    furMat.emissiveIntensity = next.emissive ? 0.35 : 0;
    furMat.needsUpdate = true;
    bellyMat.color.setHex(next.bellyColor);
    sashMat.color.setHex(next.sashColor);
    sashMat.emissive.setHex(next.sashColor);
    accentMat.color.setHex(next.accentColor);
    accentMat.emissive.setHex(next.accentColor);
    if (crownGroup) {
      crownGroup.visible = Boolean(next.hasCrown);
    }
  };

  if (options?.scale) {
    root.scale.setScalar(options.scale);
  }

  return root;
}

/** Builds a standalone welcoming Shopkeeper Monk Plush (larger, wearing a green visor!) */
export function createShopkeeperMonkPlush(): MonkPlushAvatar {
  const shopkeeper = createMonkPlushAvatar('classic', true, {
    scale: 1.35,
    withShopHat: true
  });
  shopkeeper.leftArm.rotation.x = -0.65;
  shopkeeper.rightArm.rotation.x = -0.95;
  shopkeeper.rightArm.rotation.z = 0.35;
  return shopkeeper;
}

/** Builds a Mirror Reflection Monk Plush preview for the Safe Zone mirror */
export function createMirrorMonkPlush(skinId = 'classic'): MonkPlushAvatar {
  const mirrorPlush = createMonkPlushAvatar(skinId, true, { scale: 1.0 });
  mirrorPlush.leftArm.rotation.x = -0.45;
  mirrorPlush.rightArm.rotation.x = -0.45;
  return mirrorPlush;
}

const _mirrorEuler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Syncs the Safe Zone Mirror's Monk Plush avatar to reflect Nolan's REAL-TIME
 * head tilt & waving Monk Plush arms in BOTH VR and Desktop!
 * Supports either:
 *   syncMirrorAvatar(avatar, mirrorPose)
 * or:
 *   syncMirrorAvatar(avatar, headPos, headQuat, leftHandLocal, rightHandLocal)
 */
export function syncMirrorAvatar(
  mirrorAvatar: MonkPlushAvatar,
  headPosOrPose: MirrorPose | THREE.Vector3,
  headQuat?: THREE.Quaternion,
  leftHandLocal?: THREE.Vector3,
  rightHandLocal?: THREE.Vector3
): void {
  let headYaw = 0;
  let headPitch = 0;
  let headRoll = 0;
  let leftOffX = -0.34;
  let leftOffY = -0.22;
  let leftOffZ = -0.44;
  let rightOffX = 0.34;
  let rightOffY = -0.22;
  let rightOffZ = -0.44;
  let t = performance.now() * 0.001;

  if ('headYaw' in headPosOrPose) {
    headYaw = headPosOrPose.headYaw;
    headPitch = headPosOrPose.headPitch;
    headRoll = headPosOrPose.headRoll ?? 0;
    leftOffX = headPosOrPose.leftArmOffset.x;
    leftOffY = headPosOrPose.leftArmOffset.y;
    leftOffZ = headPosOrPose.leftArmOffset.z;
    rightOffX = headPosOrPose.rightArmOffset.x;
    rightOffY = headPosOrPose.rightArmOffset.y;
    rightOffZ = headPosOrPose.rightArmOffset.z;
    if (headPosOrPose.time !== undefined) t = headPosOrPose.time;
  } else if (headQuat) {
    _mirrorEuler.setFromQuaternion(headQuat, 'YXZ');
    headYaw = _mirrorEuler.y;
    headPitch = _mirrorEuler.x;
    headRoll = _mirrorEuler.z;
    if (leftHandLocal) {
      leftOffX = leftHandLocal.x - headPosOrPose.x;
      leftOffY = leftHandLocal.y - headPosOrPose.y;
      leftOffZ = leftHandLocal.z - headPosOrPose.z;
    }
    if (rightHandLocal) {
      rightOffX = rightHandLocal.x - headPosOrPose.x;
      rightOffY = rightHandLocal.y - headPosOrPose.y;
      rightOffZ = rightHandLocal.z - headPosOrPose.z;
    }
  }

  // Natural blinking in the mirror!
  mirrorAvatar.blink(t);

  // Reflect head tilt (mirrored yaw & roll so looking right tilts the reflection symmetrically!)
  if (mirrorAvatar.headGroup) {
    mirrorAvatar.headGroup.rotation.y = THREE.MathUtils.clamp(-headYaw * 0.45, -0.55, 0.55);
    mirrorAvatar.headGroup.rotation.x = THREE.MathUtils.clamp(-headPitch * 0.65, -0.45, 0.45);
    mirrorAvatar.headGroup.rotation.z = THREE.MathUtils.clamp(-headRoll * 0.85, -0.45, 0.45);
  }

  // Gentle breathing bob on torso
  mirrorAvatar.torsoGroup.position.y = 0.55 + Math.sin(t * 2.6) * 0.025;

  // Mirror player's right hand to avatar's left arm & player's left hand to avatar's right arm!
  const leftLift = THREE.MathUtils.clamp((-rightOffY - 0.15) * 2.4, -1.6, 1.35);
  const rightLift = THREE.MathUtils.clamp((-leftOffY - 0.15) * 2.4, -1.6, 1.35);
  const leftForward = THREE.MathUtils.clamp(-rightOffZ * 1.45, -0.3, 1.4);
  const rightForward = THREE.MathUtils.clamp(-leftOffZ * 1.45, -0.3, 1.4);

  mirrorAvatar.leftArm.rotation.x = -0.35 - leftForward * 0.9 + leftLift * 0.45;
  mirrorAvatar.leftArm.rotation.z = THREE.MathUtils.clamp(
    -0.15 - (rightOffX - 0.25) * 1.6,
    -1.2,
    0.75
  );

  mirrorAvatar.rightArm.rotation.x = -0.35 - rightForward * 0.9 + rightLift * 0.45;
  mirrorAvatar.rightArm.rotation.z = THREE.MathUtils.clamp(
    0.15 - (leftOffX + 0.25) * 1.6,
    -0.75,
    1.2
  );
}

/**
 * Builds a dynamically stretchable VR/Desktop Monk Plush arm with crisp stitched paws,
 * glowing monk bead bracelet, wrist HUD anchor (left hand), and weapon mount (right hand).
 */
export function createVRPlushArm(skinIdOrDef: string | SkinDef, side: 'left' | 'right'): VRPlushArmRig {
  const skin = getSkinDef(skinIdOrDef);
  const root = new THREE.Group();
  root.name = `VRPlushArm_${side}`;

  const furMaterial = createPlushMaterial(skin.furColor, skin.emissive ?? 0x000000, true);
  const bellyMaterial = new THREE.MeshLambertMaterial({ color: skin.bellyColor });
  const accentMaterial = new THREE.MeshLambertMaterial({
    color: skin.accentColor,
    emissive: new THREE.Color(skin.accentColor),
    emissiveIntensity: 0.35
  });
  const stitchMat = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });

  const segGeo = new THREE.CylinderGeometry(0.068, 0.084, 1, 10);
  const upperSegment = new THREE.Mesh(segGeo, furMaterial);
  const forearmSegment = new THREE.Mesh(segGeo, furMaterial);
  const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), furMaterial);

  root.add(upperSegment, forearmSegment, elbowJoint);

  // Hand & big slap-ready stitched plush paw
  const handGroup = new THREE.Group();
  const palmMesh = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 10), furMaterial);
  palmMesh.scale.set(1.06, 0.62, 1.22);
  handGroup.add(palmMesh);

  const palmPad = new THREE.Mesh(new THREE.SphereGeometry(0.076, 10, 8), bellyMaterial);
  palmPad.scale.set(0.96, 0.42, 0.96);
  palmPad.position.set(0, -0.038, 0.01);
  handGroup.add(palmPad);

  // Stitched paw outline cuff
  const palmStitch = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.007, 5, 14), stitchMat);
  palmStitch.rotation.x = Math.PI / 2;
  palmStitch.position.set(0, -0.004, 0.005);
  handGroup.add(palmStitch);

  // Chunky plush fingers & thumb with light fingertip pads
  const s = side === 'left' ? -1 : 1;
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.029, 0.05, 4, 6), furMaterial);
  thumb.position.set(-s * 0.09, -0.01, -0.02);
  thumb.rotation.z = s * 0.95;
  thumb.rotation.x = -0.35;
  handGroup.add(thumb);

  for (let i = -1; i <= 1; i++) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.056, 4, 6), furMaterial);
    finger.position.set(i * 0.046, -0.005, -0.118);
    finger.rotation.x = Math.PI * 0.48;
    handGroup.add(finger);

    const fingerPad = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), bellyMaterial);
    fingerPad.position.set(i * 0.046, -0.024, -0.142);
    handGroup.add(fingerPad);
  }

  // Glowing monk wrist prayer bead bracelet (6 chunky beads)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), accentMaterial);
    bead.position.set(Math.cos(a) * 0.074, Math.sin(a) * 0.068, 0.098);
    handGroup.add(bead);
  }

  // Anchor for left-wrist diegetic VR HUD
  const wristAnchor = new THREE.Group();
  wristAnchor.position.set(0, 0.075, 0.11);
  wristAnchor.rotation.set(-0.55, side === 'left' ? 0.35 : -0.35, 0);
  handGroup.add(wristAnchor);

  // Anchor for holding stylized weapons in dominant hand
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, 0.02, -0.08);
  handGroup.add(weaponMount);

  root.add(handGroup);

  const applySkin = (next: SkinDef) => {
    furMaterial.map = getPlushTexture(next.furColor);
    furMaterial.emissive.setHex(next.emissive ?? 0x000000);
    furMaterial.emissiveIntensity = next.emissive ? 0.35 : 0;
    furMaterial.needsUpdate = true;
    bellyMaterial.color.setHex(next.bellyColor);
    accentMaterial.color.setHex(next.accentColor);
    accentMaterial.emissive.setHex(next.accentColor);
  };

  return {
    root,
    upperSegment,
    forearmSegment,
    elbowJoint,
    handGroup,
    palmMesh,
    wristAnchor,
    weaponMount,
    furMaterial,
    bellyMaterial,
    accentMaterial,
    applySkin
  };
}
