import * as THREE from 'three';
import type { ColliderBox, InteractableTarget, TeamId } from '../types';

export interface SkyRing {
  id: string;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  mesh: THREE.Group;
  cooldown: number;
  baseColor: number;
}

export interface RunwayConfig {
  team: TeamId;
  spawnPos: THREE.Vector3;
  spawnYaw: number;
  startZ: number;
  endZ: number;
  centerX: number;
  deckY: number;
  width: number;
  takeoffDir: THREE.Vector3;
}

export interface TurretPadConfig {
  id: string;
  team: TeamId;
  position: THREE.Vector3;
  defaultYaw: number;
  label: string;
}

export interface RadarTowerConfig {
  id: string;
  team: 'red' | 'blue';
  position: THREE.Vector3;
  root: THREE.Group;
  dishPivot: THREE.Group;
  beaconMat: THREE.MeshBasicMaterial;
  hpBarFill: THREE.Mesh;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
}

export interface SkyWarTntBarrel {
  id: string;
  position: THREE.Vector3;
  mesh: THREE.Group;
  alive: boolean;
  respawnTimer: number;
}

export interface SkyWarMapData {
  root: THREE.Group;
  colliders: ColliderBox[];
  interactables: InteractableTarget[];
  skyRings: SkyRing[];
  radarTowers: RadarTowerConfig[];
  tntBarrels: SkyWarTntBarrel[];
  redRunway: RunwayConfig;
  blueRunway: RunwayConfig;
  turretPads: TurretPadConfig[];
  redSpawnPos: THREE.Vector3;
  redSpawnYaw: number;
  blueSpawnPos: THREE.Vector3;
  blueSpawnYaw: number;
  redBotSpawns: THREE.Vector3[];
  blueBotSpawns: THREE.Vector3[];
  centerIslandPos: THREE.Vector3;
}

