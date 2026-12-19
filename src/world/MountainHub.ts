import * as THREE from 'three';
import {
  getCartoonGrassTexture,
  getMountainRockTexture,
  getPlushTexture,
  getWoodPlankTexture
} from '../assets/ProceduralAssets';
import {
  MONK_SKINS,
  type ColliderBox,
  type DamageTarget,
  type InteractableTarget,
  type MirrorPose,
  type PlayerState,
  type SkinDef
} from '../types';
import { createBoxFromCenterSize } from './CollisionWorld';

export type { MirrorPose };

export interface BeachBallState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  radius: number;
}

export interface CrystalNode {
  id: string;
  mesh: THREE.Group;
  position: THREE.Vector3;
  value: number;
  tier: 'cyan' | 'purple' | 'gold';
  collected: boolean;
  respawnTimer: number;
  popAnim: number;
  baseY: number;
  phase: number;
}

export interface PhysicalArcadeButton {
  id: string;
  capMesh: THREE.Mesh;
  baseY: number;
  pressAnim: number;
  worldPos: THREE.Vector3;
  damageTarget: DamageTarget;
}

export interface TargetDummyState {
  id: string;
  pivot: THREE.Group;
  hitRing: THREE.Mesh;
  worldPos: THREE.Vector3;
  flipped: boolean;
  flipAngle: number;
  resetTimer: number;
  sparkTimer: number;
  everHit: boolean;
  damageTarget: DamageTarget;
}

/**
 * Generates a scrolling bright turquoise-and-white cartoonish waterfall CanvasTexture.
 */