function makeAsphaltRunwayTexture(teamColorHex: string, labelText: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2b3340';
  ctx.fillRect(0, 0, 512, 1024);

  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let i = 0; i < 900; i++) {
    ctx.fillRect((i * 73) % 512, (i * 197) % 1024, 4, 4);
  }

  ctx.fillStyle = teamColorHex;
  ctx.fillRect(14, 0, 20, 1024);
  ctx.fillRect(478, 0, 20, 1024);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(44, 0, 8, 1024);
  ctx.fillRect(460, 0, 8, 1024);

  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 6; i++) {
    const x = 68 + i * 64;
    ctx.fillRect(x, 26, 36, 90);
    ctx.fillRect(x, 908, 36, 90);
  }

  ctx.fillStyle = '#ffd54f';
  for (let y = 155; y < 860; y += 92) {
    ctx.fillRect(244, y, 24, 54);
  }

  ctx.strokeStyle = '#fff59d';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const cy of [280, 512, 744]) {
    ctx.beginPath();
    ctx.moveTo(156, cy + 44);
    ctx.lineTo(256, cy - 20);
    ctx.lineTo(356, cy + 44);
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(256, 860);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(labelText, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBannerSignTexture(
  title: string,
  subtitle: string,
  bgHex: string,
  borderHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 192);

  ctx.fillStyle = borderHex;
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillRect(0, 174, 512, 18);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 172);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 50px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 8;
  ctx.fillText(title, 256, 76);

  ctx.fillStyle = '#fff59d';
  ctx.font = '800 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 256, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGrassTexture(tintHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = tintHex;
  ctx.fillRect(0, 0, 256, 256);

  // Soft painterly grass blades & clover speckles (vibrant Pixar-low-poly feel!)
  for (let i = 0; i < 160; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(20,90,30,0.09)';
    ctx.fillRect(x, y, 4 + (i % 5), 10 + (i % 8));
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWaterfallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0, '#00b0ff');
  grad.addColorStop(0.25, '#40c4ff');
  grad.addColorStop(0.5, '#80d8ff');
  grad.addColorStop(0.75, '#40c4ff');
  grad.addColorStop(1, '#00b0ff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  // White rushing foam streaks
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  for (let i = 0; i < 24; i++) {
    const x = (i * 19) % 116 + 4;
    const y = (i * 41) % 240;
    const h = 24 + (i % 4) * 14;
    ctx.fillRect(x, y, 5 + (i % 3) * 2, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWaterRiverTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#00bcd4';
  ctx.fillRect(0, 0, 256, 256);

  // Bright cartoon wave sparkles
  ctx.strokeStyle = 'rgba(224, 247, 250, 0.38)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 28; i++) {
    const x = (i * 47) % 230;
    const y = (i * 61) % 240;
    ctx.beginPath();
    ctx.arc(x, y, 14 + (i % 10), 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTntBarrelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#e53935';
  ctx.fillRect(0, 0, 256, 256);

  // Dark metal hoops
  ctx.fillStyle = '#263238';
  ctx.fillRect(0, 18, 256, 22);
  ctx.fillRect(0, 216, 256, 22);

  // Yellow hazard band across center
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(0, 86, 256, 84);

  // Bold cartoon "TNT" label
  ctx.fillStyle = '#111827';
  ctx.font = '900 66px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TNT', 128, 130);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrateTexture(teamHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c98a4b';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#7c4a1d';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.beginPath();
  ctx.moveTo(10, 10);
  ctx.lineTo(118, 118);
  ctx.moveTo(118, 10);
  ctx.lineTo(10, 118);
  ctx.stroke();
  ctx.fillStyle = teamHex;
  ctx.fillRect(42, 42, 44, 44);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SkyWarMap {
  public readonly data: SkyWarMapData;

  private runwayLights: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }[] = [];
  private flags: { segments: THREE.Mesh[]; phase: number }[] = [];
  private windsocks: THREE.Group[] = [];
  private clouds: { group: THREE.Group; speed: number }[] = [];
  private floatingCrystals: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];
  private bouncePads: { cap: THREE.Mesh; baseY: number; phase: number }[] = [];
  private waterfallTex: THREE.CanvasTexture;
  private waterRiverTex: THREE.CanvasTexture;
  private foamRings: { mesh: THREE.Mesh; phase: number }[] = [];
  private hubPortalRing: THREE.Mesh | null = null;

  constructor() {
    const root = new THREE.Group();
    root.name = 'SkyWarArena';

    const colliders: ColliderBox[] = [];
    const interactables: InteractableTarget[] = [];
    const skyRings: SkyRing[] = [];
    const radarTowers: RadarTowerConfig[] = [];
    const tntBarrels: SkyWarTntBarrel[] = [];

    const addBoxCollider = (
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      tag: ColliderBox['tag'] = 'ground',
      bouncePower?: number,
      id?: string
    ) => {
      colliders.push({
        min: new THREE.Vector3(cx - w / 2, cy - h / 2, cz - d / 2),
        max: new THREE.Vector3(cx + w / 2, cy + h / 2, cz + d / 2),
        tag,
        bouncePower,
        id
      });
    };

    const grassTex = makeGrassTexture('#56c84d');
    const grassMat = new THREE.MeshLambertMaterial({ map: grassTex });
    const cliffRockMat = new THREE.MeshLambertMaterial({ color: 0xd98a52 });
    const mesaBandMat = new THREE.MeshLambertMaterial({ color: 0xb86636 });
    const darkRockMat = new THREE.MeshLambertMaterial({ color: 0x8d5230 });
    const woodMat = new THREE.MeshLambertMaterial({ color: 0xb8763e });
    const woodDarkMat = new THREE.MeshLambertMaterial({ color: 0x7a4821 });
    const redMat = new THREE.MeshLambertMaterial({ color: 0xef3b3b });
    const redDarkMat = new THREE.MeshLambertMaterial({ color: 0xb71c1c });
    const blueMat = new THREE.MeshLambertMaterial({ color: 0x2979ff });
    const blueDarkMat = new THREE.MeshLambertMaterial({ color: 0x0d47a1 });
    const goldMat = new THREE.MeshLambertMaterial({
      color: 0xffd54f,
      emissive: 0x4a3100
    });
    const metalMat = new THREE.MeshLambertMaterial({ color: 0x607d8b });
    const whiteMat = new THREE.MeshLambertMaterial({ color: 0xf5f7fa });
    const leafMat1 = new THREE.MeshLambertMaterial({ color: 0x2e7d32 });
    const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x43a047 });
    const redCrateMat = new THREE.MeshLambertMaterial({ map: makeCrateTexture('#ef5350') });
    const blueCrateMat = new THREE.MeshLambertMaterial({ map: makeCrateTexture('#42a5f5') });
    const neutralCrateMat = new THREE.MeshLambertMaterial({ map: makeCrateTexture('#ffca28') });

    this.waterfallTex = makeWaterfallTexture();
    this.waterRiverTex = makeWaterRiverTexture();
    const waterfallMat = new THREE.MeshBasicMaterial({
      map: this.waterfallTex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide
    });
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xe0f7fa,
      transparent: true,
      opacity: 0.78
    });
    const tntTex = makeTntBarrelTexture();
    const tntMat = new THREE.MeshLambertMaterial({ map: tntTex });

    // ------------------------------------------------------------------
    // 1. GLOWING TURQUOISE CANYON WATER FLOOR (y = 0)
    // ------------------------------------------------------------------
    const floorGeo = new THREE.PlaneGeometry(310, 320);
    const floorMat = new THREE.MeshLambertMaterial({
      map: this.waterRiverTex,
      emissive: 0x004d66,
      emissiveIntensity: 0.28
    });
    const waterFloor = new THREE.Mesh(floorGeo, floorMat);
    waterFloor.rotation.x = -Math.PI / 2;
    waterFloor.position.y = 0;
    waterFloor.receiveShadow = true;
    root.add(waterFloor);
    addBoxCollider(0, -1, 0, 280, 2, 290, 'ground', undefined, 'canyon_floor');

    // Decorative sandy canyon shoals along the water
    const shoalMat = new THREE.MeshLambertMaterial({ color: 0xffe082 });
    const shoalGeo = new THREE.CylinderGeometry(16, 19, 0.7, 10);
    for (const [sx, sz] of [
      [-48, 12],
      [48, -14],
      [-44, -28],
      [46, 26]
    ]) {
      const shoal = new THREE.Mesh(shoalGeo, shoalMat);
      shoal.position.set(sx, 0.35, sz);
      root.add(shoal);
    }

    // Layered Pixar-low-poly distant canyon mesas (terracotta rock strata + sunlit grassy caps!)
    const mesaCoords: [number, number, number][] = [
      [-94, -85, 1.3],
      [98, -82, 1.15],
      [-102, 2, 1.4],
      [102, 8, 1.28],
      [-96, 88, 1.2],
      [96, 92, 1.35],
      [-36, -126, 1.45],
      [38, -124, 1.3],
      [-36, 126, 1.35],
      [38, 126, 1.4]
    ];
    for (const [mx, mz, sc] of mesaCoords) {
      const mg = new THREE.Group();
      mg.position.set(mx, 0, mz);
      mg.scale.setScalar(sc);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(16, 22, 16, 8), mesaBandMat);
      base.position.y = 8;
      mg.add(base);

      const mid = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 16, 14, 8), cliffRockMat);
      mid.position.y = 23;
      mg.add(mid);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(14.2, 13.8, 2.2, 8), grassMat);
      cap.position.y = 30.8;
      mg.add(cap);

      root.add(mg);
    }

    // Warm Glowing Cartoon Sun Disc high in the sky!
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(14, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff59d })
    );
    sunDisc.position.set(110, 115, -135);
    root.add(sunDisc);

    // ------------------------------------------------------------------
    // HELPER: Cascading Cliff Waterfall with Splash Foam Ring!
    // ------------------------------------------------------------------
    const addWaterfall = (x: number, topY: number, z: number, width: number, rotY: number) => {
      const wg = new THREE.Group();
      wg.position.set(x, 0, z);
      wg.rotation.y = rotY;

      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, topY + 0.4), waterfallMat);
      sheet.position.set(0, topY / 2, 0.25);
      wg.add(sheet);

      // Curved crest lip at the top edge
      const lip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, width, 8),
        waterfallMat
      );
      lip.rotation.z = Math.PI / 2;
      lip.position.set(0, topY - 0.1, 0.05);
      wg.add(lip);

      // Animated splash mist ring at the canyon river surface!
      const foam = new THREE.Mesh(new THREE.TorusGeometry(width * 0.52, 0.65, 6, 14), foamMat);
      foam.rotation.x = Math.PI / 2;
      foam.position.set(0, 0.32, 0.55);
      wg.add(foam);
      this.foamRings.push({ mesh: foam, phase: x * 0.4 + z * 0.2 });

      root.add(wg);
    };

    // ------------------------------------------------------------------
    // HELPER: Stylized Multi-Tier Cartoon Pine Tree
    // ------------------------------------------------------------------
    const addCartoonTree = (x: number, baseY: number, z: number, scale = 1) => {
      const tg = new THREE.Group();
      tg.position.set(x, baseY, z);
      tg.scale.setScalar(scale);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 2.2, 7), woodDarkMat);
      trunk.position.y = 1.1;
      tg.add(trunk);

      const cone1 = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.0, 8), leafMat1);
      cone1.position.y = 3.1;
      tg.add(cone1);

      const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.55, 2.6, 8), leafMat2);
      cone2.position.y = 4.9;
      tg.add(cone2);

      root.add(tg);
    };

    // ------------------------------------------------------------------
    // HELPER: Explosive Red Cartoon TNT Barrel
    // ------------------------------------------------------------------
    const addTntBarrel = (id: string, x: number, baseY: number, z: number) => {
      const bg = new THREE.Group();
      bg.position.set(x, baseY, z);

      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 1.55, 12), tntMat);
      cyl.position.y = 0.78;
      cyl.castShadow = true;
      bg.add(cyl);

      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.62, 0.08, 12),
        new THREE.MeshLambertMaterial({ color: 0xb71c1c })
      );
      lid.position.y = 1.56;
      bg.add(lid);

      // Subtle glowing warning ring around top
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.06, 6, 14),
        new THREE.MeshBasicMaterial({ color: 0xffeb3b })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.62;
      bg.add(ring);

      root.add(bg);
      tntBarrels.push({
        id,
        position: new THREE.Vector3(x, baseY + 0.85, z),
        mesh: bg,
        alive: true,
        respawnTimer: 0
      });
    };

    // ------------------------------------------------------------------
    // HELPER: Bouncy Cartoon Mushroom (with collider)
    // ------------------------------------------------------------------
    const addBounceMushroom = (
      x: number,
      y: number,
      z: number,
      power = 18,
      capColor = 0xff3d57,
      radius = 2.4
    ) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.42, radius * 0.56, 1.4, 8),
        whiteMat
      );
      stem.position.y = 0.7;
      group.add(stem);

      const capMat = new THREE.MeshLambertMaterial({
        color: capColor,
        emissive: capColor,
        emissiveIntensity: 0.18
      });
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.85, radius, 0.85, 12),
        capMat
      );
      cap.position.y = 1.55;
      group.add(cap);

      const spotGeo = new THREE.SphereGeometry(radius * 0.17, 6, 6);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spot = new THREE.Mesh(spotGeo, whiteMat);
        spot.position.set(Math.cos(a) * radius * 0.55, 1.92, Math.sin(a) * radius * 0.55);
        spot.scale.y = 0.4;
        group.add(spot);
      }

      root.add(group);
      this.bouncePads.push({ cap, baseY: 1.55, phase: x * 0.3 + z * 0.2 });
      addBoxCollider(x, y + 1.1, z, radius * 1.9, 2.1, radius * 1.9, 'bounce', power);
    };

    // ------------------------------------------------------------------
    // HELPER: Climbable Pillar & Cover Crate
    // ------------------------------------------------------------------
    const addClimbPillar = (
      x: number,
      baseY: number,
      z: number,
      w: number,
      h: number,
      d: number,
      accentMat: THREE.Material
    ) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), darkRockMat);
      pillar.position.set(x, baseY + h / 2, z);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      root.add(pillar);

      const rungCount = Math.max(3, Math.floor(h / 1.4));
      const rungGeo = new THREE.BoxGeometry(w + 0.35, 0.32, d + 0.35);
      for (let i = 0; i < rungCount; i++) {
        const rung = new THREE.Mesh(rungGeo, accentMat);
        rung.position.set(x, baseY + 0.9 + i * (h / rungCount), z);
        root.add(rung);
      }

      addBoxCollider(x, baseY + h / 2, z, w + 0.25, h, d + 0.25, 'climb');
    };

    const addCrate = (
      x: number,
      baseY: number,
      z: number,
      size: number,
      mat: THREE.Material
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
      mesh.position.set(x, baseY + size / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      addBoxCollider(x, baseY + size / 2, z, size, size, size, 'climb');
    };

    // ------------------------------------------------------------------
    // HELPER: Destructible Team Radar Tower (Dive-bombable for +5 PTS!)
    // ------------------------------------------------------------------
    const addRadarTower = (team: 'red' | 'blue', x: number, baseY: number, z: number) => {
      const isRed = team === 'red';
      const towerRoot = new THREE.Group();
      towerRoot.position.set(x, baseY, z);

      const baseMat = isRed ? redDarkMat : blueDarkMat;
      const accentColor = isRed ? 0xff5252 : 0x40c4ff;

      // Chunky steel-and-team truss pedestal
      const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.6, 10.5, 8), baseMat);
      towerBase.position.y = 5.25;
      towerBase.castShadow = true;
      towerRoot.add(towerBase);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 1.1, 8), goldMat);
      collar.position.y = 10.2;
      towerRoot.add(collar);

      // Rotating Giant Parabolic Cartoon Radar Dish!
      const dishPivot = new THREE.Group();
      dishPivot.position.y = 12.6;
      towerRoot.add(dishPivot);

      const dishBack = new THREE.Mesh(
        new THREE.SphereGeometry(3.4, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.42),
        new THREE.MeshLambertMaterial({ color: 0xf8fafc, side: THREE.DoubleSide })
      );
      dishBack.rotation.x = Math.PI * 0.62;
      dishPivot.add(dishBack);

      const dishRim = new THREE.Mesh(
        new THREE.TorusGeometry(3.2, 0.24, 8, 16),
        isRed ? redMat : blueMat
      );
      dishRim.position.set(0, 0.3, 0.9);
      dishRim.rotation.x = 0.38;
      dishPivot.add(dishRim);

      const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 3.2, 6), metalMat);
      spike.rotation.x = Math.PI * 0.62;
      spike.position.set(0, 0.5, 1.3);
      dishPivot.add(spike);

      const beaconMat = new THREE.MeshBasicMaterial({ color: accentColor });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), beaconMat);
      beacon.position.set(0, 1.0, 2.7);
      dishPivot.add(beacon);

      // Floating HP Bar above Radar Tower (prominently readable from the air!)
      const hpBg = new THREE.Mesh(
        new THREE.PlaneGeometry(5.8, 0.58),
        new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
      );
      hpBg.position.set(0, 17.6, 0);
      towerRoot.add(hpBg);

      const hpBarFill = new THREE.Mesh(
        new THREE.PlaneGeometry(5.5, 0.4),
        new THREE.MeshBasicMaterial({ color: accentColor, side: THREE.DoubleSide })
      );
      hpBarFill.position.set(0, 17.6, 0.04);
      towerRoot.add(hpBarFill);

      // Bold Target Banner ("BOMB RADAR +5 PTS!")
      const rSignTex = makeBannerSignTexture(
        isRed ? 'RED RADAR TOWER' : 'BLUE RADAR TOWER',
        isRed ? 'DEFEND OUR RADAR!' : 'DIVE-BOMB FOR +5 PTS!',
        isRed ? '#b71c1c' : '#0d47a1',
        '#ffd54f'
      );
      const rSign = new THREE.Mesh(
        new THREE.BoxGeometry(7.2, 2.4, 0.3),
        new THREE.MeshBasicMaterial({ map: rSignTex })
      );
      rSign.position.set(0, 19.6, 0);
      if (!isRed) rSign.rotation.y = Math.PI;
      towerRoot.add(rSign);

      root.add(towerRoot);
      addBoxCollider(x, baseY + 5.5, z, 6.8, 11, 6.8, 'wall');

      radarTowers.push({
        id: isRed ? 'radar_red' : 'radar_blue',
        team,
        position: new THREE.Vector3(x, baseY + 11.0, z),
        root: towerRoot,
        dishPivot,
        beaconMat,
        hpBarFill,
        hp: 240,
        maxHp: 240,
        alive: true,
        respawnTimer: 0
      });
    };

    // ------------------------------------------------------------------
    // HELPER: Build Team Base Island + Fortress + Runway + Turret + Radar + Waterfalls
    // ------------------------------------------------------------------
    const buildTeamBase = (team: 'red' | 'blue'): { runway: RunwayConfig; turretPad: TurretPadConfig } => {
      const isRed = team === 'red';
      const dir = isRed ? 1 : -1; // Red at +Z, Blue at -Z
      const baseZ = dir * 68;
      const deckY = 8;
      const primaryMat = isRed ? redMat : blueMat;
      const darkTeamMat = isRed ? redDarkMat : blueDarkMat;
      const teamHex = isRed ? '#ff4444' : '#2979ff';
      const crateMat = isRed ? redCrateMat : blueCrateMat;

      // Island Cliff Body + Terracotta Rim Band + Vibrant Grass Top
      const rockBody = new THREE.Mesh(new THREE.BoxGeometry(74, deckY - 0.8, 50), cliffRockMat);
      rockBody.position.set(0, (deckY - 0.8) / 2, baseZ);
      rockBody.receiveShadow = true;
      root.add(rockBody);

      const grassTop = new THREE.Mesh(new THREE.BoxGeometry(76, 1.0, 52), grassMat);
      grassTop.position.set(0, deckY - 0.5, baseZ);
      grassTop.receiveShadow = true;
      root.add(grassTop);
      addBoxCollider(0, deckY / 2, baseZ, 76, deckY, 52, 'ground', undefined, `${team}_island`);

      // Cascading Waterfalls pouring off the front cliff of each island into the turquoise canyon river!
      addWaterfall(isRed ? -28 : 28, deckY, dir * 42.9, 6.5, isRed ? Math.PI : 0);
      addWaterfall(isRed ? 31 : -31, deckY, dir * 42.9, 5.2, isRed ? Math.PI : 0);

      // Stylized Pine Trees framing the island corners
      addCartoonTree(isRed ? -33 : 33, deckY, dir * 56, 1.25);
      addCartoonTree(isRed ? -31 : 31, deckY, dir * 70, 1.05);
      addCartoonTree(isRed ? 33 : -33, deckY, dir * 82, 1.3);

      // Twin Cartoon Fortress Towers flanking the rear of the base
      for (const side of [-1, 1]) {
        const tx = side * 29;
        const tz = dir * 82;
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.2, 14, 8), primaryMat);
        tower.position.set(tx, deckY + 7, tz);
        tower.castShadow = true;
        tower.receiveShadow = true;
        root.add(tower);

        const roof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 5.5, 8), darkTeamMat);
        roof.position.set(tx, deckY + 16.5, tz);
        root.add(roof);

        const ring = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 4.9, 1.2, 8), goldMat);
        ring.position.set(tx, deckY + 13.6, tz);
        root.add(ring);

        addBoxCollider(tx, deckY + 7, tz, 9.2, 14, 9.2, 'wall');
      }

      // DESTRUCTIBLE TEAM RADAR TOWER (perched prominently on rear-center bastion!)
      addRadarTower(team, isRed ? -6 : 6, deckY, dir * 84);

      // Giant Multi-Segment Fluttering Team Flag!
      const flagX = isRed ? -24 : 24;
      const flagZ = dir * 60;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 18, 8), whiteMat);
      pole.position.set(flagX, deckY + 9, flagZ);
      root.add(pole);

      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 8), goldMat);
      finial.position.set(flagX, deckY + 18.2, flagZ);
      root.add(finial);

      const flagSegments: THREE.Mesh[] = [];
      for (let fs = 0; fs < 4; fs++) {
        const seg = new THREE.Mesh(
          new THREE.BoxGeometry(1.75, 3.6, 0.22),
          fs === 2 ? goldMat : primaryMat
        );
        seg.position.set(flagX + 0.9 + fs * 1.65, deckY + 15.6, flagZ);
        root.add(seg);
        flagSegments.push(seg);
      }
      this.flags.push({ segments: flagSegments, phase: isRed ? 0 : 2.1 });

      // Front Low Battlement Wall with Gap for Bridge & Open Runway!
      for (const side of [-1, 1]) {
        const runwaySide = isRed ? 1 : -1;
        if (side === runwaySide) continue;
        const bx = side * 24;
        const bz = dir * 44.5;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 2.2, 1.6), darkTeamMat);
        wall.position.set(bx, deckY + 1.1, bz);
        root.add(wall);
        addBoxCollider(bx, deckY + 1.1, bz, 16, 2.2, 1.6, 'wall');
      }

      // ----------------------------------------------------------------
      // LONG STRIPED ASPHALT RUNWAY (Red on +X, Blue on -X)
      // ----------------------------------------------------------------
      const runwayX = isRed ? 15 : -15;
      const runwayLen = 46;
      const runwayWidth = 14;
      const runwayTex = makeAsphaltRunwayTexture(teamHex, isRed ? 'RED 01' : 'BLUE 02');
      const runwayMat = new THREE.MeshLambertMaterial({ map: runwayTex });

      const runwayMesh = new THREE.Mesh(
        new THREE.BoxGeometry(runwayWidth, 0.3, runwayLen),
        runwayMat
      );
      runwayMesh.position.set(runwayX, deckY + 0.12, baseZ);
      if (!isRed) {
        runwayMesh.rotation.y = Math.PI;
      }
      runwayMesh.receiveShadow = true;
      root.add(runwayMesh);
      addBoxCollider(
        runwayX,
        deckY + 0.12,
        baseZ,
        runwayWidth,
        0.35,
        runwayLen,
        'runway',
        undefined,
        `${team}_runway`
      );

      // Glowing Pulsing Runway Edge Lights
      const lightGeo = new THREE.SphereGeometry(0.42, 8, 8);
      const lightPostGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.7, 6);
      const lightColor = isRed ? 0xff6e40 : 0x00e5ff;
      for (let i = 0; i < 8; i++) {
        const lz = baseZ + dir * (20 - i * 5.8);
        for (const side of [-1, 1]) {
          const lx = runwayX + side * (runwayWidth / 2 + 0.7);
          const post = new THREE.Mesh(lightPostGeo, metalMat);
          post.position.set(lx, deckY + 0.35, lz);
          root.add(post);

          const bulbMat = new THREE.MeshBasicMaterial({ color: lightColor });
          const bulb = new THREE.Mesh(lightGeo, bulbMat);
          bulb.position.set(lx, deckY + 0.85, lz);
          root.add(bulb);
          this.runwayLights.push({ mesh: bulb, mat: bulbMat, phase: i * 0.7 });
        }
      }

      // Airfield Gantry Sign
      const signX = runwayX + (isRed ? 11.5 : -11.5);
      const signZ = dir * 66;
      const signTex = makeBannerSignTexture(
        isRed ? 'RED AIRFIELD' : 'BLUE AIRFIELD',
        'RUNWAY TAKEOFF — HOP IN PLANE!',
        isRed ? '#c62828' : '#1565c0',
        '#ffd54f'
      );
      const signBoard = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 4.2, 11),
        new THREE.MeshBasicMaterial({ map: signTex })
      );
      signBoard.position.set(signX, deckY + 6.4, signZ);
      root.add(signBoard);

      for (const dz of [-4.2, 4.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 5.2, 6), metalMat);
        leg.position.set(signX, deckY + 2.6, signZ + dz);
        root.add(leg);
      }

      // Striped Cartoon Windsock
      const sockPoleX = runwayX + (isRed ? 9.8 : -9.8);
      const sockPoleZ = dir * 48;
      const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 9.5, 6), whiteMat);
      sockPole.position.set(sockPoleX, deckY + 4.75, sockPoleZ);
      root.add(sockPole);

      const windsock = new THREE.Group();
      windsock.position.set(sockPoleX, deckY + 9.2, sockPoleZ);
      for (let s = 0; s < 4; s++) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.65 - s * 0.11, 0.76 - s * 0.11, 1.0, 8, 1, true),
          s % 2 === 0 ? primaryMat : whiteMat
        );
        seg.rotation.z = Math.PI / 2;
        seg.position.x = 0.65 + s * 0.98;
        windsock.add(seg);
      }
      root.add(windsock);
      this.windsocks.push(windsock);

      // ----------------------------------------------------------------
      // ELEVATED GATLING GUN TURRET NEST
      // ----------------------------------------------------------------
      const turretX = isRed ? -12 : 12;
      const turretZ = dir * 47;
      const nestHeight = 3.2;

      const bastion = new THREE.Mesh(
        new THREE.CylinderGeometry(4.4, 5.2, nestHeight, 8),
        darkTeamMat
      );
      bastion.position.set(turretX, deckY + nestHeight / 2, turretZ);
      bastion.castShadow = true;
      bastion.receiveShadow = true;
      root.add(bastion);

      const bastionRim = new THREE.Mesh(
        new THREE.CylinderGeometry(4.7, 4.7, 0.45, 8),
        goldMat
      );
      bastionRim.position.set(turretX, deckY + nestHeight, turretZ);
      root.add(bastionRim);

      addBoxCollider(
        turretX,
        deckY + nestHeight / 2,
        turretZ,
        8.6,
        nestHeight,
        8.6,
        'climb',
        undefined,
        `${team}_turret_nest`
      );

      for (let s = 0; s < 4; s++) {
        const stepH = ((s + 1) / 4) * nestHeight;
        const stepZ = turretZ + dir * (4.6 + (3 - s) * 1.45);
        const step = new THREE.Mesh(new THREE.BoxGeometry(3.8, stepH, 1.5), woodMat);
        step.position.set(turretX, deckY + stepH / 2, stepZ);
        root.add(step);
        addBoxCollider(turretX, deckY + stepH / 2, stepZ, 3.8, stepH, 1.5, 'ground');
      }

      const turretSignTex = makeBannerSignTexture(
        isRed ? 'RED GATLING NEST' : 'BLUE GATLING NEST',
        'SIT & BLAST ENEMIES!',
        isRed ? '#b71c1c' : '#0d47a1',
        '#ffca28'
      );
      const tSign = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 2.0, 0.3),
        new THREE.MeshBasicMaterial({ map: turretSignTex })
      );
      tSign.position.set(turretX, deckY + nestHeight + 3.6, turretZ + dir * 4.2);
      if (!isRed) tSign.rotation.y = Math.PI;
      root.add(tSign);

      // Base cover crates (kept clear of center spawn sightline!) & bounce mushroom
      addCrate(isRed ? -19 : 19, deckY, dir * 56, 2.4, crateMat);
      addCrate(isRed ? -23 : 23, deckY, dir * 66, 2.6, crateMat);
      addBounceMushroom(isRed ? -22 : 22, deckY, dir * 49, 20, isRed ? 0xff3d57 : 0x2979ff, 2.5);

      const runway: RunwayConfig = {
        team,
        spawnPos: new THREE.Vector3(runwayX, deckY + 1.35, baseZ + dir * 16),
        spawnYaw: isRed ? 0 : Math.PI,
        startZ: baseZ + dir * 20,
        endZ: baseZ - dir * 22,
        centerX: runwayX,
        deckY: deckY + 0.3,
        width: runwayWidth,
        takeoffDir: new THREE.Vector3(0, 0, -dir)
      };

      const turretPad: TurretPadConfig = {
        id: isRed ? 'turret_red' : 'turret_blue',
        team,
        position: new THREE.Vector3(turretX, deckY + nestHeight + 0.25, turretZ),
        defaultYaw: isRed ? 0 : Math.PI,
        label: isRed ? 'SIT IN RED GATLING TURRET [E / Grip]' : 'SIT IN BLUE GATLING TURRET [E / Grip]'
      };

      return { runway, turretPad };
    };

    const redBuilt = buildTeamBase('red');
    const blueBuilt = buildTeamBase('blue');

    // ------------------------------------------------------------------
    // RETURN TO MOUNTAIN HUB PORTAL (Rear of Red Base)
    // ------------------------------------------------------------------
    const portalPos = new THREE.Vector3(-21, 8, 76);
    const portalGroup = new THREE.Group();
    portalGroup.position.copy(portalPos);

    const portalFrame = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.38, 10, 20), goldMat);
    portalFrame.position.y = 2.8;
    portalGroup.add(portalFrame);
    this.hubPortalRing = portalFrame;

    const portalCore = new THREE.Mesh(
      new THREE.CircleGeometry(2.2, 20),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide
      })
    );
    portalCore.position.y = 2.8;
    portalGroup.add(portalCore);

    const hubSignTex = makeBannerSignTexture(
      'MOUNTAIN HUB',
      'RETURN TO SAFE ZONE',
      '#00695c',
      '#00e5ff'
    );
    const hubSign = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 1.8, 0.28),
      new THREE.MeshBasicMaterial({ map: hubSignTex })
    );
    hubSign.position.y = 6.3;
    portalGroup.add(hubSign);
    root.add(portalGroup);

    interactables.push({
      id: 'skywar_return_hub',
      kind: 'portal',
      position: portalPos.clone().add(new THREE.Vector3(0, 2, 0)),
      radius: 4.0,
      label: 'RETURN TO MOUNTAIN HUB [E / Grip]',
      payload: 'hub'
    });

    // ------------------------------------------------------------------
    // 3. CENTRAL CRYSTAL ISLAND, WATERFALLS, SKYBRIDGES & EXPLOSIVE TNT!
    // ------------------------------------------------------------------
    const centerY = 7;
    const centerRock = new THREE.Mesh(new THREE.CylinderGeometry(20, 15, centerY - 0.6, 10), cliffRockMat);
    centerRock.position.set(0, (centerY - 0.6) / 2, 0);
    centerRock.receiveShadow = true;
    root.add(centerRock);

    const centerGrass = new THREE.Mesh(new THREE.CylinderGeometry(21, 20.5, 1.0, 10), grassMat);
    centerGrass.position.set(0, centerY - 0.5, 0);
    centerGrass.receiveShadow = true;
    root.add(centerGrass);
    addBoxCollider(0, centerY / 2, 0, 36, centerY, 36, 'ground', undefined, 'center_island');

    // Dual Waterfalls pouring off East & West cliffs of the Central Crystal Island!
    addWaterfall(-20.4, centerY, 0, 5.8, -Math.PI / 2);
    addWaterfall(20.4, centerY, 0, 5.8, Math.PI / 2);

    // Contested MEGA GATLING NEST pedestal in the exact center!
    const megaPadH = 3.2;
    const megaBase = new THREE.Mesh(
      new THREE.CylinderGeometry(4.8, 5.8, megaPadH, 8),
      metalMat
    );
    megaBase.position.set(0, centerY + megaPadH / 2, 0);
    root.add(megaBase);

    const megaTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(5.1, 5.1, 0.45, 8),
      goldMat
    );
    megaTrim.position.set(0, centerY + megaPadH, 0);
    root.add(megaTrim);
    addBoxCollider(0, centerY + megaPadH / 2, 0, 9.6, megaPadH, 9.6, 'climb', undefined, 'center_turret_nest');

    for (const dir of [-1, 1]) {
      for (let s = 0; s < 4; s++) {
        const sh = ((s + 1) / 4) * megaPadH;
        const sz = dir * (5.0 + (3 - s) * 1.4);
        const step = new THREE.Mesh(new THREE.BoxGeometry(3.4, sh, 1.45), woodMat);
        step.position.set(0, centerY + sh / 2, sz);
        root.add(step);
        addBoxCollider(0, centerY + sh / 2, sz, 3.4, sh, 1.45, 'ground');
      }
    }

    const centerTurretPad: TurretPadConfig = {
      id: 'turret_center',
      team: 'neutral',
      position: new THREE.Vector3(0, centerY + megaPadH + 0.25, 0),
      defaultYaw: Math.PI,
      label: 'SIT IN MEGA CENTER GATLING [E / Grip]'
    };

    // Twin Skybridges connecting Red Base <-> Center Island <-> Blue Base
    const buildSkybridge = (zStart: number, zEnd: number) => {
      const length = Math.abs(zEnd - zStart);
      const midZ = (zStart + zEnd) / 2;
      const bridgeY = 7.4;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.9, length), woodMat);
      deck.position.set(0, bridgeY, midZ);
      deck.castShadow = true;
      deck.receiveShadow = true;
      root.add(deck);
      addBoxCollider(0, bridgeY, midZ, 9.2, 0.9, length, 'ground', undefined, 'skybridge');

      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, length), woodDarkMat);
        rail.position.set(side * 4.4, bridgeY + 0.85, midZ);
        root.add(rail);
        addBoxCollider(side * 4.4, bridgeY + 0.85, midZ, 0.45, 1.1, length, 'wall');
      }

      const support = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.0, bridgeY, 8), darkRockMat);
      support.position.set(0, bridgeY / 2, midZ);
      root.add(support);
    };

    buildSkybridge(17, 44);
    buildSkybridge(-44, -17);

    // EXPLOSIVE RED CARTOON TNT BARRELS on the Central Skybridges & Crystal Island!
    addTntBarrel('tnt_bridge_south_1', -2.4, 7.85, 29);
    addTntBarrel('tnt_bridge_south_2', 2.4, 7.85, 24);
    addTntBarrel('tnt_bridge_north_1', -2.4, 7.85, -26);
    addTntBarrel('tnt_bridge_north_2', 2.4, 7.85, -31);
    addTntBarrel('tnt_center_west', -9.2, centerY, -4.5);
    addTntBarrel('tnt_center_east', 9.2, centerY, 4.5);

    // Central Island Climbing Pillars, Cover Crates, Bouncy Mushrooms, Glowing Crystals!
    addClimbPillar(-13, centerY, -8, 3.2, 7.5, 3.2, goldMat);
    addClimbPillar(13, centerY, 8, 3.2, 7.5, 3.2, goldMat);
    addCrate(-10, centerY, 10, 2.5, neutralCrateMat);
    addCrate(10, centerY, -10, 2.5, neutralCrateMat);
    addCrate(-8, centerY, 0, 2.2, redCrateMat);
    addCrate(8, centerY, 0, 2.2, blueCrateMat);

    addBounceMushroom(-15, centerY, 2, 22, 0xff4081, 2.5);
    addBounceMushroom(15, centerY, -2, 22, 0x00e5ff, 2.5);

    // Canyon Floor Rescue Bounce Mushrooms
    addBounceMushroom(-24, 0, 30, 25, 0x76ff03, 3.2);
    addBounceMushroom(24, 0, -30, 25, 0x76ff03, 3.2);
    addBounceMushroom(-24, 0, -30, 25, 0x76ff03, 3.2);
    addBounceMushroom(24, 0, 30, 25, 0x76ff03, 3.2);
    addBounceMushroom(0, 0, 31, 24, 0xffd54f, 3.2);
    addBounceMushroom(0, 0, -31, 24, 0xffd54f, 3.2);

    // Glowing decorative Crystal Spires on Central Island
    const crystalGeo = new THREE.OctahedronGeometry(1.5, 0);
    const crystalCoords: [number, number, number, number][] = [
      [-16, centerY + 2.4, -12, 0x00e5ff],
      [16, centerY + 2.4, 12, 0x00e5ff],
      [-15, centerY + 2.2, 13, 0xffd54f],
      [15, centerY + 2.2, -13, 0xe040fb]
    ];
    for (let i = 0; i < crystalCoords.length; i++) {
      const [cx, cy, cz, col] = crystalCoords[i];
      const mat = new THREE.MeshLambertMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.38
      });
      const crys = new THREE.Mesh(crystalGeo, mat);
      crys.position.set(cx, cy, cz);
      crys.scale.set(0.85, 1.8, 0.85);
      root.add(crys);
      this.floatingCrystals.push({ mesh: crys, baseY: cy, phase: i * 1.4 });
    }

    // ------------------------------------------------------------------
    // 4. FLOATING SKY RINGS (Flight Boost & Bonus Points!)
    // ------------------------------------------------------------------
    const ringSpecs: { pos: [number, number, number]; rotY: number; color: number }[] = [
      { pos: [15, 22, 16], rotY: 0, color: 0xffd54f },
      { pos: [28, 32, -22], rotY: 0.35, color: 0x00e5ff },
      { pos: [0, 38, -56], rotY: Math.PI / 2, color: 0xff4081 },
      { pos: [-30, 32, -18], rotY: -0.35, color: 0x76ff03 },
      { pos: [-15, 22, 18], rotY: 0, color: 0x00e5ff },
      { pos: [0, 28, 0], rotY: 0, color: 0xffd54f },
      { pos: [-15, 22, -16], rotY: 0, color: 0x40c4ff },
      { pos: [0, 44, 52], rotY: Math.PI / 2, color: 0xffab40 }
    ];

    const ringTorusGeo = new THREE.TorusGeometry(6.8, 0.72, 10, 24);
    const ringInnerGeo = new THREE.TorusGeometry(5.6, 0.18, 6, 20);
    ringSpecs.forEach((spec, idx) => {
      const ringGroup = new THREE.Group();
      ringGroup.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      ringGroup.rotation.y = spec.rotY;

      const outerMat = new THREE.MeshLambertMaterial({
        color: spec.color,
        emissive: spec.color,
        emissiveIntensity: 0.45
      });
      const outer = new THREE.Mesh(ringTorusGeo, outerMat);
      ringGroup.add(outer);

      const inner = new THREE.Mesh(
        ringInnerGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })
      );
      ringGroup.add(inner);

      root.add(ringGroup);

      const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        spec.rotY
      );
      skyRings.push({
        id: `sky_ring_${idx}`,
        position: ringGroup.position.clone(),
        normal,
        radius: 7.4,
        mesh: ringGroup,
        cooldown: 0,
        baseColor: spec.color
      });
    });

    // ------------------------------------------------------------------
    // 5. FLUFFY SUNLIT CARTOON CLOUDS
    // ------------------------------------------------------------------
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const puffGeo = new THREE.SphereGeometry(5.5, 8, 8);
    const cloudCoords: [number, number, number, number][] = [
      [-65, 58, -50, 1.3],
      [62, 64, -30, 1.15],
      [-55, 68, 45, 1.4],
      [70, 56, 58, 1.2],
      [0, 74, -85, 1.5],
      [-10, 72, 88, 1.35]
    ];
    for (let i = 0; i < cloudCoords.length; i++) {
      const [cx, cy, cz, sc] = cloudCoords[i];
      const cg = new THREE.Group();
      cg.position.set(cx, cy, cz);
      cg.scale.set(sc, sc * 0.65, sc);
      for (const [px, py, pz, ps] of [
        [0, 0, 0, 1.1],
        [-5, -0.8, 1, 0.85],
        [5.2, -0.6, -0.8, 0.9],
        [1.5, 2.2, 0.5, 0.75]
      ]) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set(px, py, pz);
        puff.scale.setScalar(ps);
        cg.add(puff);
      }
      root.add(cg);
      this.clouds.push({ group: cg, speed: 1.2 + (i % 3) * 0.5 });
    }

    this.data = {
      root,
      colliders,
      interactables,
      skyRings,
      radarTowers,
      tntBarrels,
      redRunway: redBuilt.runway,
      blueRunway: blueBuilt.runway,
      turretPads: [redBuilt.turretPad, blueBuilt.turretPad, centerTurretPad],
      redSpawnPos: new THREE.Vector3(2, 8.2, 68),
      redSpawnYaw: 0,
      blueSpawnPos: new THREE.Vector3(-2, 8.2, -68),
      blueSpawnYaw: Math.PI,
      redBotSpawns: [
        new THREE.Vector3(-8, 8.2, 58),
        new THREE.Vector3(-15, 8.2, 64),
        new THREE.Vector3(3, 8.2, 54),
        new THREE.Vector3(-5, 8.2, 70)
      ],
      blueBotSpawns: [
        new THREE.Vector3(8, 8.2, -58),
        new THREE.Vector3(14, 8.2, -64),
        new THREE.Vector3(-3, 8.2, -54),
        new THREE.Vector3(-14, 8.2, -74),
        new THREE.Vector3(4, 8.2, -68)
      ],
      centerIslandPos: new THREE.Vector3(0, centerY + 0.5, 0)
    };
  }

  public resetDynamicProps(): void {
    for (const r of this.data.radarTowers) {
      r.alive = true;
      r.hp = r.maxHp;
      r.respawnTimer = 0;
      r.root.visible = true;
      r.hpBarFill.scale.x = 1;
      r.hpBarFill.position.x = 0;
    }
    for (const b of this.data.tntBarrels) {
      b.alive = true;
      b.respawnTimer = 0;
      b.mesh.visible = true;
    }
  }

  public update(dt: number, time: number): void {
    // Scroll cascading waterfalls & shimmering turquoise canyon river!
    this.waterfallTex.offset.y = (time * 1.85) % 1;
    this.waterRiverTex.offset.x = (time * 0.08) % 1;
    this.waterRiverTex.offset.y = (time * 0.14) % 1;

    for (const f of this.foamRings) {
      const s = 0.92 + Math.sin(time * 5.2 + f.phase) * 0.14;
      f.mesh.scale.set(s, s, 1);
    }

    // Running chase sequence on runway edge lights!
    for (const light of this.runwayLights) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 6.5 - light.phase);
      light.mesh.scale.setScalar(0.8 + pulse * 0.45);
      const hsl = light.mat.color.getHSL({ h: 0, s: 0, l: 0 });
      light.mat.color.setHSL(hsl.h, 1.0, 0.45 + pulse * 0.35);
    }

    // Multi-segment rippling team flags!
    for (const f of this.flags) {
      for (let i = 0; i < f.segments.length; i++) {
        const seg = f.segments[i];
        seg.position.z =
          (seg.position.z > 0 ? 60 : -60) + Math.sin(time * 5.2 + f.phase - i * 0.7) * (0.18 + i * 0.14);
        seg.rotation.y = Math.cos(time * 5.2 + f.phase - i * 0.7) * 0.18;
      }
    }

    // Fluttering airfield windsocks
    for (let i = 0; i < this.windsocks.length; i++) {
      const ws = this.windsocks[i];
      ws.rotation.y = Math.sin(time * 2.1 + i) * 0.28;
      ws.rotation.z = -0.15 + Math.sin(time * 5.2 + i) * 0.08;
    }

    // Rotating Radar Towers & Respawn timers
    for (const r of this.data.radarTowers) {
      if (!r.alive) {
        r.respawnTimer -= dt;
        if (r.respawnTimer <= 0) {
          r.alive = true;
          r.hp = r.maxHp;
          r.root.visible = true;
          r.hpBarFill.scale.x = 1;
          r.hpBarFill.position.x = 0;
        }
      } else {
        r.dishPivot.rotation.y = time * 1.15;
        const pulse = 0.5 + 0.5 * Math.sin(time * 6.0);
        r.beaconMat.color.setHex(
          r.team === 'red'
            ? pulse > 0.5 ? 0xffeb3b : 0xff5252
            : pulse > 0.5 ? 0x00e5ff : 0x40c4ff
        );
      }
    }

    // Respawn destroyed TNT Barrels after 14s so bridge action stays explosive!
    for (const b of this.data.tntBarrels) {
      if (!b.alive) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          b.alive = true;
          b.mesh.visible = true;
        }
      }
    }

    // Floating crystals bobbing & spinning
    for (const c of this.floatingCrystals) {
      c.mesh.rotation.y = time * 1.4 + c.phase;
      c.mesh.position.y = c.baseY + Math.sin(time * 2.5 + c.phase) * 0.38;
    }

    // Gentle mushroom pulse
    for (const bp of this.bouncePads) {
      bp.cap.position.y = bp.baseY + Math.sin(time * 4.0 + bp.phase) * 0.06;
    }

    // Sky rings gently rotate & tick cooldowns
    for (const ring of this.data.skyRings) {
      if (ring.cooldown > 0) {
        ring.cooldown = Math.max(0, ring.cooldown - dt);
      }
      ring.mesh.children[0].rotation.z = time * 0.9;
      ring.mesh.children[1].rotation.z = -time * 1.5;
      const scale = ring.cooldown > 0 ? 1.15 : 1.0 + Math.sin(time * 2.4) * 0.03;
      ring.mesh.scale.setScalar(scale);
    }

    // Drifting clouds
    for (const cloud of this.clouds) {
      cloud.group.position.x += cloud.speed * dt;
      if (cloud.group.position.x > 130) {
        cloud.group.position.x = -130;
      }
    }

    if (this.hubPortalRing) {
      this.hubPortalRing.rotation.z = time * 1.1;
    }
  }
}