export function makeWaterfallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#00b8e6');
  grad.addColorStop(0.5, '#38e8ff');
  grad.addColorStop(1, '#00b8e6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Flowing cartoon vertical foam streaks
  for (let i = 0; i < 18; i++) {
    const x = ((i * 37) % 240) + 8;
    const y = (i * 53) % 256;
    const h = 42 + (i % 4) * 26;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.78)' : 'rgba(200,252,255,0.45)';
    ctx.fillRect(x, y, 8 + (i % 3) * 4, h);
    if (y + h > 256) {
      ctx.fillRect(x, 0, 8 + (i % 3) * 4, (y + h) - 256);
    }
  }

  // Sparkling bubbles
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 28; i++) {
    const x = (i * 67 + 19) % 244 + 6;
    const y = (i * 89 + 11) % 244 + 6;
    ctx.beginPath();
    ctx.arc(x, y, 3 + (i % 4), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  return tex;
}

/**
 * Generates a bright striped cartoon beach ball CanvasTexture.
 */
function makeBeachBallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const stripes = ['#ff2e63', '#ffffff', '#00e5ff', '#ffea00', '#ff6d00', '#76ff03'];
  const w = canvas.width / stripes.length;
  stripes.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(i * w, 0, w + 1, canvas.height);
  });
  // White polar caps
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, 28);
  ctx.fillRect(0, canvas.height - 28, canvas.width, 28);
  // Crisp cartoon seam lines
  ctx.strokeStyle = 'rgba(20,20,30,0.35)';
  ctx.lineWidth = 4;
  for (let i = 0; i < stripes.length; i++) {
    ctx.beginPath();
    ctx.moveTo(i * w, 0);
    ctx.lineTo(i * w, canvas.height);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates the colorful "NOLAN'S IDEA WORKSHOP" kiosk board texture with 4 vibrant sticky-note cards.
 */
function makeIdeaWorkshopTexture(): THREE.CanvasTexture {
  const width = 1024;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Warm cork/wood workshop backing
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#3a1f5d');
  bg.addColorStop(1, '#1e1338');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Glowing golden frame
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 20;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  // Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 58px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#120824';
  ctx.strokeText("NOLAN'S IDEA WORKSHOP", width / 2, 74);
  ctx.fillStyle = '#ffd54f';
  ctx.fillText("NOLAN'S IDEA WORKSHOP", width / 2, 74);

  ctx.font = '800 30px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#80f0ff';
  ctx.fillText('NEXT IDEAS FOR ANTIGRAVITY — IMAGINE IT, BUILD IT!', width / 2, 128);

  // 4 Vibrant cartoon idea cards!
  const cards = [
    { x: 56, y: 175, bg: '#ffeb3b', border: '#ff8f00', title: 'BANANA GRAPPLE', sub: 'SWING LIKE TARZAN!' },
    { x: 526, y: 175, bg: '#80f0ff', border: '#0091ea', title: 'MOON GRAVITY', sub: 'SUPER FLOATY JUMPS!' },
    { x: 56, y: 395, bg: '#ff8a80', border: '#d50000', title: 'PLUSH JETPACK', sub: 'FLY ANYWHERE!' },
    { x: 526, y: 395, bg: '#b9f6ca', border: '#00c853', title: 'DRAGON BOSS', sub: 'FIREBALL SKY BATTLE!' }
  ];

  for (const c of cards) {
    // Card shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(c.x + 8, c.y + 10, 440, 185);
    // Card body
    ctx.fillStyle = c.bg;
    ctx.fillRect(c.x, c.y, 440, 185);
    ctx.strokeStyle = c.border;
    ctx.lineWidth = 10;
    ctx.strokeRect(c.x, c.y, 440, 185);
    // Pushpin
    ctx.fillStyle = '#ff1744';
    ctx.beginPath();
    ctx.arc(c.x + 220, c.y + 22, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1b1124';
    ctx.font = '900 40px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
    ctx.fillText(c.title, c.x + 220, c.y + 84, 405);

    ctx.fillStyle = '#332244';
    ctx.font = '800 28px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
    ctx.fillText(c.sub, c.x + 220, c.y + 138, 405);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a crisp, colorful cartoonish wooden or glowing sign CanvasTexture.
 */
export function makeSignTexture(
  title: string,
  subtitle = '',
  opts: {
    bg?: string;
    border?: string;
    titleColor?: string;
    subtitleColor?: string;
    width?: number;
    height?: number;
  } = {}
): THREE.CanvasTexture {
  const width = opts.width ?? 1024;
  const height = opts.height ?? 320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const bg = opts.bg ?? '#6d4323';
  const border = opts.border ?? '#ffd54f';
  const titleColor = opts.titleColor ?? '#fffde7';
  const subtitleColor = opts.subtitleColor ?? '#80f0ff';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < height; y += 64) {
    ctx.fillRect(0, y, width, 4);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 24; y < height; y += 64) {
    ctx.fillRect(0, y, width, 10);
  }

  ctx.strokeStyle = border;
  ctx.lineWidth = 18;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  ctx.fillStyle = border;
  const studs = [
    [38, 38],
    [width - 38, 38],
    [38, height - 38],
    [width - 38, height - 38]
  ];
  for (const [sx, sy] of studs) {
    ctx.beginPath();
    ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titleFontSize = subtitle
    ? Math.min(72, Math.floor((width * 1.45) / Math.max(12, title.length)))
    : Math.min(82, Math.floor((width * 1.5) / Math.max(10, title.length)));
  ctx.font = `900 ${titleFontSize}px "Arial Rounded MT Bold", "Fredoka", "Trebuchet MS", sans-serif`;
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#1b1124';
  const titleY = subtitle ? height * 0.4 : height * 0.52;
  ctx.strokeText(title, width / 2, titleY, width - 90);
  ctx.fillStyle = titleColor;
  ctx.fillText(title, width / 2, titleY, width - 90);

  if (subtitle) {
    const subFontSize = Math.min(
      44,
      Math.floor((width * 1.35) / Math.max(16, subtitle.length))
    );
    ctx.font = `800 ${subFontSize}px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#1b1124';
    ctx.strokeText(subtitle, width / 2, height * 0.74, width - 100);
    ctx.fillStyle = subtitleColor;
    ctx.fillText(subtitle, width / 2, height * 0.74, width - 100);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Creates a stylized LEGLESS Monk Plush avatar (for Shopkeeper & Safe Zone Mirror!).
 */
export function createLeglessMonkPlushMesh(skin: SkinDef): {
  group: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  crown?: THREE.Group;
} {
  const group = new THREE.Group();

  const furMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getPlushTexture(skin.furColor, skin.bellyColor),
    emissive: skin.emissive ?? 0x000000,
    emissiveIntensity: 0.35
  });
  const bellyMat = new THREE.MeshLambertMaterial({ color: skin.bellyColor });
  const sashMat = new THREE.MeshLambertMaterial({ color: skin.sashColor });
  const accentMat = new THREE.MeshLambertMaterial({
    color: skin.accentColor,
    emissive: skin.accentColor,
    emissiveIntensity: 0.25
  });
  const eyeMat = new THREE.MeshLambertMaterial({ color: 0x111118 });
  const eyeShineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), furMat);
  torso.scale.set(1.0, 1.15, 0.88);
  torso.position.y = 0.65;
  group.add(torso);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), bellyMat);
  belly.scale.set(0.95, 1.05, 0.65);
  belly.position.set(0, 0.62, 0.25);
  group.add(belly);

  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.085, 8, 18), sashMat);
  sash.position.set(0, 0.68, 0.02);
  sash.rotation.set(Math.PI * 0.5, 0.45, 0.2);
  group.add(sash);

  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), accentMat);
    bead.position.set(
      Math.cos(angle) * 0.36,
      1.16 - Math.abs(Math.sin(angle)) * 0.05,
      Math.sin(angle) * 0.34
    );
    group.add(bead);
  }

  const head = new THREE.Group();
  head.position.set(0, 1.56, 0);
  group.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), furMat);
  head.add(cranium);

  const faceMask = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), bellyMat);
  faceMask.scale.set(1.02, 0.86, 0.72);
  faceMask.position.set(0, -0.05, 0.23);
  head.add(faceMask);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), furMat);
    ear.scale.set(1.0, 1.0, 0.45);
    ear.position.set(side * 0.46, 0.06, 0);
    head.add(ear);

    const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), bellyMat);
    innerEar.scale.set(1.0, 1.0, 0.4);
    innerEar.position.set(side * 0.46, 0.06, 0.04);
    head.add(innerEar);
  }

  // Cute sculpted nostrils + shiny button eyes
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8), eyeMat);
    eye.position.set(side * 0.16, 0.08, 0.4);
    head.add(eye);

    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.034, 6, 6), eyeShineMat);
    shine.position.set(side * 0.14 + 0.025, 0.11, 0.465);
    head.add(shine);

    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), eyeMat);
    nostril.position.set(side * 0.045, -0.02, 0.465);
    head.add(nostril);
  }

  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.12, 0.022, 6, 12, Math.PI),
    eyeMat
  );
  smile.position.set(0, -0.09, 0.43);
  smile.rotation.z = Math.PI;
  head.add(smile);

  let crown: THREE.Group | undefined;
  if (skin.hasCrown) {
    crown = new THREE.Group();
    crown.position.set(0, 0.44, 0);
    const crownMat = new THREE.MeshLambertMaterial({
      color: 0xffd54f,
      emissive: 0xaa6600,
      emissiveIntensity: 0.45
    });
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.22, 0.16, 8),
      crownMat
    );
    crown.add(band);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 5), crownMat);
      spike.position.set(Math.cos(a) * 0.21, 0.14, Math.sin(a) * 0.21);
      crown.add(spike);
    }
    head.add(crown);
  }

  const makeArm = (side: number): THREE.Group => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.56, 1.02, 0.04);

    const upperArm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.13, 0.62, 6, 10),
      furMat
    );
    upperArm.position.set(side * 0.12, -0.34, 0.14);
    upperArm.rotation.set(-0.35, 0, side * 0.25);
    armGroup.add(upperArm);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), bellyMat);
    palm.scale.set(1.05, 0.82, 1.15);
    palm.position.set(side * 0.22, -0.72, 0.3);
    armGroup.add(palm);

    return armGroup;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  group.add(leftArm, rightArm);

  return { group, head, leftArm, rightArm, crown };
}

/**
 * Creates a glowing stylized faceted crystal cluster for collectible nodes.
 */
export function createCrystalClusterMesh(
  tier: 'cyan' | 'purple' | 'gold'
): THREE.Group {
  const palette = {
    cyan: { color: 0x00e5ff, emissive: 0x0088aa, scale: 1.0 },
    purple: { color: 0xd500f9, emissive: 0x7b1fa2, scale: 1.18 },
    gold: { color: 0xffd54f, emissive: 0xff8f00, scale: 1.32 }
  }[tier];

  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({
    color: palette.color,
    emissive: palette.emissive,
    emissiveIntensity: 0.65
  });

  const mainShard = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.42 * palette.scale, 0),
    mat
  );
  mainShard.scale.set(0.75, 1.55, 0.75);
  mainShard.position.y = 0.55;
  g.add(mainShard);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const sub = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24 * palette.scale, 0),
      mat
    );
    sub.scale.set(0.7, 1.4, 0.7);
    sub.position.set(Math.cos(a) * 0.26, 0.34, Math.sin(a) * 0.26);
    sub.rotation.set(Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35);
    g.add(sub);
  }

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.62, 16),
    new THREE.MeshBasicMaterial({
      color: palette.color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.5
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);

  return g;
}

/**
 * The Spawn Mountain Peak & Safe Zone Playground for MONK PLUSH VR (V2 Epiphany Overhaul).
 */
export class MountainHub {
  public readonly group = new THREE.Group();
  public readonly colliders: ColliderBox[] = [];
  public readonly interactables: InteractableTarget[] = [];
  public readonly crystalNodes: CrystalNode[] = [];
  public readonly targetDummies: TargetDummyState[] = [];

  public readonly safeZoneCenter = new THREE.Vector3(0, 0, -2);
  public readonly safeZoneRadius = 23.5;

  // Interactive Beach Ball & Crystal Basketball Hoop!
  public readonly beachBallState: BeachBallState = {
    position: new THREE.Vector3(-2.6, 1.0, 2.4),
    velocity: new THREE.Vector3(0, 0, 0),
    radius: 0.92
  };
  private beachBallMesh!: THREE.Mesh;
  private beachBallDamageTarget!: DamageTarget;
  private hoopCenter = new THREE.Vector3(-5.8, 4.15, -2.6);
  private hoopRimMesh?: THREE.Mesh;
  private hoopFlashTimer = 0;
  private hoopScoreCooldown = 0;
  private prevBallY = 1.0;
  private beachBallHeld = false;
  private onHoopScore?: (pos: THREE.Vector3) => void;

  // Slap-Launch Cannon recoil animation
  private cannonBarrelGroup?: THREE.Group;
  private cannonMuzzleRing?: THREE.Mesh;
  private cannonFireAnim = 0;

  // Waterfall, Fireflies, Sun, Swaying Trees
  private waterfallTex?: THREE.CanvasTexture;
  private waterfallFoamPuffs: { mesh: THREE.Mesh; phase: number; baseR: number; angle: number }[] = [];
  private pondRipple?: THREE.Mesh;
  private fireflies: { mesh: THREE.Mesh; basePos: THREE.Vector3; phase: number; speed: number }[] = [];
  private swayingTrees: { group: THREE.Group; phase: number }[] = [];
  private sunHalo?: THREE.Mesh;
  private workshopStar?: THREE.Mesh;

  // Live Mirror Pose
  private mirrorPose: MirrorPose | null = null;

  private shopkeeperHead?: THREE.Group;
  private shopkeeperLeftArm?: THREE.Group;
  private shopkeeperRightArm?: THREE.Group;
  private floatingShopWeapons: THREE.Object3D[] = [];
  private upgradeRunes: THREE.Object3D[] = [];
  private sellBinCrystal?: THREE.Object3D;
  private mirrorAvatarHolder = new THREE.Group();
  private mirrorLeftArm?: THREE.Group;
  private mirrorRightArm?: THREE.Group;
  private mirrorHead?: THREE.Group;
  private currentMirrorSkin = '';

  private portalVortices: THREE.Object3D[] = [];
  private miniBiplane?: THREE.Group;
  private bossPortalChains = new THREE.Group();
  private bossPortalVortex = new THREE.Group();
  private bossPortalLightnings: THREE.Mesh[] = [];
  private bossCounterMesh?: THREE.Mesh;
  private lastBossCounterLevel = -1;
  private bossUnlockedVisual = false;

  private hardcoreLever?: THREE.Group;
  private hardcoreGlowMat?: THREE.MeshBasicMaterial;
  private safeZoneRingMesh?: THREE.Mesh;

  // V6: Hub Checkpoint Fast-Travel Warp Pad + Physical 3D Jukebox Music Button
  private warpCpGroup = new THREE.Group();
  private warpCpRing?: THREE.Mesh;
  private warpCpCrystal?: THREE.Mesh;
  private warpCpSignMesh?: THREE.Mesh;
  private lastWarpCpLevel: number = -1;
  private warpCpActive = false;

  private jukeboxSignMesh?: THREE.Mesh;
  private jukeboxNoteMesh?: THREE.Mesh;
  private musicVisualOn = true;

  private onTutorialTargetHit?: (hitCount: number, pos: THREE.Vector3) => void;
  private onPhysicalPadHit?: (padId: string, pos: THREE.Vector3) => void;
  public readonly physicalButtons: PhysicalArcadeButton[] = [];

  // Shared materials for lean Quest 3 draw calls
  private readonly woodMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getWoodPlankTexture(2)
  });
  private readonly darkWoodMat = new THREE.MeshLambertMaterial({
    color: 0xb8845a,
    map: getWoodPlankTexture(2)
  });
  private readonly grassMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getCartoonGrassTexture(8)
  });
  private readonly brightGrassMat = new THREE.MeshLambertMaterial({
    color: 0xd9ffd9,
    map: getCartoonGrassTexture(3)
  });
  private readonly rockMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getMountainRockTexture(true, 4)
  });
  private readonly snowMat = new THREE.MeshLambertMaterial({ color: 0xf4fbff });
  private readonly goldMat = new THREE.MeshLambertMaterial({
    color: 0xffd54f,
    emissive: 0x8a5a00,
    emissiveIntensity: 0.35
  });
  private readonly cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });

  constructor() {
    this.group.name = 'MountainHub';
    this.buildMountainPeakBase();
    this.buildSafeZoneDome();
    this.buildWelcomeBanner();
    this.buildWaterfallAndPond();
    this.buildPlaygroundToys();
    this.buildSlapLaunchCannon();
    this.buildCheckpointWarpPad();
    this.buildJukeboxMusicButton();
    this.buildNolansIdeaWorkshop();
    this.buildTutorialLane();
    this.buildMonkPlushShop();
    this.buildUpgradeStation();
    this.buildSafeZoneMirror();
    this.buildModePortals();
    this.buildFirefliesAndSun();
    this.buildSurroundingVistaPeaks();
  }

  public setOnTutorialTargetHit(
    cb: (hitCount: number, pos: THREE.Vector3) => void
  ): void {
    this.onTutorialTargetHit = cb;
  }

  public setOnHoopScore(cb: (pos: THREE.Vector3) => void): void {
    this.onHoopScore = cb;
  }

  public setOnPhysicalPadHit(
    cb: (padId: string, pos: THREE.Vector3) => void
  ): void {
    this.onPhysicalPadHit = cb;
  }

  public pressButton(padId: string): void {
    const btn = this.physicalButtons.find((b) => b.id === padId);
    if (btn) btn.pressAnim = 0.26;
  }

  public isWarpCheckpointActive(): boolean {
    return this.warpCpActive;
  }

  public setMusicVisualState(enabled: boolean): void {
    if (this.musicVisualOn === enabled) return;
    this.musicVisualOn = enabled;
    if (this.jukeboxSignMesh) {
      const mat = this.jukeboxSignMesh.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.map = makeSignTexture(
        enabled ? '🎵 MUSIC ON' : '🔇 MUSIC OFF',
        'SLAP OR SHOOT!',
        {
          bg: enabled ? '#1a237e' : '#37474f',
          border: enabled ? '#00e5ff' : '#ff8a80',
          titleColor: enabled ? '#ffea00' : '#cfd8dc',
          subtitleColor: '#ffffff',
          width: 768,
          height: 300
        }
      );
      mat.needsUpdate = true;
    }
  }

  public setMirrorPose(pose: MirrorPose | null): void {
    this.mirrorPose = pose;
  }

  public slapBeachBall(impulse: THREE.Vector3): void {
    if (this.beachBallHeld) return;
    this.beachBallState.velocity.add(impulse);
    // Clamp max playful launch speed so ball stays fun inside the mountain hub
    const maxSpeed = 24;
    if (this.beachBallState.velocity.length() > maxSpeed) {
      this.beachBallState.velocity.setLength(maxSpeed);
    }
    if (this.beachBallState.velocity.y < 4.5 && impulse.length() > 2) {
      this.beachBallState.velocity.y = Math.max(this.beachBallState.velocity.y, 5.2);
    }
  }

  /**
   * V7: Physical VR middle-finger Grip grab check for the Giant Plushie Beach Ball.
   */
  public tryGrabBeachBall(
    handWorldPos: THREE.Vector3,
    radius = 1.35
  ): boolean {
    if (handWorldPos.distanceTo(this.beachBallState.position) <= radius) {
      this.beachBallHeld = true;
      this.beachBallState.velocity.set(0, 0, 0);
      return true;
    }
    return false;
  }

  /**
   * V7: Smoothly positions the held Beach Ball right at Nolan's Monk Plush paw,
   * pausing gravity & bounce physics while held!
   */
  public holdBeachBallAt(handWorldPos: THREE.Vector3): void {
    this.beachBallHeld = true;
    const ball = this.beachBallState;
    const floorY = ball.radius + 0.14;
    const targetX = handWorldPos.x;
    const targetY = Math.max(floorY, handWorldPos.y + 0.18);
    const targetZ = handWorldPos.z;
    ball.position.lerp(new THREE.Vector3(targetX, targetY, targetZ), 0.55);
    ball.velocity.set(0, 0, 0);
    this.beachBallMesh.position.copy(ball.position);
    this.beachBallMesh.scale.set(1, 1, 1);
  }

  /**
   * V7: Releases the Beach Ball with boosted arm-throw velocity (1.35x, clamped <= 24 m/s)
   * so Nolan can physically carry & dunk/throw it into the Crystal Basketball Hoop!
   */
  public releaseBeachBall(throwVelocity: THREE.Vector3): void {
    this.beachBallHeld = false;
    const boosted = throwVelocity.clone().multiplyScalar(1.35);
    const maxSpeed = 24;
    if (boosted.length() > maxSpeed) {
      boosted.setLength(maxSpeed);
    }
    if (boosted.length() > 1.5 && boosted.y > -2) {
      boosted.y = Math.max(boosted.y, 2.2);
    }
    this.beachBallState.velocity.copy(boosted);
  }

  public isBeachBallHeld(): boolean {
    return this.beachBallHeld;
  }

  public getBeachBallPos(): THREE.Vector3 {
    return this.beachBallState.position.clone();
  }

  public getBeachBallState(): BeachBallState {
    return {
      position: this.beachBallState.position.clone(),
      velocity: this.beachBallState.velocity.clone(),
      radius: this.beachBallState.radius
    };
  }

  public triggerCannonFireAnim(): void {
    this.cannonFireAnim = 0.55;
  }

  public getDamageTargets(): DamageTarget[] {
    return [
      ...this.targetDummies.map((d) => d.damageTarget),
      ...this.physicalButtons.map((b) => b.damageTarget),
      this.beachBallDamageTarget
    ];
  }

  public getTutorialTargetsHitCount(): number {
    let count = 0;
    for (const d of this.targetDummies) {
      if (d.everHit) count++;
    }
    return count;
  }

  public resetTutorialTargets(): void {
    for (const d of this.targetDummies) {
      d.everHit = false;
      d.flipped = false;
      d.flipAngle = 0;
      d.resetTimer = 0;
      d.damageTarget.alive = true;
      d.damageTarget.hp = d.damageTarget.maxHp;
      d.pivot.rotation.x = 0;
    }
  }

  public isPointInSafeZone(pos: THREE.Vector3): boolean {
    const dx = pos.x - this.safeZoneCenter.x;
    const dz = pos.z - this.safeZoneCenter.z;
    return (
      dx * dx + dz * dz <= this.safeZoneRadius * this.safeZoneRadius &&
      pos.y >= -4 &&
      pos.y <= 22
    );
  }

  private buildMountainPeakBase(): void {
    const plateau = new THREE.Mesh(
      new THREE.CylinderGeometry(26, 30, 3.2, 24),
      this.grassMat
    );
    plateau.position.set(0, -1.6, -2);
    plateau.receiveShadow = true;
    this.group.add(plateau);

    const mountainBody = new THREE.Mesh(
      new THREE.CylinderGeometry(29.5, 48, 28, 16),
      this.rockMat
    );
    mountainBody.position.set(0, -17.2, -2);
    this.group.add(mountainBody);

    // Central bright sunny stone plaza mosaic
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(11.5, 12.2, 0.16, 16),
      new THREE.MeshLambertMaterial({ color: 0xffe8b5 })
    );
    plaza.position.set(0, 0.06, -2);
    plaza.receiveShadow = true;
    this.group.add(plaza);

    const compassRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.9, 24),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        side: THREE.DoubleSide
      })
    );
    compassRing.rotation.x = -Math.PI / 2;
    compassRing.position.set(0, 0.15, -2);
    this.group.add(compassRing);

    const northPath = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 0.14, 16),
      new THREE.MeshLambertMaterial({ color: 0xe6c88c })
    );
    northPath.position.set(0, 0.05, -17);
    northPath.receiveShadow = true;
    this.group.add(northPath);

    this.colliders.push(
      createBoxFromCenterSize(0, -1.5, -2, 52, 3.0, 50, 'ground', undefined, 'hub_plateau')
    );

    // Swaying stylized multi-tier pine trees + cheerful flower bushes
    const decorSpots = [
      [-20, -11],
      [-16, 15],
      [16, 15],
      [-8, 18],
      [9, 17],
      [21, -7]
    ];
    decorSpots.forEach(([tx, tz], idx) => {
      const tree = this.createCartoonPineTree(1.0 + ((Math.abs(tx) % 3) * 0.15));
      tree.position.set(tx, 0, tz);
      this.group.add(tree);
      this.swayingTrees.push({ group: tree, phase: idx * 1.1 });
      this.colliders.push(
        createBoxFromCenterSize(tx, 1.8, tz, 1.3, 3.6, 1.3, 'climb', undefined, `hub_tree_${tx}_${tz}`)
      );
    });

    // Cheerful blooming cartoon flower clusters around plaza edge
    const bushMat = new THREE.MeshLambertMaterial({ color: 0x2ecc71 });
    const petalColors = [0xff5252, 0xffeb3b, 0xff80ab, 0x00e5ff];
    const bushSpots: [number, number][] = [
      [-9.5, 9.5],
      [9.5, 9.5],
      [-14.5, 5.5],
      [14.5, 6.2],
      [-5.5, -15.5],
      [4.5, -15.5]
    ];
    bushSpots.forEach(([bx, bz], i) => {
      const bush = new THREE.Group();
      bush.position.set(bx, 0, bz);
      const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 7), bushMat);
      b1.scale.set(1.2, 0.78, 1.1);
      b1.position.y = 0.5;
      const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 6), bushMat);
      b2.position.set(0.7, 0.38, 0.3);
      bush.add(b1, b2);

      const fMat = new THREE.MeshBasicMaterial({
        color: petalColors[i % petalColors.length]
      });
      for (let f = 0; f < 3; f++) {
        const flower = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), fMat);
        flower.position.set(-0.35 + f * 0.42, 0.95 + (f % 2) * 0.14, 0.25);
        bush.add(flower);
      }
      this.group.add(bush);
    });

    // Decorative glowing cyan mountain crystals
    const rimCrystalSpots = [
      [-22, -4],
      [22, -4],
      [-12, 17],
      [13, 16]
    ];
    for (const [cx, cz] of rimCrystalSpots) {
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.1, 0),
        new THREE.MeshLambertMaterial({
          color: 0x00e5ff,
          emissive: 0x007799,
          emissiveIntensity: 0.55
        })
      );
      shard.scale.set(0.7, 2.0, 0.7);
      shard.position.set(cx, 1.4, cz);
      shard.rotation.z = cx < 0 ? 0.18 : -0.18;
      this.group.add(shard);
    }
  }

  /**
   * Cascading sunlit turquoise Waterfall + shimmering Pond right on the east-north edge
   * of Crystal Mountain Peak so it sparkles immediately from spawn!
   */
  private buildWaterfallAndPond(): void {
    const wfGroup = new THREE.Group();
    wfGroup.position.set(16.8, 0, -18.5);
    wfGroup.rotation.y = -Math.PI * 0.22;
    this.group.add(wfGroup);

    // Layered rocky cliff spring rising behind the waterfall
    const cliffRockA = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 5.2, 12.5, 8),
      this.rockMat
    );
    cliffRockA.position.set(0, 6.0, -3.2);
    wfGroup.add(cliffRockA);

    const cliffSnowCap = new THREE.Mesh(
      new THREE.CylinderGeometry(3.55, 3.65, 1.1, 8),
      this.snowMat
    );
    cliffSnowCap.position.set(0, 12.4, -3.2);
    wfGroup.add(cliffSnowCap);

    // Flanking side cliff boulders
    for (const side of [-1, 1]) {
      const sideRock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(2.6, 0),
        this.rockMat
      );
      sideRock.scale.set(0.9, 1.9, 0.9);
      sideRock.position.set(side * 3.1, 3.8, -1.6);
      wfGroup.add(sideRock);

      // Glowing cyan crystal spire framing the waterfall
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.95, 0),
        new THREE.MeshLambertMaterial({
          color: 0x00e5ff,
          emissive: 0x0088aa,
          emissiveIntensity: 0.6
        })
      );
      shard.scale.set(0.7, 2.2, 0.7);
      shard.position.set(side * 3.6, 2.1, 1.6);
      wfGroup.add(shard);
    }

    // Animated cascading waterfall sheet!
    this.waterfallTex = makeWaterfallTexture();
    const fallMat = new THREE.MeshBasicMaterial({
      map: this.waterfallTex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide
    });
    const waterfallMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 12.4), fallMat);
    waterfallMesh.position.set(0, 6.2, -0.35);
    waterfallMesh.rotation.x = -0.1;
    wfGroup.add(waterfallMesh);

    // Curved top water lip spilling over the cliff
    const topLip = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.1, 3.8, 10, 1, false, 0, Math.PI),
      fallMat
    );
    topLip.rotation.z = Math.PI / 2;
    topLip.position.set(0, 12.2, -1.4);
    wfGroup.add(topLip);

    // Shimmering turquoise Pond basin right below the waterfall!
    const pondBorder = new THREE.Mesh(
      new THREE.TorusGeometry(4.4, 0.48, 7, 18),
      this.rockMat
    );
    pondBorder.rotation.x = Math.PI / 2;
    pondBorder.position.set(0, 0.25, 2.4);
    wfGroup.add(pondBorder);

    const pondWater = new THREE.Mesh(
      new THREE.CircleGeometry(4.2, 20),
      new THREE.MeshBasicMaterial({
        color: 0x18e8ff,
        transparent: true,
        opacity: 0.82
      })
    );
    pondWater.rotation.x = -Math.PI / 2;
    pondWater.position.set(0, 0.19, 2.4);
    wfGroup.add(pondWater);

    this.pondRipple = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.65, 20),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide
      })
    );
    this.pondRipple.rotation.x = -Math.PI / 2;
    this.pondRipple.position.set(0, 0.24, 1.2);
    wfGroup.add(this.pondRipple);

    // Animated fluffy white splash mist puffs at waterfall base!
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.8
    });
    for (let i = 0; i < 7; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 6), foamMat);
      const angle = (i / 7) * Math.PI * 2;
      puff.position.set(Math.cos(angle) * 1.4, 0.6, 0.35 + Math.sin(angle) * 0.7);
      wfGroup.add(puff);
      this.waterfallFoamPuffs.push({ mesh: puff, phase: i * 0.9, baseR: 1.4, angle });
    }

    // Climbable collider on the cliff behind the waterfall
    this.colliders.push(
      createBoxFromCenterSize(18.5, 6.0, -20.5, 7.5, 12.2, 6.5, 'climb', undefined, 'hub_waterfall_cliff')
    );
  }

  /**
   * LIVE INTERACTIVE PHYSICS TOYS right at spawn:
   * 1) Giant bouncy Plushie Beach Ball (slap, bump, or shoot!)
   * 2) Glowing Crystal Basketball Hoop (+25 Crystals & confetti when scored!)
   */
  private buildPlaygroundToys(): void {
    // 1. GIANT PLUSHIE BEACH BALL
    this.beachBallMesh = new THREE.Mesh(
      new THREE.SphereGeometry(this.beachBallState.radius, 18, 14),
      new THREE.MeshLambertMaterial({
        map: makeBeachBallTexture(),
        emissive: 0x221122,
        emissiveIntensity: 0.15
      })
    );
    this.beachBallMesh.position.copy(this.beachBallState.position);
    this.beachBallMesh.castShadow = true;
    this.group.add(this.beachBallMesh);

    // Allow shooting the Beach Ball to punt it flying toward the hoop!
    this.beachBallDamageTarget = {
      id: 'hub_beach_ball',
      kind: 'target_dummy',
      team: 'neutral',
      position: this.beachBallState.position,
      radius: this.beachBallState.radius + 0.25,
      hp: 9999,
      maxHp: 9999,
      alive: true,
      onHit: (_dmg, hitPos) => {
        const pushDir = this.beachBallState.position
          .clone()
          .sub(hitPos)
          .normalize();
        // Gently nudge upward & playfully toward the hoop when shot!
        const toHoop = this.hoopCenter
          .clone()
          .sub(this.beachBallState.position)
          .normalize();
        const impulse = pushDir.multiplyScalar(7).addScaledVector(toHoop, 8.5);
        impulse.y = Math.max(8.5, impulse.y + 5.5);
        this.slapBeachBall(impulse);
      }
    };

    // 2. GLOWING CRYSTAL BASKETBALL HOOP at (-5.8, 0, -2.6) facing plaza center!
    const hoopGroup = new THREE.Group();
    hoopGroup.position.set(-6.4, 0, -3.2);
    hoopGroup.rotation.y = Math.PI * 0.25;
    this.group.add(hoopGroup);

    // Sturdy golden/wood pole
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.28, 5.2, 8),
      this.goldMat
    );
    pole.position.set(0, 2.6, -0.5);
    hoopGroup.add(pole);

    const poleBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 0.45, 8),
      this.darkWoodMat
    );
    poleBase.position.set(0, 0.22, -0.5);
    hoopGroup.add(poleBase);

    // Translucent cyan crystal backboard with neon orange square
    const backboard = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.2, 0.16),
      new THREE.MeshLambertMaterial({
        color: 0x80f0ff,
        emissive: 0x0088aa,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.85
      })
    );
    backboard.position.set(0, 4.9, 0);
    hoopGroup.add(backboard);

    const targetBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.85, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xff6d00, wireframe: true })
    );
    targetBox.position.set(0, 4.65, 0.04);
    hoopGroup.add(targetBox);

    // Glowing orange-gold Rim (generous 1.35m radius for joyful shots!)
    this.hoopRimMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.32, 0.11, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0xff6d00 })
    );
    this.hoopRimMesh.rotation.x = Math.PI / 2;
    this.hoopRimMesh.position.set(0, 4.15, 1.38);
    hoopGroup.add(this.hoopRimMesh);

    // Stylized glowing white mesh net cone
    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(1.24, 0.72, 1.4, 12, 3, true),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        wireframe: true,
        transparent: true,
        opacity: 0.85
      })
    );
    net.position.set(0, 3.45, 1.38);
    hoopGroup.add(net);

    // Crisp sign on top of backboard
    const hoopSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.95, 0.15),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('HOOP SHOT!', '+25 💎', {
          bg: '#004d66',
          border: '#ffd54f',
          titleColor: '#ffd54f',
          subtitleColor: '#ffffff'
        })
      })
    );
    hoopSign.position.set(0, 6.55, 0);
    hoopGroup.add(hoopSign);

    // Compute exact world center of the rim for score detection!
    hoopGroup.updateMatrixWorld(true);
    this.hoopCenter.set(0, 4.15, 1.38).applyMatrix4(hoopGroup.matrixWorld);

    this.colliders.push(
      createBoxFromCenterSize(-6.4, 2.5, -3.2, 1.2, 5.0, 1.2, 'wall', undefined, 'hub_hoop_pole')
    );
  }

  /**
   * GIANT RED SLAP-LAUNCH CANNON at the north-right edge of the Safe Zone!
   * Slapping / interacting blasts Nolan soaring across the canyon onto Pinepeak Slopes!
   */
  private buildSlapLaunchCannon(): void {
    const cGroup = new THREE.Group();
    cGroup.position.set(7.2, 0, -18.5);
    cGroup.rotation.y = 0.08;
    this.group.add(cGroup);

    const redCannonMat = new THREE.MeshLambertMaterial({
      color: 0xff1744,
      emissive: 0x660011,
      emissiveIntensity: 0.25
    });

    // Chunky wooden carriage + 2 cartoon wheels
    const carriage = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.85, 2.6),
      this.darkWoodMat
    );
    carriage.position.y = 0.72;
    cGroup.add(carriage);

    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.72, 0.72, 0.28, 12),
        this.woodMat
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.25, 0.72, 0);
      cGroup.add(wheel);

      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.34, 8),
        this.goldMat
      );
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 1.25, 0.72, 0);
      cGroup.add(hub);
    }

    // Articulated giant red cannon barrel aimed north & upward at 35°!
    this.cannonBarrelGroup = new THREE.Group();
    this.cannonBarrelGroup.position.set(0, 1.55, 0);
    this.cannonBarrelGroup.rotation.x = 0.52;
    cGroup.add(this.cannonBarrelGroup);

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.92, 3.6, 14),
      redCannonMat
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, -0.6);
    this.cannonBarrelGroup.add(barrel);

    // Golden bands + flared muzzle rim
    for (const bz of [-2.35, -0.9, 0.7]) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(bz < -2 ? 0.74 : 0.84, 0.11, 8, 16),
        this.goldMat
      );
      band.position.z = bz;
      this.cannonBarrelGroup.add(band);
    }

    // Glowing yellow star fuse spark at breech!
    const spark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28, 0),
      new THREE.MeshBasicMaterial({ color: 0xffea00 })
    );
    spark.position.set(0, 0.55, 1.35);
    this.cannonBarrelGroup.add(spark);

    // Muzzle blast ring (flashes when fired!)
    this.cannonMuzzleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.9, 0.22, 8, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffab00,
        transparent: true,
        opacity: 0
      })
    );
    this.cannonMuzzleRing.position.set(0, 0, -2.55);
    this.cannonBarrelGroup.add(this.cannonMuzzleRing);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.2, 0.18),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('LAUNCH CANNON!', 'BLAST OFF!', {
          bg: '#880e4f',
          border: '#ffd54f',
          titleColor: '#ffd54f',
          subtitleColor: '#ffffff'
        })
      })
    );
    sign.position.set(0, 3.85, 0.6);
    cGroup.add(sign);

    this.colliders.push(
      createBoxFromCenterSize(7.2, 1.3, -18.5, 2.8, 2.6, 3.2, 'wall', undefined, 'hub_cannon')
    );
    this.interactables.push({
      id: 'hub_launch_cannon',
      kind: 'portal',
      position: new THREE.Vector3(7.2, 1.5, -17.2),
      radius: 3.6,
      label: 'FIRE Slap-Launch Cannon! (Press E / Grip)',
      payload: {
        targetMode: 'adventure',
        isLaunchCannon: true,
        launchOrigin: new THREE.Vector3(7.2, 3.4, -21.5),
        launchVelocity: new THREE.Vector3(-2.5, 20.5, -31)
      }
    });
  }

  /**
   * V6: Glowing Gold "⚡ WARP TO CP" fast-travel pad right near the North Adventure archway!
   * Auto-hides when checkpointLevel === 0, and lights up when Nolan has reached CP 1, 2, or 3!
   */
  private buildCheckpointWarpPad(): void {
    this.warpCpGroup.position.set(-5.6, 0, -19.2);
    this.warpCpGroup.rotation.y = 0.12;
    this.warpCpGroup.visible = false;
    this.group.add(this.warpCpGroup);

    const padBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.45, 0.35, 16),
      this.goldMat
    );
    padBase.position.y = 0.18;
    this.warpCpGroup.add(padBase);

    const glowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.85, 20),
      new THREE.MeshBasicMaterial({
        color: 0xffea00,
        transparent: true,
        opacity: 0.78
      })
    );
    glowDisc.rotation.x = -Math.PI / 2;
    glowDisc.position.y = 0.38;
    this.warpCpGroup.add(glowDisc);

    this.warpCpRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.9, 0.14, 8, 22),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.88
      })
    );
    this.warpCpRing.rotation.x = Math.PI / 2;
    this.warpCpRing.position.y = 1.25;
    this.warpCpGroup.add(this.warpCpRing);

    this.warpCpCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.62, 0),
      new THREE.MeshBasicMaterial({ color: 0xffea00 })
    );
    this.warpCpCrystal.position.y = 2.4;
    this.warpCpGroup.add(this.warpCpCrystal);

    this.warpCpSignMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.35, 0.2),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('⚡ WARP TO CP 1', 'WALK IN!', {
          bg: '#4a148c',
          border: '#ffd54f',
          titleColor: '#ffea00',
          subtitleColor: '#80f0ff'
        })
      })
    );
    this.warpCpSignMesh.position.set(0, 3.85, -0.5);
    this.warpCpGroup.add(this.warpCpSignMesh);

    this.interactables.push({
      id: 'hub_warp_checkpoint',
      kind: 'portal',
      position: new THREE.Vector3(-5.6, 1.4, -19.2),
      radius: 3.0,
      label: '⚡ WARP TO CHECKPOINT!',
      payload: { warpToCheckpoint: true, autoEnter: true }
    });
  }

  /**
   * V6: Physical 3D Slappable / Shootable Jukebox Button right near spawn for instant VR music toggle!
   */
  private buildJukeboxMusicButton(): void {
    const jx = 4.4;
    const jz = 6.2;
    const jGroup = new THREE.Group();
    jGroup.position.set(jx, 0, jz);
    jGroup.rotation.y = -0.45;
    this.group.add(jGroup);

    // Colorful retro cartoon Jukebox pedestal
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 1.35, 1.25),
      new THREE.MeshLambertMaterial({ color: 0x3949ab })
    );
    body.position.y = 0.68;
    jGroup.add(body);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 0.2, 1.38),
      this.goldMat
    );
    trim.position.y = 1.38;
    jGroup.add(trim);

    // Big neon cyan/magenta 3D slappable/shootable arcade button!
    const btnCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.62, 0.34, 14),
      new THREE.MeshLambertMaterial({
        color: 0x00e5ff,
        emissive: 0x00b0ff,
        emissiveIntensity: 0.65
      })
    );
    btnCap.position.y = 1.62;
    jGroup.add(btnCap);

    // Bouncing golden music crystal hovering over jukebox
    this.jukeboxNoteMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshBasicMaterial({ color: 0xffea00 })
    );
    this.jukeboxNoteMesh.position.y = 2.35;
    jGroup.add(this.jukeboxNoteMesh);

    this.jukeboxSignMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 1.05, 0.14),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('🎵 MUSIC ON', 'SLAP OR SHOOT!', {
          bg: '#1a237e',
          border: '#00e5ff',
          titleColor: '#ffea00',
          subtitleColor: '#ffffff',
          width: 768,
          height: 300
        })
      })
    );
    this.jukeboxSignMesh.position.set(0, 3.1, -0.35);
    jGroup.add(this.jukeboxSignMesh);

    const worldPos = new THREE.Vector3(jx, 1.62, jz);
    this.physicalButtons.push({
      id: 'hub_btn_music',
      capMesh: btnCap,
      baseY: 1.62,
      pressAnim: 0,
      worldPos,
      damageTarget: {
        id: 'hub_btn_music',
        kind: 'target_dummy',
        team: 'neutral',
        position: worldPos,
        radius: 0.9,
        hp: 9999,
        maxHp: 9999,
        alive: true,
        onHit: (_dmg, hitPos) => {
          this.pressButton('hub_btn_music');
          this.onPhysicalPadHit?.('hub_btn_music', hitPos);
        }
      }
    });

    this.colliders.push(
      createBoxFromCenterSize(jx, 0.72, jz, 1.85, 1.44, 1.4, 'wall', undefined, 'hub_jukebox')
    );
    this.interactables.push({
      id: 'hub_btn_music',
      kind: 'shop',
      position: worldPos,
      radius: 2.2,
      label: '🎵 MUSIC ON / OFF',
      payload: { musicToggle: true }
    });
  }

  /**
   * Glowing Golden "NOLAN'S IDEA WORKSHOP" kiosk right near spawn!
   */
  private buildNolansIdeaWorkshop(): void {
    const kGroup = new THREE.Group();
    kGroup.position.set(-7.2, 0, 5.4);
    kGroup.rotation.y = Math.PI * 0.34;
    this.group.add(kGroup);

    // Golden counter base
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 1.1, 1.4),
      this.woodMat
    );
    base.position.y = 0.55;
    kGroup.add(base);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(5.0, 0.2, 1.6),
      this.goldMat
    );
    trim.position.y = 1.15;
    kGroup.add(trim);

    // Twin glowing cyan corner posts
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.18, 3.8, 8),
        this.goldMat
      );
      post.position.set(side * 2.25, 2.9, -0.35);
      kGroup.add(post);
    }

    // Crisp high-res Idea Cards Board!
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 2.85, 0.22),
      new THREE.MeshBasicMaterial({ map: makeIdeaWorkshopTexture() })
    );
    board.position.set(0, 2.85, -0.35);
    kGroup.add(board);

    // Neon canopy + spinning Golden Idea Star on top!
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.3, 1.9),
      new THREE.MeshLambertMaterial({
        color: 0x00e5ff,
        emissive: 0x006080,
        emissiveIntensity: 0.45
      })
    );
    canopy.position.set(0, 4.55, 0.15);
    kGroup.add(canopy);

    this.workshopStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: 0xffea00 })
    );
    this.workshopStar.position.set(0, 5.45, 0.15);
    kGroup.add(this.workshopStar);

    this.colliders.push(
      createBoxFromCenterSize(-7.2, 2.2, 5.4, 3.6, 4.4, 3.6, 'wall', undefined, 'hub_idea_workshop')
    );
  }

  private createCartoonPineTree(scale = 1): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.48, 2.2, 7),
      this.darkWoodMat
    );
    trunk.position.y = 1.1;
    g.add(trunk);

    const leafMat = new THREE.MeshLambertMaterial({ color: 0x26a65b });
    const leafTopMat = new THREE.MeshLambertMaterial({ color: 0x43c574 });
    const tiers = [
      { y: 2.6, r: 2.0, h: 2.3, mat: leafMat },
      { y: 4.1, r: 1.55, h: 2.0, mat: leafTopMat },
      { y: 5.3, r: 1.0, h: 1.6, mat: this.snowMat }
    ];
    for (const t of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 8), t.mat);
      cone.position.y = t.y;
      g.add(cone);
    }
    g.scale.setScalar(scale);
    return g;
  }

  private buildSafeZoneDome(): void {
    // Crisp flush ground-level glowing Safe Zone Ring (ZERO eye-level dome/rings blocking VR vision!)
    const ringGeo = new THREE.RingGeometry(
      this.safeZoneRadius - 0.55,
      this.safeZoneRadius + 0.12,
      48
    );
    this.safeZoneRingMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78
      })
    );
    this.safeZoneRingMesh.rotation.x = -Math.PI / 2;
    this.safeZoneRingMesh.position.set(
      this.safeZoneCenter.x,
      0.05,
      this.safeZoneCenter.z
    );
    this.group.add(this.safeZoneRingMesh);

    // Subtle secondary golden ground trim ring flush with terrain
    const goldGroundRing = new THREE.Mesh(
      new THREE.RingGeometry(
        this.safeZoneRadius + 0.12,
        this.safeZoneRadius + 0.42,
        48
      ),
      new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.6
      })
    );
    goldGroundRing.rotation.x = -Math.PI / 2;
    goldGroundRing.position.set(
      this.safeZoneCenter.x,
      0.045,
      this.safeZoneCenter.z
    );
    this.group.add(goldGroundRing);

    // Low perimeter crystal marker posts around the Safe Zone rim (never blocking eye-level sky!)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (Math.abs(Math.sin(a) + 1) < 0.15) continue;
      const px = this.safeZoneCenter.x + Math.cos(a) * this.safeZoneRadius;
      const pz = this.safeZoneCenter.z + Math.sin(a) * this.safeZoneRadius;
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.32, 1.35, 6),
        this.goldMat
      );
      post.position.set(px, 0.68, pz);
      this.group.add(post);

      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        this.cyanGlowMat
      );
      orb.position.set(px, 1.55, pz);
      this.group.add(orb);
    }

    this.colliders.push(
      createBoxFromCenterSize(
        this.safeZoneCenter.x,
        6,
        this.safeZoneCenter.z,
        this.safeZoneRadius * 1.9,
        14,
        this.safeZoneRadius * 1.9,
        'safezone',
        undefined,
        'hub_safezone'
      )
    );
  }

  private buildWelcomeBanner(): void {
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 0, -7.2);
    this.group.add(archGroup);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.58, 6.2, 8),
        this.woodMat
      );
      post.position.set(side * 5.2, 3.1, 0);
      post.castShadow = true;
      archGroup.add(post);

      const cap = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.7, 0),
        this.cyanGlowMat
      );
      cap.position.set(side * 5.2, 6.65, 0);
      archGroup.add(cap);

      this.colliders.push(
        createBoxFromCenterSize(
          side * 5.2,
          3.1,
          -7.2,
          1.2,
          6.2,
          1.2,
          'climb',
          undefined,
          `welcome_post_${side}`
        )
      );
    }

    const tex = makeSignTexture(
      'MONK PLUSH VR',
      'BY NOLAN',
      {
        bg: '#5e3518',
        border: '#ffd54f',
        titleColor: '#fffde7',
        subtitleColor: '#69f0ff',
        width: 1280,
        height: 360
      }
    );
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(10.8, 2.7, 0.45),
      [
        this.darkWoodMat,
        this.darkWoodMat,
        this.darkWoodMat,
        this.darkWoodMat,
        new THREE.MeshBasicMaterial({ map: tex }),
        new THREE.MeshBasicMaterial({ map: tex })
      ]
    );
    board.position.set(0, 5.4, 0);
    archGroup.add(board);
  }

  private buildTutorialLane(): void {
    const rampGroup = new THREE.Group();
    this.group.add(rampGroup);

    const steps = [
      { z: 4.0, y: 0.25, h: 0.5 },
      { z: 2.6, y: 0.6, h: 1.2 },
      { z: 1.2, y: 0.95, h: 1.9 },
      { z: -0.4, y: 0.95, h: 1.9 }
    ];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const mat = i % 2 === 0 ? this.brightGrassMat : this.woodMat;
      const block = new THREE.Mesh(new THREE.BoxGeometry(3.8, s.h, 1.5), mat);
      block.position.set(6.2, s.y, s.z);
      block.receiveShadow = true;
      rampGroup.add(block);
      this.colliders.push(
        createBoxFromCenterSize(
          6.2,
          s.y,
          s.z,
          3.8,
          s.h,
          1.5,
          'climb',
          undefined,
          `tutorial_ramp_${i}`
        )
      );
    }

    const rampSignTex = makeSignTexture(
      'SLAP GROUND!',
      'MOVE & CLIMB',
      {
        bg: '#1c4d5c',
        border: '#00e5ff',
        titleColor: '#ffffff',
        subtitleColor: '#ffd54f'
      }
    );
    const rampSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.4, 0.18),
      new THREE.MeshBasicMaterial({ map: rampSignTex })
    );
    rampSign.position.set(6.2, 3.2, 0.2);
    rampSign.rotation.y = -0.35;
    this.group.add(rampSign);

    const signPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.14, 2.2, 6),
      this.darkWoodMat
    );
    signPole.position.set(6.2, 2.0, 0.2);
    this.group.add(signPole);

    const starterPositions: [number, number, number][] = [
      [6.2, 1.22, 2.6],
      [6.2, 1.92, -0.3],
      [7.4, 0.05, -2.8]
    ];
    starterPositions.forEach(([cx, cy, cz], idx) => {
      const id = `crystal_hub_starter_${idx}`;
      const mesh = createCrystalClusterMesh('cyan');
      mesh.position.set(cx, cy, cz);
      this.group.add(mesh);
      const pos = new THREE.Vector3(cx, cy + 0.55, cz);
      this.crystalNodes.push({
        id,
        mesh,
        position: pos,
        value: 5,
        tier: 'cyan',
        collected: false,
        respawnTimer: 0,
        popAnim: 0,
        baseY: cy,
        phase: idx * 1.4
      });
      this.interactables.push({
        id,
        kind: 'crystal',
        position: pos,
        radius: 1.85,
        label: 'Grab Cyan Crystal (+5)',
        payload: { value: 5, tier: 'cyan', nodeId: id }
      });
    });

    // 2. GLOWING CRYSTAL SELL BIN
    const binGroup = new THREE.Group();
    binGroup.position.set(8.4, 0, -5.5);
    this.group.add(binGroup);

    const binBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.05, 1.25, 8),
      new THREE.MeshLambertMaterial({ color: 0x263238 })
    );
    binBase.position.y = 0.62;
    binGroup.add(binBase);

    const binRim = new THREE.Mesh(
      new THREE.TorusGeometry(1.32, 0.14, 8, 16),
      this.goldMat
    );
    binRim.rotation.x = Math.PI / 2;
    binRim.position.y = 1.26;
    binGroup.add(binRim);

    const binGlowCore = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.15, 0.15, 12),
      this.cyanGlowMat
    );
    binGlowCore.position.y = 1.18;
    binGroup.add(binGlowCore);

    this.sellBinCrystal = createCrystalClusterMesh('gold');
    this.sellBinCrystal.position.y = 1.55;
    this.sellBinCrystal.scale.setScalar(0.85);
    binGroup.add(this.sellBinCrystal);

    const sellSignTex = makeSignTexture(
      'SELL CRYSTALS',
      'BONUS 💎',
      {
        bg: '#4a2b0f',
        border: '#ffd54f',
        titleColor: '#ffd54f',
        subtitleColor: '#a7ffeb'
      }
    );
    const sellSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 1.1, 0.15),
      new THREE.MeshBasicMaterial({ map: sellSignTex })
    );
    sellSign.position.set(0, 3.05, -0.4);
    sellSign.rotation.y = -0.5;
    binGroup.add(sellSign);

    this.colliders.push(
      createBoxFromCenterSize(8.4, 0.65, -5.5, 2.4, 1.3, 2.4, 'wall', undefined, 'tutorial_sell_bin')
    );
    this.interactables.push({
      id: 'hub_tutorial_sell_bin',
      kind: 'tutorial_sell',
      position: new THREE.Vector3(8.4, 1.2, -5.5),
      radius: 3.2,
      label: 'Crystal Sell Bin (Press E / Grip)'
    });

    // 3. SHOOTING GALLERY with 3 Pop-Up Target Dummies
    const galleryGroup = new THREE.Group();
    galleryGroup.position.set(12.2, 0, -12.6);
    galleryGroup.rotation.y = -0.55;
    this.group.add(galleryGroup);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 3.6, 0.45),
      this.woodMat
    );
    backWall.position.set(0, 1.8, -1.5);
    galleryGroup.add(backWall);

    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 0.9, 0.9),
      this.darkWoodMat
    );
    counter.position.set(0, 0.45, 0.8);
    galleryGroup.add(counter);

    const gallerySignTex = makeSignTexture(
      'SHOOT TARGETS!',
      'POP ALL 3',
      {
        bg: '#7b1f1f',
        border: '#ffeb3b',
        titleColor: '#ffffff',
        subtitleColor: '#ffeb3b'
      }
    );
    const gallerySign = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 1.35, 0.2),
      new THREE.MeshBasicMaterial({ map: gallerySignTex })
    );
    gallerySign.position.set(0, 4.1, -1.2);
    galleryGroup.add(gallerySign);

    galleryGroup.updateMatrixWorld(true);
    const dummyOffsets = [-2.4, 0, 2.4];
    const targetColors = [0xff5252, 0xffab00, 0x00e5ff];

    dummyOffsets.forEach((ox, idx) => {
      const pivot = new THREE.Group();
      pivot.position.set(ox, 0.9, -0.3);
      galleryGroup.add(pivot);

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 1.0, 6),
        this.darkWoodMat
      );
      stem.position.y = 0.5;
      pivot.add(stem);

      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.68, 0.24, 16),
        new THREE.MeshLambertMaterial({ color: targetColors[idx] })
      );
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 1.25;
      pivot.add(disc);

      const innerWhite = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 0.27, 16),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      innerWhite.rotation.x = Math.PI / 2;
      innerWhite.position.y = 1.25;
      pivot.add(innerWhite);

      const bullseye = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.3, 12),
        new THREE.MeshBasicMaterial({ color: 0xff1744 })
      );
      bullseye.rotation.x = Math.PI / 2;
      bullseye.position.y = 1.25;
      pivot.add(bullseye);

      const hitRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.85, 0.09, 6, 16),
        new THREE.MeshBasicMaterial({
          color: 0xffeb3b,
          transparent: true,
          opacity: 0
        })
      );
      hitRing.position.y = 1.25;
      pivot.add(hitRing);

      const localCenter = new THREE.Vector3(ox, 2.15, -0.3);
      const worldPos = localCenter.applyMatrix4(galleryGroup.matrixWorld);

      const dummyId = `tutorial_dummy_${idx}`;
      const dummyState: TargetDummyState = {
        id: dummyId,
        pivot,
        hitRing,
        worldPos,
        flipped: false,
        flipAngle: 0,
        resetTimer: 0,
        sparkTimer: 0,
        everHit: false,
        damageTarget: {
          id: dummyId,
          kind: 'target_dummy',
          team: 'neutral',
          position: worldPos,
          radius: 0.95,
          hp: 10,
          maxHp: 10,
          alive: true,
          onHit: (_damage, hitPos) => {
            if (dummyState.flipped) return;
            dummyState.flipped = true;
            dummyState.everHit = true;
            dummyState.resetTimer = 3.2;
            dummyState.sparkTimer = 0.65;
            dummyState.damageTarget.alive = false;
            this.onTutorialTargetHit?.(this.getTutorialTargetsHitCount(), hitPos);
          }
        }
      };
      this.targetDummies.push(dummyState);
    });

    this.colliders.push(
      createBoxFromCenterSize(12.2, 1.8, -12.6, 6.2, 3.6, 3.2, 'wall', undefined, 'hub_shooting_gallery')
    );
  }

  private buildMonkPlushShop(): void {
    const shopGroup = new THREE.Group();
    shopGroup.position.set(-13.2, 0, -1.5);
    shopGroup.rotation.y = Math.PI * 0.42;
    this.group.add(shopGroup);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.3, 4.6), this.darkWoodMat);
    deck.position.y = 0.15;
    shopGroup.add(deck);

    const back = new THREE.Mesh(new THREE.BoxGeometry(7.0, 3.8, 0.35), this.woodMat);
    back.position.set(0, 2.0, -2.0);
    shopGroup.add(back);

    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.8, 4.2), this.woodMat);
      sideWall.position.set(side * 3.35, 2.0, 0);
      shopGroup.add(sideWall);
    }

    const counter = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.15, 1.0), this.darkWoodMat);
    counter.position.set(0, 0.72, 1.45);
    shopGroup.add(counter);

    for (let i = 0; i < 7; i++) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(1.08, 0.25, 5.2),
        new THREE.MeshLambertMaterial({ color: i % 2 === 0 ? 0xff5252 : 0xfff8e1 })
      );
      stripe.position.set(-3.24 + i * 1.08, 4.15, 0.25);
      stripe.rotation.x = 0.14;
      shopGroup.add(stripe);
    }

    const shopSignTex = makeSignTexture(
      'GEAR SHOP',
      'SLAP OR SHOOT BUTTONS!',
      {
        bg: '#4d260b',
        border: '#ffd54f',
        titleColor: '#ffd54f',
        subtitleColor: '#ffffff'
      }
    );
    const shopSign = new THREE.Mesh(
      new THREE.BoxGeometry(6.6, 1.45, 0.25),
      new THREE.MeshBasicMaterial({ map: shopSignTex })
    );
    shopSign.position.set(0, 5.15, 1.9);
    shopGroup.add(shopSign);

    const shopkeeper = createLeglessMonkPlushMesh(MONK_SKINS[0]);
    shopkeeper.group.position.set(0, 0.9, -0.2);
    shopkeeper.group.scale.setScalar(1.38);
    shopGroup.add(shopkeeper.group);
    this.shopkeeperHead = shopkeeper.head;
    this.shopkeeperLeftArm = shopkeeper.leftArm;
    this.shopkeeperRightArm = shopkeeper.rightArm;

    const weaponColors = [0xffeb3b, 0x00e5ff, 0xe040fb];
    weaponColors.forEach((col, i) => {
      const display = new THREE.Group();
      const barrel = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.22, 0.22),
        new THREE.MeshLambertMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.45
        })
      );
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.35, 0.18),
        this.darkWoodMat
      );
      handle.position.set(-0.22, -0.22, 0);
      display.add(barrel, handle);
      display.position.set(-2.1 + i * 2.1, 2.2, 1.45);
      shopGroup.add(display);
      this.floatingShopWeapons.push(display);
    });

    const crateMat = new THREE.MeshLambertMaterial({ color: 0xb37b3c });
    for (let i = 0; i < 2; i++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.9), crateMat);
      crate.position.set(-2.6, 0.55 + i * 0.76, 2.3);
      shopGroup.add(crate);
    }

    const grenadeMat = new THREE.MeshLambertMaterial({
      color: 0x64dd17,
      emissive: 0x1b5e20,
      emissiveIntensity: 0.3
    });
    const smokeMat = new THREE.MeshLambertMaterial({
      color: 0x80deea,
      emissive: 0x006064,
      emissiveIntensity: 0.3
    });
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), grenadeMat);
      g.position.set(1.6 + i * 0.38, 1.46, 1.5);
      shopGroup.add(g);

      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.32, 8), smokeMat);
      s.position.set(-2.4 + i * 0.34, 1.48, 1.5);
      shopGroup.add(s);
    }

    const interactRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.5, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd54f, side: THREE.DoubleSide })
    );
    interactRing.rotation.x = -Math.PI / 2;
    interactRing.position.set(0, 0.16, 3.15);
    shopGroup.add(interactRing);

    shopGroup.updateMatrixWorld(true);

    // 5 BIG, COLORFUL PHYSICAL 3D ARCADE BUTTONS right on the shop counter front!
    // Nolan can SLAP with palms, SHOOT with his gun, OR GRIP to buy INSTANTLY (zero VR popups!)
    const shopButtons: {
      id: string;
      title: string;
      price: string;
      cost: number;
      action: 'ammo' | 'grenade' | 'smoke' | 'scout' | 'heal';
      color: number;
      borderHex: string;
    }[] = [
      { id: 'shop_btn_ammo', title: '🔫 AMMO', price: '10💎', cost: 10, action: 'ammo', color: 0xffc107, borderHex: '#ffea00' },
      { id: 'shop_btn_grenade', title: '💣 GRENADE', price: '15💎', cost: 15, action: 'grenade', color: 0x76ff03, borderHex: '#b2ff59' },
      { id: 'shop_btn_smoke', title: '💨 SMOKE', price: '15💎', cost: 15, action: 'smoke', color: 0x00e5ff, borderHex: '#80f0ff' },
      { id: 'shop_btn_scout', title: '🦴 SCOUT BONE', price: '15💎', cost: 15, action: 'scout', color: 0xff9100, borderHex: '#ffd180' },
      { id: 'shop_btn_heal', title: '❤️ HEAL', price: '15💎', cost: 15, action: 'heal', color: 0xff4081, borderHex: '#ff80ab' }
    ];

    shopButtons.forEach((cfg, idx) => {
      const bx = -2.5 + idx * 1.25;
      const bz = 2.05;

      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.54, 1.05, 10),
        this.darkWoodMat
      );
      ped.position.set(bx, 0.52, bz);
      shopGroup.add(ped);

      const capMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.44, 0.28, 12),
        new THREE.MeshLambertMaterial({
          color: cfg.color,
          emissive: cfg.color,
          emissiveIntensity: 0.45
        })
      );
      capMesh.position.set(bx, 1.16, bz);
      shopGroup.add(capMesh);

      const miniSign = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.62, 0.08),
        new THREE.MeshBasicMaterial({
          map: makeSignTexture(cfg.title, cfg.price, {
            bg: '#231438',
            border: cfg.borderHex,
            titleColor: '#ffffff',
            subtitleColor: '#ffd54f',
            width: 512,
            height: 280
          })
        })
      );
      miniSign.position.set(bx, 1.78, bz - 0.12);
      shopGroup.add(miniSign);

      const worldPos = new THREE.Vector3(bx, 1.25, bz).applyMatrix4(
        shopGroup.matrixWorld
      );

      const dmgTarget: DamageTarget = {
        id: cfg.id,
        kind: 'target_dummy',
        team: 'neutral',
        position: worldPos,
        radius: 0.65,
        hp: 9999,
        maxHp: 9999,
        alive: true,
        onHit: (_dmg, hitPos) => {
          this.pressButton(cfg.id);
          this.onPhysicalPadHit?.(cfg.id, hitPos);
        }
      };

      this.physicalButtons.push({
        id: cfg.id,
        capMesh,
        baseY: 1.16,
        pressAnim: 0,
        worldPos,
        damageTarget: dmgTarget
      });

      this.interactables.push({
        id: cfg.id,
        kind: 'shop',
        position: worldPos,
        radius: 1.45,
        label: `${cfg.title} (${cfg.price})`,
        payload: { shopAction: cfg.action, cost: cfg.cost, instantBuy: true }
      });
    });

    const interactPos = new THREE.Vector3(0, 1.2, 3.35).applyMatrix4(
      shopGroup.matrixWorld
    );

    this.colliders.push(
      createBoxFromCenterSize(-13.2, 2.2, -1.5, 5.4, 4.4, 6.8, 'wall', undefined, 'hub_shop_cabin')
    );
    this.interactables.push({
      id: 'hub_shop',
      kind: 'shop',
      position: interactPos,
      radius: 2.2,
      label: 'GEAR SHOP'
    });
  }

  private buildUpgradeStation(): void {
    const upgGroup = new THREE.Group();
    upgGroup.position.set(-11.2, 0, -10.8);
    upgGroup.rotation.y = Math.PI * 0.25;
    this.group.add(upgGroup);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 0.65, 8), this.rockMat);
    base.position.y = 0.32;
    upgGroup.add(base);

    const anvilBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 1.0, 0.95, 6),
      new THREE.MeshLambertMaterial({ color: 0x4a148c })
    );
    anvilBase.position.y = 1.1;
    upgGroup.add(anvilBase);

    const anvilTop = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.55, 0.95),
      new THREE.MeshLambertMaterial({
        color: 0xe040fb,
        emissive: 0x7b1fa2,
        emissiveIntensity: 0.55
      })
    );
    anvilTop.position.y = 1.75;
    upgGroup.add(anvilTop);

    for (let i = 0; i < 2; i++) {
      const runeRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.55 + i * 0.35, 0.075, 6, 24),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0xffd54f : 0x00e5ff,
          transparent: true,
          opacity: 0.85
        })
      );
      runeRing.position.y = 2.0 + i * 0.3;
      runeRing.rotation.x = Math.PI * (0.4 + i * 0.25);
      upgGroup.add(runeRing);
      this.upgradeRunes.push(runeRing);
    }

    const badgeHolder = new THREE.Group();
    badgeHolder.position.y = 2.75;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.goldMat);
      badge.position.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
      badgeHolder.add(badge);
    }
    upgGroup.add(badgeHolder);
    this.upgradeRunes.push(badgeHolder);

    // GIANT GLOWING GREEN 3D "⚡ UPGRADE" ARCADE BUTTON right atop the forge!
    const upgBtnCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.05, 0.42, 16),
      new THREE.MeshLambertMaterial({
        color: 0x00e676,
        emissive: 0x00c853,
        emissiveIntensity: 0.65
      })
    );
    upgBtnCap.position.y = 2.18;
    upgGroup.add(upgBtnCap);

    const upgSignTex = makeSignTexture(
      '⚡ UPGRADE',
      'SLAP OR SHOOT!',
      {
        bg: '#1b5e20',
        border: '#00ff88',
        titleColor: '#ffea00',
        subtitleColor: '#ffffff'
      }
    );
    const upgSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.3, 0.2),
      new THREE.MeshBasicMaterial({ map: upgSignTex })
    );
    upgSign.position.set(0, 4.15, -0.6);
    upgGroup.add(upgSign);

    upgGroup.updateMatrixWorld(true);
    const upgBtnWorldPos = new THREE.Vector3(0, 2.2, 0).applyMatrix4(upgGroup.matrixWorld);
    this.physicalButtons.push({
      id: 'hub_upgrade_station',
      capMesh: upgBtnCap,
      baseY: 2.18,
      pressAnim: 0,
      worldPos: upgBtnWorldPos,
      damageTarget: {
        id: 'hub_upgrade_station',
        kind: 'target_dummy',
        team: 'neutral',
        position: upgBtnWorldPos,
        radius: 1.25,
        hp: 9999,
        maxHp: 9999,
        alive: true,
        onHit: (_dmg, hitPos) => {
          this.pressButton('hub_upgrade_station');
          this.onPhysicalPadHit?.('hub_upgrade_station', hitPos);
        }
      }
    });

    this.colliders.push(
      createBoxFromCenterSize(-11.2, 1.1, -10.8, 3.2, 2.2, 3.2, 'wall', undefined, 'hub_upgrade_station')
    );
    this.interactables.push({
      id: 'hub_upgrade_station',
      kind: 'upgrade',
      position: new THREE.Vector3(-11.2, 1.8, -10.8),
      radius: 3.8,
      label: '⚡ UPGRADE GUN!',
      payload: { instantUpgrade: true }
    });
  }

  private buildSafeZoneMirror(): void {
    const mirrorGroup = new THREE.Group();
    mirrorGroup.position.set(12.6, 0, -2.0);
    mirrorGroup.rotation.y = -Math.PI * 0.45;
    this.group.add(mirrorGroup);

    const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.4, 0.4), this.goldMat);
    frameOuter.position.y = 2.3;
    mirrorGroup.add(frameOuter);

    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(3.1, 3.7),
      new THREE.MeshLambertMaterial({
        color: 0xb3e5fc,
        emissive: 0x0277bd,
        emissiveIntensity: 0.35
      })
    );
    glass.position.set(0, 2.3, 0.22);
    mirrorGroup.add(glass);

    this.mirrorAvatarHolder.position.set(0, 0.55, 0.55);
    mirrorGroup.add(this.mirrorAvatarHolder);
    this.rebuildMirrorAvatar('classic');

    const step = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 1.4), this.woodMat);
    step.position.set(0, 0.17, 0.45);
    mirrorGroup.add(step);

    const mirrorSignTex = makeSignTexture(
      'MIRROR',
      'SWAP SKINS!',
      {
        bg: '#01579b',
        border: '#ffd54f',
        titleColor: '#ffffff',
        subtitleColor: '#ffd54f'
      }
    );
    const mirrorSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 1.15, 0.18),
      new THREE.MeshBasicMaterial({ map: mirrorSignTex })
    );
    mirrorSign.position.set(0, 5.05, 0.1);
    mirrorGroup.add(mirrorSign);

    this.colliders.push(
      createBoxFromCenterSize(12.6, 2.2, -2.0, 2.0, 4.5, 4.0, 'wall', undefined, 'hub_mirror')
    );
    this.interactables.push({
      id: 'hub_skin_mirror',
      kind: 'skin_mirror',
      position: new THREE.Vector3(11.0, 1.3, -2.0),
      radius: 3.4,
      label: 'Monk Plush Mirror & Skins (Press E)'
    });
  }

  private rebuildMirrorAvatar(skinId: string): void {
    if (this.currentMirrorSkin === skinId) return;
    this.currentMirrorSkin = skinId;
    while (this.mirrorAvatarHolder.children.length > 0) {
      this.mirrorAvatarHolder.remove(this.mirrorAvatarHolder.children[0]);
    }
    const skin = MONK_SKINS.find((s) => s.id === skinId) ?? MONK_SKINS[0];
    const plush = createLeglessMonkPlushMesh(skin);
    plush.group.scale.setScalar(1.18);
    this.mirrorAvatarHolder.add(plush.group);
    this.mirrorHead = plush.head;
    this.mirrorLeftArm = plush.leftArm;
    this.mirrorRightArm = plush.rightArm;
  }

  private buildModePortals(): void {
    // 1. NORTH ARCHWAY: CRYSTAL MOUNTAIN ADVENTURE
    const advGroup = new THREE.Group();
    advGroup.position.set(0, 0, -23.5);
    this.group.add(advGroup);

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.6, 0.78, 6.2, 8),
        this.rockMat
      );
      pillar.position.set(side * 4.4, 3.1, 0);
      advGroup.add(pillar);

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.85, 0),
        this.cyanGlowMat
      );
      crystal.position.set(side * 4.4, 6.8, 0);
      advGroup.add(crystal);

      this.colliders.push(
        createBoxFromCenterSize(side * 4.4, 3.1, -23.5, 1.5, 6.2, 1.5, 'climb', undefined, `adv_pillar_${side}`)
      );
    }

    const advSignTex = makeSignTexture(
      'ADVENTURE',
      'LEVELS 1–100',
      {
        bg: '#004d40',
        border: '#00e5ff',
        titleColor: '#ffffff',
        subtitleColor: '#ffd54f',
        width: 1280,
        height: 340
      }
    );
    const advBoard = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 2.2, 0.4),
      new THREE.MeshBasicMaterial({ map: advSignTex })
    );
    advBoard.position.set(0, 5.7, 0);
    advGroup.add(advBoard);

    this.interactables.push({
      id: 'portal_adventure',
      kind: 'portal',
      position: new THREE.Vector3(0, 1.5, -22.2),
      radius: 4.0,
      label: 'WALK OUT → Crystal Mountain Adventure (Lv 1–100)',
      payload: { targetMode: 'adventure', autoEnter: true }
    });

    // 2. WEST PORTAL: RED VS BLUE: RUNWAY SKY WAR
    const skyGroup = new THREE.Group();
    skyGroup.position.set(-20.2, 0, 4.2);
    skyGroup.rotation.y = Math.PI * 0.56;
    this.group.add(skyGroup);

    const redMat = new THREE.MeshLambertMaterial({ color: 0xe53935 });
    const blueMat = new THREE.MeshLambertMaterial({ color: 0x1e88e5 });
    for (let i = 0; i < 6; i++) {
      const leftBlock = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.95, 0.95),
        i % 2 === 0 ? redMat : blueMat
      );
      leftBlock.position.set(-2.5, 0.48 + i * 0.95, 0);
      skyGroup.add(leftBlock);

      const rightBlock = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.95, 0.95),
        i % 2 === 0 ? blueMat : redMat
      );
      rightBlock.position.set(2.5, 0.48 + i * 0.95, 0);
      skyGroup.add(rightBlock);
    }

    for (let i = 0; i < 7; i++) {
      const topBlock = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 0.9, 1.0),
        i % 2 === 0 ? redMat : blueMat
      );
      topBlock.position.set(-2.76 + i * 0.92, 6.1, 0);
      skyGroup.add(topBlock);
    }

    const skyVortex = this.createPortalVortex(0x2979ff, 0xff1744, 2.05);
    skyVortex.position.set(0, 2.9, 0);
    skyGroup.add(skyVortex);
    this.portalVortices.push(skyVortex);

    this.miniBiplane = this.createMiniBiplane();
    this.miniBiplane.position.set(0, 7.6, 0);
    skyGroup.add(this.miniBiplane);

    const skySignTex = makeSignTexture(
      'RED VS BLUE',
      'PLANES & GATLING!',
      {
        bg: '#1a237e',
        border: '#ff5252',
        titleColor: '#ffffff',
        subtitleColor: '#ffd54f',
        width: 1152,
        height: 320
      }
    );
    const skySign = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.65, 0.25),
      new THREE.MeshBasicMaterial({ map: skySignTex })
    );
    skySign.position.set(0, 6.55, 0.72);
    skyGroup.add(skySign);

    this.interactables.push({
      id: 'portal_skywar',
      kind: 'portal',
      position: new THREE.Vector3(-19.0, 1.6, 4.2),
      radius: 3.8,
      label: 'WALK IN → Red vs Blue: Runway Sky War!',
      payload: { targetMode: 'skywar', autoEnter: true }
    });

    // 3. EAST PORTAL: CRYSTAL VOLCANO ZOMBIE SURVIVAL ARENA
    const zombGroup = new THREE.Group();
    zombGroup.position.set(20.2, 0, 4.2);
    zombGroup.rotation.y = -Math.PI * 0.56;
    this.group.add(zombGroup);

    const neonGreenMat = new THREE.MeshLambertMaterial({
      color: 0x76ff03,
      emissive: 0x33691e,
      emissiveIntensity: 0.65
    });
    const darkPurpleMat = new THREE.MeshLambertMaterial({ color: 0x311b92 });

    const zArch = new THREE.Mesh(
      new THREE.TorusGeometry(2.7, 0.5, 8, 20, Math.PI),
      darkPurpleMat
    );
    zArch.position.set(0, 2.7, 0);
    zombGroup.add(zArch);

    const zNeonTrim = new THREE.Mesh(
      new THREE.TorusGeometry(2.35, 0.14, 6, 20, Math.PI),
      neonGreenMat
    );
    zNeonTrim.position.set(0, 2.7, 0.25);
    zombGroup.add(zNeonTrim);

    for (const side of [-1, 1]) {
      const baseP = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.8, 1.1), darkPurpleMat);
      baseP.position.set(side * 2.7, 1.4, 0);
      zombGroup.add(baseP);
    }

    const zombVortex = this.createPortalVortex(0x76ff03, 0xff6d00, 2.05);
    zombVortex.position.set(0, 2.7, 0);
    zombGroup.add(zombVortex);
    this.portalVortices.push(zombVortex);

    const zombSignTex = makeSignTexture(
      'VOLCANO ZOMBIES',
      'SURVIVAL ARENA!',
      {
        bg: '#1b3b1a',
        border: '#76ff03',
        titleColor: '#b2ff59',
        subtitleColor: '#ffffff',
        width: 1152,
        height: 320
      }
    );
    const zombSign = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 1.6, 0.25),
      new THREE.MeshBasicMaterial({ map: zombSignTex })
    );
    zombSign.position.set(0, 6.85, 0.58);
    zombGroup.add(zombSign);

    this.interactables.push({
      id: 'portal_zombies',
      kind: 'portal',
      position: new THREE.Vector3(19.0, 1.6, 4.2),
      radius: 3.8,
      label: 'WALK IN → Crystal Volcano Zombie Arena!',
      payload: { targetMode: 'zombies', autoEnter: true }
    });

    // 4. NORTH-WEST PORTAL: LEVEL 100 SECRET BOSS PORTAL + TOGGLE PEDESTALS
    const bossGroup = new THREE.Group();
    bossGroup.position.set(-14.5, 0, -17.5);
    bossGroup.rotation.y = Math.PI * 0.22;
    this.group.add(bossGroup);

    const obsidianMat = new THREE.MeshLambertMaterial({ color: 0x1c132b });
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 0.9, 6.4, 7),
        obsidianMat
      );
      col.position.set(side * 2.8, 3.2, 0);
      bossGroup.add(col);

      const goldRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.12, 6, 12),
        this.goldMat
      );
      goldRing.rotation.x = Math.PI / 2;
      goldRing.position.set(side * 2.8, 5.4, 0);
      bossGroup.add(goldRing);
    }

    const crownArch = new THREE.Mesh(
      new THREE.TorusGeometry(2.85, 0.55, 8, 18, Math.PI),
      obsidianMat
    );
    crownArch.position.set(0, 5.4, 0);
    bossGroup.add(crownArch);

    for (let i = 0; i < 2; i++) {
      const chainBar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.28, 0.28), this.goldMat);
      chainBar.position.set(0, 3.1, 0.25);
      chainBar.rotation.z = i === 0 ? 0.52 : -0.52;
      this.bossPortalChains.add(chainBar);
    }
    const padlock = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.25, 0.5), this.goldMat);
    padlock.position.set(0, 3.0, 0.45);
    this.bossPortalChains.add(padlock);
    bossGroup.add(this.bossPortalChains);

    const vortex = this.createPortalVortex(0xaa00ff, 0xffd54f, 2.35);
    vortex.position.set(0, 3.2, 0);
    this.bossPortalVortex.add(vortex);
    this.portalVortices.push(vortex);

    const boltMat = new THREE.MeshBasicMaterial({ color: 0xffea00 });
    for (let i = 0; i < 4; i++) {
      const bolt = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.9, 4), boltMat);
      const a = (i / 4) * Math.PI * 2;
      bolt.position.set(Math.cos(a) * 2.3, 3.2 + Math.sin(a) * 1.9, 0.35);
      bolt.rotation.z = a + Math.PI * 0.5;
      this.bossPortalVortex.add(bolt);
      this.bossPortalLightnings.push(bolt);
    }
    this.bossPortalVortex.visible = false;
    bossGroup.add(this.bossPortalVortex);

    this.bossCounterMesh = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.75, 0.25),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'SECRET BOSS PORTAL',
          'LOCKED • REACH LEVEL 100 (LV 1/100)',
          {
            bg: '#260b42',
            border: '#ffd54f',
            titleColor: '#ffd54f',
            subtitleColor: '#ff80ab'
          }
        )
      })
    );
    this.bossCounterMesh.position.set(0, 9.85, 0.72);
    bossGroup.add(this.bossCounterMesh);

    this.interactables.push({
      id: 'portal_boss',
      kind: 'portal',
      position: new THREE.Vector3(-13.6, 1.6, -16.4),
      radius: 4.0,
      label: 'JUMP IN → Level 100 Secret Boss Portal!',
      payload: { targetMode: 'boss', requiresLevel100: true, autoEnter: true }
    });

    const hardcorePed = new THREE.Group();
    hardcorePed.position.set(-9.2, 0, -19.2);
    hardcorePed.rotation.y = 0.22;
    this.group.add(hardcorePed);

    const pedBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 1.15, 8),
      obsidianMat
    );
    pedBody.position.y = 0.58;
    hardcorePed.add(pedBody);

    this.hardcoreLever = new THREE.Group();
    this.hardcoreLever.position.set(0, 1.2, 0);
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.75, 6),
      this.goldMat
    );
    stick.position.y = 0.35;
    this.hardcoreGlowMat = new THREE.MeshBasicMaterial({ color: 0x00e676 });
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 8),
      this.hardcoreGlowMat
    );
    knob.position.y = 0.78;
    this.hardcoreLever.add(stick, knob);
    this.hardcoreLever.rotation.z = 0.35;
    hardcorePed.add(this.hardcoreLever);

    const hcSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 1.15, 0.16),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('NO CHECKPOINTS', 'HARDCORE', {
          bg: '#4a0d16',
          border: '#ff5252',
          titleColor: '#ff8a80',
          subtitleColor: '#ffffff'
        })
      })
    );
    hcSign.position.set(0, 2.75, -0.35);
    hardcorePed.add(hcSign);

    this.interactables.push({
      id: 'hub_hardcore_toggle',
      kind: 'hardcore_toggle',
      position: new THREE.Vector3(-9.2, 1.2, -19.2),
      radius: 2.8,
      label: 'Toggle Ruthless Mode (No Checkpoints)'
    });

    const practicePed = new THREE.Group();
    practicePed.position.set(-19.2, 0, -13.2);
    practicePed.rotation.y = Math.PI * 0.35;
    this.group.add(practicePed);

    const pracBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 1.15, 8),
      obsidianMat
    );
    pracBody.position.y = 0.58;
    practicePed.add(pracBody);

    const pracButton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.52, 0.25, 12),
      new THREE.MeshBasicMaterial({ color: 0xe040fb })
    );
    pracButton.position.y = 1.25;
    practicePed.add(pracButton);

    const pracSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 1.15, 0.16),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'BOSS PRACTICE',
          'JUMP IN!',
          {
            bg: '#311b92',
            border: '#ffd54f',
            titleColor: '#ffd54f',
            subtitleColor: '#e1bee7'
          }
        )
      })
    );
    pracSign.position.set(0, 2.75, -0.35);
    practicePed.add(pracSign);

    this.interactables.push({
      id: 'portal_boss_practice',
      kind: 'portal',
      position: new THREE.Vector3(-19.2, 1.2, -13.2),
      radius: 3.6,
      label: 'WALK IN → Practice / Unlock Level 100 Boss!',
      payload: { targetMode: 'boss', unlockPractice: true, autoEnter: true }
    });
  }

  private createPortalVortex(
    colorA: number,
    colorB: number,
    radius: number
  ): THREE.Group {
    const g = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 20),
      new THREE.MeshBasicMaterial({
        color: colorA,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide
      })
    );
    g.add(outer);

    const swirlRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.65, 0.18, 6, 16),
      new THREE.MeshBasicMaterial({
        color: colorB,
        transparent: true,
        opacity: 0.9
      })
    );
    swirlRing.position.z = 0.06;
    g.add(swirlRing);

    const innerStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(radius * 0.32, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    innerStar.scale.set(1, 1, 0.25);
    innerStar.position.z = 0.1;
    g.add(innerStar);

    return g;
  }

  private createMiniBiplane(): THREE.Group {
    const g = new THREE.Group();
    const redMat = new THREE.MeshLambertMaterial({ color: 0xff1744 });
    const blueMat = new THREE.MeshLambertMaterial({ color: 0x2979ff });
    const yellowMat = new THREE.MeshLambertMaterial({ color: 0xffd54f });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 2.2), redMat);
    g.add(body);

    const topWing = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.1, 0.7), blueMat);
    topWing.position.set(0, 0.52, 0.15);
    g.add(topWing);

    const botWing = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.1, 0.65), yellowMat);
    botWing.position.set(0, -0.18, 0.15);
    g.add(botWing);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.65, 0.55), yellowMat);
    tail.position.set(0, 0.35, -0.95);
    g.add(tail);

    const prop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.08), yellowMat);
    prop.position.set(0, 0, 1.18);
    g.add(prop);

    return g;
  }

  /**
   * Cheerful warm glowing Sun Disc + drifting golden/cyan Fireflies across the Safe Zone!
   */
  private buildFirefliesAndSun(): void {
    // Warm sunlit cartoon Sun Disc high in the scenic sky
    const sunGroup = new THREE.Group();
    sunGroup.position.set(-55, 86, -150);
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(12, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff59d, fog: false })
    );
    this.sunHalo = new THREE.Mesh(
      new THREE.RingGeometry(13.5, 22, 18),
      new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        fog: false
      })
    );
    sunGroup.add(sunCore, this.sunHalo);
    this.group.add(sunGroup);

    // 28 drifting golden & cyan firefly sparkles around the sunlit hub!
    const ffGeo = new THREE.OctahedronGeometry(0.13, 0);
    const goldFfMat = new THREE.MeshBasicMaterial({ color: 0xffea00 });
    const cyanFfMat = new THREE.MeshBasicMaterial({ color: 0x69f0ff });

    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = 4 + (i % 5) * 4.1;
      const y = 1.4 + (i % 6) * 0.95;
      const mesh = new THREE.Mesh(ffGeo, i % 3 === 0 ? cyanFfMat : goldFfMat);
      const basePos = new THREE.Vector3(Math.cos(a) * r, y, -2 + Math.sin(a) * r);
      mesh.position.copy(basePos);
      this.group.add(mesh);
      this.fireflies.push({
        mesh,
        basePos,
        phase: i * 0.85,
        speed: 0.8 + (i % 4) * 0.25
      });
    }
  }

  private buildSurroundingVistaPeaks(): void {
    // Layered distant snowy mountain panorama (non-overlapping frustum + snow cone -> zero z-fighting!)
    const peakData = [
      { x: -75, z: -30, r: 28, h: 42, col: 0x6b82a8 },
      { x: 78, z: -25, r: 30, h: 46, col: 0x6b82a8 },
      { x: -65, z: 58, r: 26, h: 36, col: 0x6b82a8 },
      { x: 64, z: 54, r: 28, h: 38, col: 0x6b82a8 },
      { x: 0, z: 86, r: 34, h: 40, col: 0x798db8 },
      { x: -85, z: -120, r: 34, h: 55, col: 0x5c75a6 },
      { x: 88, z: -125, r: 36, h: 58, col: 0x5c75a6 },
      // Second taller distant alpine backdrop range
      { x: -130, z: -85, r: 44, h: 74, col: 0x8ea4d2 },
      { x: 132, z: -90, r: 46, h: 78, col: 0x8ea4d2 },
      { x: -115, z: -195, r: 48, h: 82, col: 0x8ea4d2 },
      { x: 118, z: -200, r: 50, h: 86, col: 0x8ea4d2 }
    ];

    for (const p of peakData) {
      const peak = new THREE.Group();
      const hBot = p.h * 0.58;
      const hTop = p.h * 0.42;
      const midR = p.r * 0.42;

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(midR, p.r, hBot, 7),
        new THREE.MeshLambertMaterial({ color: p.col })
      );
      base.position.y = -24 + hBot * 0.5;
      peak.add(base);

      const snowCap = new THREE.Mesh(
        new THREE.ConeGeometry(midR * 1.03, hTop, 7),
        this.snowMat
      );
      snowCap.position.y = -24 + hBot + hTop * 0.5;
      peak.add(snowCap);

      peak.position.set(p.x, 0, p.z);
      this.group.add(peak);
    }
  }

  private updateBeachBall(dt: number, playerPos?: THREE.Vector3): void {
    const ball = this.beachBallState;
    const prevY = this.prevBallY;
    this.prevBallY = ball.position.y;
    if (this.hoopScoreCooldown > 0) this.hoopScoreCooldown -= dt;

    if (!this.beachBallHeld) {
      // Gentle auto-bump when player walks/slaps right into the giant Beach Ball!
      if (playerPos) {
        const dx = ball.position.x - playerPos.x;
        const dz = ball.position.z - playerPos.z;
        const dy = ball.position.y - playerPos.y;
        const distSq = dx * dx + dy * dy + dz * dz;
        const touchDist = ball.radius + 0.85;
        if (distSq < touchDist * touchDist && distSq > 1e-4) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          ball.position.x += nx * (touchDist - dist);
          ball.position.z += nz * (touchDist - dist);
          // Playful upward & outward kick!
          ball.velocity.x = nx * 9.5;
          ball.velocity.z = nz * 9.5;
          ball.velocity.y = Math.max(ball.velocity.y, 7.2);
        }
      }

      // Gravity & air drag
      ball.velocity.y -= 15.5 * dt;
      const drag = Math.max(0, 1 - 0.35 * dt);
      ball.velocity.x *= drag;
      ball.velocity.z *= drag;

      ball.position.addScaledVector(ball.velocity, dt);

      // Ground bounce
      const floorY = ball.radius + 0.14;
      if (ball.position.y < floorY) {
        ball.position.y = floorY;
        if (ball.velocity.y < -1.2) {
          ball.velocity.y = -ball.velocity.y * 0.76;
        } else {
          ball.velocity.y = 0;
          ball.velocity.x *= Math.max(0, 1 - 1.8 * dt);
          ball.velocity.z *= Math.max(0, 1 - 1.8 * dt);
        }
      }

      // Keep beach ball playfully inside the Safe Zone rim (bouncy invisible rim!)
      const relX = ball.position.x - this.safeZoneCenter.x;
      const relZ = ball.position.z - this.safeZoneCenter.z;
      const distFromCenter = Math.hypot(relX, relZ);
      const maxR = this.safeZoneRadius - 2.5;
      if (distFromCenter > maxR) {
        const nx = relX / distFromCenter;
        const nz = relZ / distFromCenter;
        ball.position.x = this.safeZoneCenter.x + nx * maxR;
        ball.position.z = this.safeZoneCenter.z + nz * maxR;
        const dot = ball.velocity.x * nx + ball.velocity.z * nz;
        if (dot > 0) {
          ball.velocity.x -= 1.75 * dot * nx;
          ball.velocity.z -= 1.75 * dot * nz;
        }
      }

      // Sync mesh & rolling rotation
      this.beachBallMesh.position.copy(ball.position);
      this.beachBallMesh.rotation.z -= ball.velocity.x * dt * 0.8;
      this.beachBallMesh.rotation.x += ball.velocity.z * dt * 0.8;

      // Subtle squash on bounce
      const squash =
        ball.position.y <= floorY + 0.08 && Math.abs(ball.velocity.y) > 2.5
          ? 0.84
          : 1.0;
      const curY = this.beachBallMesh.scale.y;
      const nextY = curY + (squash - curY) * Math.min(1, dt * 16);
      const xz = 1 / Math.sqrt(nextY);
      this.beachBallMesh.scale.set(xz, nextY, xz);
    }

    // Crystal Basketball Hoop Score Check! (works for both thrown shots AND physical slam dunks!)
    if (this.hoopScoreCooldown <= 0) {
      const hx = ball.position.x - this.hoopCenter.x;
      const hz = ball.position.z - this.hoopCenter.z;
      const horizDist = Math.hypot(hx, hz);
      const crossedDown =
        prevY >= this.hoopCenter.y - 0.15 &&
        ball.position.y <= this.hoopCenter.y + 0.45 &&
        (this.beachBallHeld || ball.velocity.y < 1.5);
      if (horizDist < 1.38 && crossedDown) {
        this.hoopScoreCooldown = 1.6;
        this.hoopFlashTimer = 1.1;
        this.onHoopScore?.(this.hoopCenter.clone());
      }
    }

    // Hoop rim celebratory golden flash!
    if (this.hoopRimMesh) {
      const mat = this.hoopRimMesh.material as THREE.MeshBasicMaterial;
      if (this.hoopFlashTimer > 0) {
        this.hoopFlashTimer -= dt;
        mat.color.setHex(Math.floor(this.hoopFlashTimer * 16) % 2 === 0 ? 0xffea00 : 0x00e5ff);
      } else {
        mat.color.setHex(0xff6d00);
      }
    }
  }

  public update(
    dt: number,
    time: number,
    playerState: PlayerState,
    playerPos?: THREE.Vector3
  ): void {
    // 1. Live Beach Ball physics + Hoop score detection
    this.updateBeachBall(dt, playerPos);

    // 2. Cascading animated Waterfall + Pond ripple + Mist puffs
    if (this.waterfallTex) {
      this.waterfallTex.offset.y = (time * 1.45) % 1;
    }
    if (this.pondRipple) {
      const p = (time * 0.85) % 1;
      this.pondRipple.scale.setScalar(0.6 + p * 1.9);
      (this.pondRipple.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.65;
    }
    for (const puff of this.waterfallFoamPuffs) {
      const wave = Math.sin(time * 3.8 + puff.phase);
      puff.mesh.position.y = 0.55 + Math.abs(wave) * 0.42;
      puff.mesh.scale.setScalar(0.8 + Math.abs(wave) * 0.35);
    }

    // 3. Drifting Fireflies + Sun Halo + Swaying Pine Trees + Idea Workshop Star
    for (const ff of this.fireflies) {
      ff.mesh.position.set(
        ff.basePos.x + Math.sin(time * ff.speed + ff.phase) * 1.1,
        ff.basePos.y + Math.sin(time * ff.speed * 1.4 + ff.phase) * 0.55,
        ff.basePos.z + Math.cos(time * ff.speed + ff.phase) * 1.1
      );
      const pulse = 0.75 + Math.sin(time * 5.0 + ff.phase) * 0.45;
      ff.mesh.scale.setScalar(pulse);
    }
    if (this.sunHalo) {
      this.sunHalo.rotation.z = time * 0.2;
    }
    for (const st of this.swayingTrees) {
      st.group.rotation.z = Math.sin(time * 1.4 + st.phase) * 0.032;
    }
    if (this.workshopStar) {
      this.workshopStar.rotation.y = time * 2.2;
      this.workshopStar.position.y = 5.45 + Math.sin(time * 3.2) * 0.16;
    }

    // 4. Slap-Launch Cannon recoil animation
    if (this.cannonFireAnim > 0 && this.cannonBarrelGroup && this.cannonMuzzleRing) {
      this.cannonFireAnim = Math.max(0, this.cannonFireAnim - dt);
      const p = this.cannonFireAnim / 0.55;
      this.cannonBarrelGroup.position.z = Math.sin(p * Math.PI) * 0.65;
      this.cannonMuzzleRing.scale.setScalar(1 + (1 - p) * 2.4);
      (this.cannonMuzzleRing.material as THREE.MeshBasicMaterial).opacity = p * 0.9;
    }

    // 4b. V6 Checkpoint Fast-Travel Warp Pad visibility & animation + Jukebox note bob
    const cpLvl = playerState.hardcoreNoCheckpoints ? 0 : playerState.checkpointLevel;
    this.warpCpActive = cpLvl > 0;
    this.warpCpGroup.visible = this.warpCpActive;
    if (this.warpCpActive) {
      if (this.lastWarpCpLevel !== cpLvl && this.warpCpSignMesh) {
        this.lastWarpCpLevel = cpLvl;
        const cpNum = cpLvl >= 90 ? 3 : cpLvl >= 50 ? 2 : 1;
        const mat = this.warpCpSignMesh.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        mat.map = makeSignTexture(`⚡ WARP TO CP ${cpNum}`, `LV ${cpLvl} • WALK IN!`, {
          bg: '#4a148c',
          border: '#ffd54f',
          titleColor: '#ffea00',
          subtitleColor: '#80f0ff'
        });
        mat.needsUpdate = true;
      }
      if (this.warpCpRing) {
        const p = (time * 0.95) % 1;
        this.warpCpRing.position.y = 0.45 + p * 2.3;
        this.warpCpRing.scale.setScalar(0.85 + p * 0.25);
        (this.warpCpRing.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
      }
      if (this.warpCpCrystal) {
        this.warpCpCrystal.rotation.y = time * 2.2;
        this.warpCpCrystal.position.y = 2.4 + Math.sin(time * 3.0) * 0.22;
      }
    }

    if (this.jukeboxNoteMesh) {
      this.jukeboxNoteMesh.rotation.y = time * 2.4;
      this.jukeboxNoteMesh.position.y =
        2.35 + (this.musicVisualOn ? Math.sin(time * 5.2) * 0.16 : 0);
    }

    // 5. Nodding Monk Plush Shopkeeper
    if (this.shopkeeperHead) {
      this.shopkeeperHead.rotation.x = Math.sin(time * 2.8) * 0.14;
      this.shopkeeperHead.rotation.y = Math.sin(time * 1.3) * 0.22;
    }
    if (this.shopkeeperLeftArm && this.shopkeeperRightArm) {
      this.shopkeeperLeftArm.rotation.x = -0.25 + Math.sin(time * 3.1) * 0.2;
      this.shopkeeperRightArm.rotation.x = -0.35 + Math.cos(time * 3.1) * 0.25;
    }

    // 6. Floating shop weapon displays
    for (let i = 0; i < this.floatingShopWeapons.length; i++) {
      const w = this.floatingShopWeapons[i];
      w.rotation.y = time * 1.4 + i * 1.1;
      w.position.y = 2.25 + Math.sin(time * 2.4 + i) * 0.14;
    }

    // 7. Swirling Upgrade Station runes
    for (let i = 0; i < this.upgradeRunes.length; i++) {
      const r = this.upgradeRunes[i];
      r.rotation.y = time * (i % 2 === 0 ? 1.2 : -1.5);
      if (i < 2) {
        r.rotation.z = time * (0.7 + i * 0.4);
      }
    }

    // 8. Crystal Sell Bin spinning crystal
    if (this.sellBinCrystal) {
      this.sellBinCrystal.rotation.y = time * 1.8;
      this.sellBinCrystal.position.y = 1.6 + Math.sin(time * 3.0) * 0.14;
    }

    // 9. Safe Zone Mirror LIVE real-time head & arm reflection!
    this.rebuildMirrorAvatar(playerState.activeSkin);
    if (this.mirrorPose && this.mirrorHead && this.mirrorLeftArm && this.mirrorRightArm) {
      // Mirror X/yaw so looking right makes reflection look right!
      this.mirrorHead.rotation.y = THREE.MathUtils.clamp(-this.mirrorPose.headYaw * 0.55, -0.75, 0.75);
      this.mirrorHead.rotation.x = THREE.MathUtils.clamp(this.mirrorPose.headPitch * 0.65, -0.5, 0.5);
      this.mirrorHead.rotation.z = THREE.MathUtils.clamp(-(this.mirrorPose.headRoll ?? 0) * 0.65, -0.45, 0.45);

      if (this.mirrorPose.leftArmOffset) {
        const l = this.mirrorPose.leftArmOffset;
        // Player's left arm appears on the mirror avatar's right arm!
        this.mirrorRightArm.rotation.x = THREE.MathUtils.clamp(-l.y * 1.8 - 0.3, -2.2, 0.9);
        this.mirrorRightArm.rotation.z = THREE.MathUtils.clamp(l.x * 1.4 - 0.25, -1.6, 0.8);
      }
      if (this.mirrorPose.rightArmOffset) {
        const r = this.mirrorPose.rightArmOffset;
        this.mirrorLeftArm.rotation.x = THREE.MathUtils.clamp(-r.y * 1.8 - 0.3, -2.2, 0.9);
        this.mirrorLeftArm.rotation.z = THREE.MathUtils.clamp(r.x * 1.4 + 0.25, -0.8, 1.6);
      }
    } else {
      if (this.mirrorHead) {
        this.mirrorHead.rotation.y = Math.sin(time * 1.6) * 0.24;
        this.mirrorHead.rotation.z = Math.sin(time * 2.2) * 0.08;
      }
      if (this.mirrorLeftArm && this.mirrorRightArm) {
        this.mirrorRightArm.rotation.z = -0.9 + Math.sin(time * 5.2) * 0.45;
        this.mirrorLeftArm.rotation.x = Math.sin(time * 2.4) * 0.22;
      }
    }

    // 10. Portal vortices & spinning mini biplane
    for (const v of this.portalVortices) {
      v.rotation.z = time * 1.9;
    }
    if (this.miniBiplane) {
      this.miniBiplane.rotation.y = time * 1.4;
      this.miniBiplane.position.y = 7.65 + Math.sin(time * 2.8) * 0.25;
      this.miniBiplane.rotation.z = Math.sin(time * 2.0) * 0.15;
    }

    // 11. Boss Portal Level 100 unlock state & counter sign
    const unlocked = Boolean(playerState.bossUnlocked) || playerState.level >= 100;
    this.bossPortalChains.visible = !unlocked;
    this.bossPortalVortex.visible = unlocked;
    if (unlocked) {
      for (let i = 0; i < this.bossPortalLightnings.length; i++) {
        const bolt = this.bossPortalLightnings[i];
        const flicker = 0.7 + Math.sin(time * 18 + i * 2.1) * 0.45;
        bolt.scale.setScalar(flicker);
      }
    }

    if (
      this.bossCounterMesh &&
      (this.lastBossCounterLevel !== playerState.level ||
        this.bossUnlockedVisual !== unlocked)
    ) {
      this.lastBossCounterLevel = playerState.level;
      this.bossUnlockedVisual = unlocked;
      const mat = this.bossCounterMesh.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.map = makeSignTexture(
        unlocked ? 'BOSS OPEN!' : 'BOSS PORTAL',
        unlocked ? 'JUMP IN!' : `LV ${playerState.level} / 100`,
        {
          bg: unlocked ? '#4a148c' : '#260b42',
          border: unlocked ? '#00e5ff' : '#ffd54f',
          titleColor: '#ffd54f',
          subtitleColor: unlocked ? '#69f0ff' : '#ff80ab'
        }
      );
      mat.needsUpdate = true;
    }

    // 12. Hardcore No-Checkpoints lever
    if (this.hardcoreLever && this.hardcoreGlowMat) {
      const targetRot = playerState.hardcoreNoCheckpoints ? -0.45 : 0.45;
      this.hardcoreLever.rotation.z +=
        (targetRot - this.hardcoreLever.rotation.z) * Math.min(1, dt * 10);
      this.hardcoreGlowMat.color.setHex(
        playerState.hardcoreNoCheckpoints ? 0xff1744 : 0x00e676
      );
    }

    // 13. Safe zone ring shimmer
    if (this.safeZoneRingMesh) {
      const mat = this.safeZoneRingMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.58 + Math.sin(time * 2.5) * 0.16;
    }

    // 14. Shooting gallery pop-up target dummies & Physical Arcade Button spring animations
    for (const btn of this.physicalButtons) {
      if (btn.pressAnim > 0) {
        btn.pressAnim = Math.max(0, btn.pressAnim - dt);
        const p = Math.sin((btn.pressAnim / 0.26) * Math.PI);
        btn.capMesh.position.y = btn.baseY - p * 0.16;
        btn.capMesh.scale.set(1 + p * 0.12, 1 - p * 0.25, 1 + p * 0.12);
      } else {
        btn.capMesh.position.y = btn.baseY;
        btn.capMesh.scale.set(1, 1, 1);
      }
    }

    for (const d of this.targetDummies) {
      if (d.flipped) {
        d.resetTimer -= dt;
        if (d.resetTimer <= 0) {
          d.flipped = false;
          d.damageTarget.alive = true;
          d.damageTarget.hp = d.damageTarget.maxHp;
        }
      }
      const targetAngle = d.flipped ? -Math.PI * 0.48 : 0;
      d.flipAngle += (targetAngle - d.flipAngle) * Math.min(1, dt * 14);
      d.pivot.rotation.x = d.flipAngle;

      const ringMat = d.hitRing.material as THREE.MeshBasicMaterial;
      if (d.sparkTimer > 0) {
        d.sparkTimer -= dt;
        const p = Math.max(0, d.sparkTimer / 0.65);
        ringMat.opacity = p;
        d.hitRing.scale.setScalar(1 + (1 - p) * 0.9);
      } else {
        ringMat.opacity = 0;
      }
    }
  }
}
