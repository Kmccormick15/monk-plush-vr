import * as THREE from 'three';
import type { ColliderBox, DamageTarget, PlayerState, SmokeCloud } from '../types';
import { VFXSystem } from './VFXSystem';

export interface ThrowablesCallbacks {
  onGrenadeThrow?: () => void;
  onGrenadeBeep?: (pos: THREE.Vector3) => void;
  onGrenadeExplode?: (pos: THREE.Vector3, radius: number) => void;
  onTntExplode?: (pos: THREE.Vector3, radius: number) => void;
  onSmokeThrow?: () => void;
  onSmokeDeploy?: (pos: THREE.Vector3) => void;
  onKnockback?: (targetId: string, impulse: THREE.Vector3) => void;
  onNotify?: (msg: string, tone?: 'info' | 'good' | 'warn') => void;
}

interface ActiveThrowable {
  id: string;
  kind: 'grenade' | 'smoke';
  mesh: THREE.Group;
  ledMat: THREE.MeshBasicMaterial;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  fuse: number;
  maxFuse: number;
  beepAccum: number;
  bounces: number;
  radius: number;
}

interface PuffMeta {
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  offset: THREE.Vector3;
  baseScale: number;
  phase: number;
}

interface ActiveSmokeEffect {
  cloud: SmokeCloud;
  group: THREE.Group;
  puffs: PuffMeta[];
}

interface TntBarrelEntity {
  id: string;
  position: THREE.Vector3;
  group: THREE.Group;
  bodyMat: THREE.MeshLambertMaterial;
  sparkMat: THREE.MeshBasicMaterial;
  sparkMesh: THREE.Mesh;
  hp: number;
  maxHp: number;
  alive: boolean;
  detonating: boolean;
  detonateTimer: number;
  pulsePhase: number;
}

const GRAVITY = 17.5;
const GRENADE_FUSE = 2.0;
const GRENADE_BLAST_RADIUS = 8.2;
const GRENADE_MAX_DAMAGE = 130;
const TNT_BLAST_RADIUS = 10.5;
const TNT_MAX_DAMAGE = 185;
const SMOKE_FUSE = 0.85;
const SMOKE_DURATION = 8.0;
const SMOKE_RADIUS = 5.6;
const SMOKE_PUFF_COUNT = 14;

function createTntLabelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffca28';
  ctx.fillRect(0, 0, 512, 128);
  // Caution border stripes
  ctx.fillStyle = '#1b1429';
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillRect(0, 112, 512, 16);
  // Bold repeated "TNT" around barrel circumference
  ctx.font = '900 72px "Fredoka", "Impact", "Arial Rounded MT Bold", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1b1429';
  ctx.fillText('TNT', 128, 68);
  ctx.fillText('TNT', 384, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/**
 * Pure 3D segment-to-sphere intersection test against active smoke clouds.
 * Returns true if the line of sight between posA and posB passes through any smoke cloud.
 */
export function checkSegmentObscuredBySmoke(
  posA: THREE.Vector3,
  posB: THREE.Vector3,
  clouds: SmokeCloud[]
): boolean {
  if (clouds.length === 0) return false;
  const abX = posB.x - posA.x;
  const abY = posB.y - posA.y;
  const abZ = posB.z - posA.z;
  const abLenSq = abX * abX + abY * abY + abZ * abZ;

  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (c.remaining <= 0) continue;
    const r = c.radius;
    const rSq = r * r;

    if (abLenSq < 1e-6) {
      if (posA.distanceToSquared(c.position) <= rSq) return true;
      continue;
    }

    const acX = c.position.x - posA.x;
    const acY = c.position.y - posA.y;
    const acZ = c.position.z - posA.z;
    let t = (acX * abX + acY * abY + acZ * abZ) / abLenSq;
    t = Math.max(0, Math.min(1, t));

    const closestX = posA.x + abX * t;
    const closestY = posA.y + abY * t;
    const closestZ = posA.z + abZ * t;

    const dx = c.position.x - closestX;
    const dy = c.position.y - closestY;
    const dz = c.position.z - closestZ;
    if (dx * dx + dy * dy + dz * dz <= rSq) {
      return true;
    }
  }
  return false;
}

export class Throwables {
  private scene: THREE.Scene;
  private vfx: VFXSystem;
  private callbacks: ThrowablesCallbacks;
  private root: THREE.Group;

  private activeThrowables: ActiveThrowable[] = [];
  private activeSmokes: ActiveSmokeEffect[] = [];
  private tntBarrels: TntBarrelEntity[] = [];
  private nextId = 1;

  // Shared geometries & textures for Quest 3 performance
  private grenadeBodyGeo: THREE.SphereGeometry;
  private grenadeBandGeo: THREE.CylinderGeometry;
  private grenadeCapGeo: THREE.CylinderGeometry;
  private grenadeLedGeo: THREE.SphereGeometry;
  private smokeCanGeo: THREE.CylinderGeometry;
  private smokeStripeGeo: THREE.CylinderGeometry;
  private puffGeo: THREE.IcosahedronGeometry;

  private tntBodyGeo: THREE.CylinderGeometry;
  private tntBandGeo: THREE.CylinderGeometry;
  private tntLabelGeo: THREE.CylinderGeometry;
  private tntLabelTex: THREE.CanvasTexture;

  private tmpVec = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    vfx: VFXSystem,
    callbacks: ThrowablesCallbacks = {}
  ) {
    this.scene = scene;
    this.vfx = vfx;
    this.callbacks = callbacks;
    this.root = new THREE.Group();
    this.root.name = 'ThrowablesRoot';
    this.scene.add(this.root);

    this.grenadeBodyGeo = new THREE.SphereGeometry(0.19, 12, 10);
    this.grenadeBandGeo = new THREE.CylinderGeometry(0.205, 0.205, 0.08, 12);
    this.grenadeCapGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.12, 10);
    this.grenadeLedGeo = new THREE.SphereGeometry(0.06, 8, 8);

    this.smokeCanGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.36, 12);
    this.smokeStripeGeo = new THREE.CylinderGeometry(0.138, 0.138, 0.1, 12);
    this.puffGeo = new THREE.IcosahedronGeometry(1.0, 1);

    this.tntBodyGeo = new THREE.CylinderGeometry(0.56, 0.56, 1.38, 14);
    this.tntBandGeo = new THREE.CylinderGeometry(0.59, 0.59, 0.11, 14);
    this.tntLabelGeo = new THREE.CylinderGeometry(0.578, 0.578, 0.44, 14, 1, true);
    this.tntLabelTex = createTntLabelTexture();
  }

  private buildGrenadeMesh(): { group: THREE.Group; ledMat: THREE.MeshBasicMaterial } {
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x43a047 });
    const body = new THREE.Mesh(this.grenadeBodyGeo, bodyMat);
    group.add(body);

    const bandMat = new THREE.MeshLambertMaterial({ color: 0xffca28 });
    const band = new THREE.Mesh(this.grenadeBandGeo, bandMat);
    group.add(band);

    const capMat = new THREE.MeshLambertMaterial({ color: 0x455a64 });
    const cap = new THREE.Mesh(this.grenadeCapGeo, capMat);
    cap.position.y = 0.2;
    group.add(cap);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff1744 });
    const led = new THREE.Mesh(this.grenadeLedGeo, ledMat);
    led.position.y = 0.28;
    group.add(led);

    return { group, ledMat };
  }

  private buildSmokeMesh(): { group: THREE.Group; ledMat: THREE.MeshBasicMaterial } {
    const group = new THREE.Group();

    const canMat = new THREE.MeshLambertMaterial({ color: 0xeceff1 });
    const can = new THREE.Mesh(this.smokeCanGeo, canMat);
    group.add(can);

    const stripeMat = new THREE.MeshLambertMaterial({ color: 0x00e5ff });
    const stripe = new THREE.Mesh(this.smokeStripeGeo, stripeMat);
    group.add(stripe);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const led = new THREE.Mesh(this.grenadeLedGeo, ledMat);
    led.position.y = 0.21;
    group.add(led);

    return { group, ledMat };
  }

  /**
   * Spawns explosive red Cartoon TNT Barrels that detonate in huge chain-reaction fireballs
   * + shockwaves launching nearby Plush-Zombies flying!
   */
  public spawnTntBarrels(positions: THREE.Vector3[]): void {
    this.clearTntBarrels();

    const hoopMat = new THREE.MeshLambertMaterial({ color: 0x263238 });
    const labelMat = new THREE.MeshLambertMaterial({ map: this.tntLabelTex });
    const fuseMat = new THREE.MeshLambertMaterial({ color: 0xd7ccc8 });
    const fuseGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.26, 6);
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);

    for (const rawPos of positions) {
      const id = `tnt_barrel_${this.nextId++}`;
      const pos = rawPos.clone();
      const group = new THREE.Group();
      group.position.set(pos.x, pos.y + 0.69, pos.z);

      const bodyMat = new THREE.MeshLambertMaterial({
        color: 0xe53935,
        emissive: 0x4a0000,
        emissiveIntensity: 0.25
      });
      const body = new THREE.Mesh(this.tntBodyGeo, bodyMat);
      body.castShadow = true;
      group.add(body);

      const label = new THREE.Mesh(this.tntLabelGeo, labelMat);
      group.add(label);

      for (const yOff of [-0.54, 0.54]) {
        const hoop = new THREE.Mesh(this.tntBandGeo, hoopMat);
        hoop.position.y = yOff;
        group.add(hoop);
      }

      const fuse = new THREE.Mesh(fuseGeo, fuseMat);
      fuse.position.set(0, 0.8, 0);
      fuse.rotation.z = 0.25;
      group.add(fuse);

      const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffeb3b });
      const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat);
      sparkMesh.position.set(-0.04, 0.94, 0);
      group.add(sparkMesh);

      this.root.add(group);
      this.tntBarrels.push({
        id,
        position: new THREE.Vector3(pos.x, pos.y + 0.72, pos.z),
        group,
        bodyMat,
        sparkMat,
        sparkMesh,
        hp: 24,
        maxHp: 24,
        alive: true,
        detonating: false,
        detonateTimer: 0,
        pulsePhase: Math.random() * Math.PI * 2
      });
    }
  }

  public clearTntBarrels(): void {
    for (const b of this.tntBarrels) {
      this.root.remove(b.group);
      b.bodyMat.dispose();
      b.sparkMat.dispose();
    }
    this.tntBarrels.length = 0;
  }

  public getTntCount(): number {
    let n = 0;
    for (const b of this.tntBarrels) {
      if (b.alive) n++;
    }
    return n;
  }

  /**
   * Triggers the nearest live TNT barrel (handy for debug/showcase or quick chain-reaction demo!).
   */
  public detonateNearestTnt(origin?: THREE.Vector3): boolean {
    let best: TntBarrelEntity | null = null;
    let bestDist = Infinity;
    for (const b of this.tntBarrels) {
      if (!b.alive || b.detonating) continue;
      const d = origin ? origin.distanceTo(b.position) : 0;
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if (!best) return false;
    this.primeTntBarrel(best, 0.02);
    return true;
  }

  private primeTntBarrel(barrel: TntBarrelEntity, delay = 0.08): void {
    if (!barrel.alive || barrel.detonating) return;
    barrel.detonating = true;
    barrel.detonateTimer = delay;
    barrel.bodyMat.color.setHex(0xffffff);
    barrel.bodyMat.emissive.setHex(0xffab00);
    barrel.bodyMat.emissiveIntensity = 1.0;
  }

  public getTntDamageTargets(): DamageTarget[] {
    const list: DamageTarget[] = [];
    for (const b of this.tntBarrels) {
      if (!b.alive) continue;
      list.push({
        id: b.id,
        kind: 'target_dummy',
        team: 'neutral',
        position: b.position.clone(),
        radius: 0.9,
        hp: b.hp,
        maxHp: b.maxHp,
        alive: b.alive,
        onHit: (damage, hitPos) => {
          if (!b.alive || b.detonating) return;
          b.hp -= damage;
          this.vfx.spawnHitSparks(hitPos, 0xffab00, 8);
          if (b.hp <= 0) {
            this.primeTntBarrel(b, 0.06);
          } else {
            b.bodyMat.emissive.setHex(0xff6d00);
            b.bodyMat.emissiveIntensity = 0.85;
          }
        }
      });
    }
    return list;
  }

  private explodeTntBarrel(barrel: TntBarrelEntity, targets: DamageTarget[]): void {
    barrel.alive = false;
    this.root.remove(barrel.group);
    barrel.bodyMat.dispose();
    barrel.sparkMat.dispose();

    const pos = barrel.position;
    this.vfx.spawnExplosion(pos, TNT_BLAST_RADIUS, 0xff3d00);
    this.vfx.spawnShockwave(pos, 0xffeb3b, TNT_BLAST_RADIUS * 1.15, 0.62);
    this.vfx.spawnComicPop(
      pos.clone().add(new THREE.Vector3(0, 1.9, 0)),
      'KABOOM!',
      '#ffeb3b',
      1.35
    );
    this.callbacks.onTntExplode?.(pos, TNT_BLAST_RADIUS);
    this.callbacks.onGrenadeExplode?.(pos, TNT_BLAST_RADIUS);

    // Damage & super-launch nearby enemies!
    for (const target of targets) {
      if (!target.alive) continue;
      if (target.kind === 'player') continue;
      if (target.id === barrel.id) continue;

      const dist = pos.distanceTo(target.position);
      const effectiveDist = Math.max(0, dist - target.radius);
      if (effectiveDist <= TNT_BLAST_RADIUS) {
        const falloff = 1 - effectiveDist / TNT_BLAST_RADIUS;
        const dmg = Math.round(TNT_MAX_DAMAGE * (0.45 + 0.55 * falloff));
        target.onHit(dmg, target.position.clone(), 'explosion');

        const knockDir = this.tmpVec.subVectors(target.position, pos);
        knockDir.y = 0;
        if (knockDir.lengthSq() < 0.001) {
          knockDir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        }
        knockDir.normalize();
        const impulse = knockDir.clone().multiplyScalar(15 + 12 * falloff);
        impulse.y = 9.5 + 6.5 * falloff;
        this.callbacks.onKnockback?.(target.id, impulse);
      }
    }

    // Chain-reaction nearby TNT barrels with juicy domino stagger!
    for (const other of this.tntBarrels) {
      if (!other.alive || other.detonating || other === barrel) continue;
      if (pos.distanceTo(other.position) <= TNT_BLAST_RADIUS + 1.0) {
        this.primeTntBarrel(other, 0.16);
      }
    }
  }

  public throwGrenade(
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    playerState?: PlayerState
  ): boolean {
    if (playerState) {
      if (playerState.grenades <= 0) {
        this.callbacks.onNotify?.('No Grenades left! Buy or loot more!', 'warn');
        return false;
      }
      playerState.grenades--;
    }

    const { group, ledMat } = this.buildGrenadeMesh();
    group.position.copy(origin);
    this.root.add(group);

    this.activeThrowables.push({
      id: `grenade_${this.nextId++}`,
      kind: 'grenade',
      mesh: group,
      ledMat,
      position: origin.clone(),
      velocity: velocity.clone(),
      spin: new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10
      ),
      fuse: GRENADE_FUSE,
      maxFuse: GRENADE_FUSE,
      beepAccum: 0,
      bounces: 0,
      radius: 0.2
    });

    this.callbacks.onGrenadeThrow?.();
    return true;
  }

  public throwSmokeBomb(
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    playerState?: PlayerState
  ): boolean {
    if (playerState) {
      if (playerState.smokeBombs <= 0) {
        this.callbacks.onNotify?.('No Smoke Bombs left! Buy or loot more!', 'warn');
        return false;
      }
      playerState.smokeBombs--;
    }

    const { group, ledMat } = this.buildSmokeMesh();
    group.position.copy(origin);
    this.root.add(group);

    this.activeThrowables.push({
      id: `smoke_${this.nextId++}`,
      kind: 'smoke',
      mesh: group,
      ledMat,
      position: origin.clone(),
      velocity: velocity.clone(),
      spin: new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12
      ),
      fuse: SMOKE_FUSE,
      maxFuse: SMOKE_FUSE,
      beepAccum: 0,
      bounces: 0,
      radius: 0.18
    });

    this.callbacks.onSmokeThrow?.();
    return true;
  }

  public deploySmokeCloud(center: THREE.Vector3): SmokeCloud {
    const id = `smoke_cloud_${this.nextId++}`;
    const cloudPos = center.clone();
    cloudPos.y = Math.max(cloudPos.y + 0.9, 1.1);

    const cloud: SmokeCloud = {
      id,
      position: cloudPos,
      radius: SMOKE_RADIUS,
      remaining: SMOKE_DURATION,
      maxDuration: SMOKE_DURATION
    };

    const group = new THREE.Group();
    group.position.copy(cloudPos);
    const puffs: PuffMeta[] = [];

    for (let i = 0; i < SMOKE_PUFF_COUNT; i++) {
      const isCenter = i < 2;
      const ringAngle = ((i - 2) / (SMOKE_PUFF_COUNT - 2)) * Math.PI * 2;
      const dist = isCenter ? 0.5 : 1.5 + (i % 3) * 0.95;
      const yOff = isCenter ? 0.4 + i * 0.9 : -0.4 + (i % 4) * 0.65;

      const offset = new THREE.Vector3(
        Math.cos(ringAngle) * dist,
        yOff,
        Math.sin(ringAngle) * dist
      );

      const isCyanTint = i % 3 === 0;
      const mat = new THREE.MeshLambertMaterial({
        color: isCyanTint ? 0xb2ebf2 : 0xf5f9ff,
        emissive: isCyanTint ? 0x004d5c : 0x263238,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.78,
        depthWrite: false
      });

      const mesh = new THREE.Mesh(this.puffGeo, mat);
      const baseScale = isCenter ? 2.1 : 1.45 + (i % 3) * 0.35;
      mesh.position.copy(offset).multiplyScalar(0.15);
      mesh.scale.setScalar(0.1);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      group.add(mesh);

      puffs.push({
        mesh,
        mat,
        offset,
        baseScale,
        phase: i * 0.75
      });
    }

    this.root.add(group);
    this.activeSmokes.push({ cloud, group, puffs });

    this.vfx.spawnShockwave(center, 0x80deea, SMOKE_RADIUS, 0.55);
    this.vfx.spawnPopup(
      cloudPos.clone().add(new THREE.Vector3(0, 1.8, 0)),
      'SMOKE SCREEN!',
      '#80deea',
      0.95
    );
    this.callbacks.onSmokeDeploy?.(cloudPos);

    return cloud;
  }

  public isObscuredBySmoke(posA: THREE.Vector3, posB: THREE.Vector3): boolean {
    if (this.activeSmokes.length === 0) return false;
    const clouds = this.activeSmokes.map((s) => s.cloud);
    return checkSegmentObscuredBySmoke(posA, posB, clouds);
  }

  public getSmokeClouds(): SmokeCloud[] {
    return this.activeSmokes.map((s) => s.cloud);
  }

  private detonateGrenade(item: ActiveThrowable, targets: DamageTarget[]): void {
    const pos = item.position;
    this.vfx.spawnExplosion(pos, GRENADE_BLAST_RADIUS, 0xff6d00);
    this.vfx.spawnComicPop(
      pos.clone().add(new THREE.Vector3(0, 1.6, 0)),
      'BOOM!',
      '#ffeb3b',
      1.25
    );
    this.callbacks.onGrenadeExplode?.(pos, GRENADE_BLAST_RADIUS);

    for (const target of targets) {
      if (!target.alive) continue;
      if (target.kind === 'player') continue;

      const dist = pos.distanceTo(target.position);
      const effectiveDist = Math.max(0, dist - target.radius);
      if (effectiveDist <= GRENADE_BLAST_RADIUS) {
        const falloff = 1 - effectiveDist / GRENADE_BLAST_RADIUS;
        const dmg = Math.round(GRENADE_MAX_DAMAGE * (0.35 + 0.65 * falloff));
        target.onHit(dmg, target.position.clone(), 'explosion');

        const knockDir = this.tmpVec.subVectors(target.position, pos);
        knockDir.y = 0;
        if (knockDir.lengthSq() < 0.001) {
          knockDir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        }
        knockDir.normalize();
        const impulse = knockDir.clone().multiplyScalar(12 + 11 * falloff);
        impulse.y = 8.0 + 6.0 * falloff;
        this.callbacks.onKnockback?.(target.id, impulse);
      }
    }

    // Trigger any TNT barrels caught in the grenade blast!
    for (const b of this.tntBarrels) {
      if (!b.alive || b.detonating) continue;
      if (pos.distanceTo(b.position) <= GRENADE_BLAST_RADIUS + 0.8) {
        this.primeTntBarrel(b, 0.12);
      }
    }
  }

  private bounceAgainstColliders(item: ActiveThrowable, colliders: ColliderBox[]): void {
    const r = item.radius;
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (box.tag === 'safezone' || box.tag === 'portal') continue;

      const cx = Math.max(box.min.x, Math.min(item.position.x, box.max.x));
      const cy = Math.max(box.min.y, Math.min(item.position.y, box.max.y));
      const cz = Math.max(box.min.z, Math.min(item.position.z, box.max.z));

      const dx = item.position.x - cx;
      const dy = item.position.y - cy;
      const dz = item.position.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < r * r) {
        const dist = Math.sqrt(distSq);
        let nx = 0;
        let ny = 1;
        let nz = 0;
        if (dist > 1e-4) {
          nx = dx / dist;
          ny = dy / dist;
          nz = dz / dist;
        }
        const penetration = r - dist;
        item.position.x += nx * penetration;
        item.position.y += ny * penetration;
        item.position.z += nz * penetration;

        const vn = item.velocity.x * nx + item.velocity.y * ny + item.velocity.z * nz;
        if (vn < 0) {
          const restitution = box.tag === 'bounce' ? 1.15 : 0.52;
          item.velocity.x -= (1 + restitution) * vn * nx;
          item.velocity.y -= (1 + restitution) * vn * ny;
          item.velocity.z -= (1 + restitution) * vn * nz;
          item.velocity.x *= 0.84;
          item.velocity.z *= 0.84;
          item.bounces++;
        }
      }
    }

    if (item.position.y < r) {
      item.position.y = r;
      if (item.velocity.y < 0) {
        item.velocity.y = -item.velocity.y * 0.48;
        item.velocity.x *= 0.82;
        item.velocity.z *= 0.82;
        item.bounces++;
      }
    }
  }

  public update(
    dt: number,
    colliders: ColliderBox[],
    targets: DamageTarget[]
  ): void {
    const clampedDt = Math.min(dt, 0.05);

    // 1. Update airborne / bouncing throwables
    for (let i = this.activeThrowables.length - 1; i >= 0; i--) {
      const item = this.activeThrowables[i];
      item.fuse -= clampedDt;
      item.velocity.y -= GRAVITY * clampedDt;
      item.position.addScaledVector(item.velocity, clampedDt);

      this.bounceAgainstColliders(item, colliders);

      item.mesh.position.copy(item.position);
      item.mesh.rotation.x += item.spin.x * clampedDt;
      item.mesh.rotation.y += item.spin.y * clampedDt;
      item.mesh.rotation.z += item.spin.z * clampedDt;

      if (item.kind === 'grenade') {
        const urgency = 1 - Math.max(0, item.fuse / item.maxFuse);
        const beepInterval = 0.34 - urgency * 0.24;
        item.beepAccum += clampedDt;
        const flashOn = Math.sin(item.fuse * (14 + urgency * 28)) > 0;
        item.ledMat.color.setHex(flashOn ? 0xff1744 : 0xffeb3b);
        const pulseScale = 1 + (flashOn ? 0.14 * urgency : 0);
        item.mesh.scale.setScalar(pulseScale);

        if (item.beepAccum >= beepInterval) {
          item.beepAccum = 0;
          this.callbacks.onGrenadeBeep?.(item.position);
        }
      }

      const shouldPop =
        item.fuse <= 0 || (item.kind === 'smoke' && item.bounces >= 2 && item.fuse < 0.55);

      if (shouldPop) {
        this.root.remove(item.mesh);
        if (item.kind === 'grenade') {
          this.detonateGrenade(item, targets);
        } else {
          this.deploySmokeCloud(item.position);
        }
        this.activeThrowables.splice(i, 1);
      }
    }

    // 2. Update Explosive Cartoon TNT Barrels!
    for (let i = this.tntBarrels.length - 1; i >= 0; i--) {
      const b = this.tntBarrels[i];
      if (!b.alive) {
        this.tntBarrels.splice(i, 1);
        continue;
      }
      b.pulsePhase += clampedDt * 12;
      // Sizzling fuse spark animation
      const sparkScale = 0.8 + Math.sin(b.pulsePhase) * 0.4;
      b.sparkMesh.scale.setScalar(sparkScale);
      b.sparkMesh.rotation.y += clampedDt * 8;
      b.sparkMat.color.setHex(Math.sin(b.pulsePhase * 1.3) > 0 ? 0xffeb3b : 0xff5722);

      if (b.detonating) {
        b.detonateTimer -= clampedDt;
        const swell = 1 + (1 - Math.max(0, b.detonateTimer / 0.16)) * 0.22;
        b.group.scale.setScalar(swell);
        if (b.detonateTimer <= 0) {
          this.explodeTntBarrel(b, targets);
          this.tntBarrels.splice(i, 1);
        }
      }
    }

    // 3. Update billowing Smoke Clouds
    for (let i = this.activeSmokes.length - 1; i >= 0; i--) {
      const fx = this.activeSmokes[i];
      fx.cloud.remaining -= clampedDt;
      const elapsed = fx.cloud.maxDuration - fx.cloud.remaining;

      if (fx.cloud.remaining <= 0) {
        this.root.remove(fx.group);
        for (const p of fx.puffs) {
          p.mat.dispose();
        }
        this.activeSmokes.splice(i, 1);
        continue;
      }

      const expandT = Math.min(1, elapsed / 0.55);
      const expandEase = 1 - Math.pow(1 - expandT, 3);
      const fadeT = fx.cloud.remaining < 1.6 ? Math.max(0, fx.cloud.remaining / 1.6) : 1;

      for (const puff of fx.puffs) {
        const wobble = Math.sin(elapsed * 2.1 + puff.phase) * 0.14;
        const bobY = Math.cos(elapsed * 1.6 + puff.phase) * 0.2;
        puff.mesh.position.set(
          puff.offset.x * expandEase,
          puff.offset.y * expandEase + bobY,
          puff.offset.z * expandEase
        );
        const s = puff.baseScale * expandEase * (0.92 + wobble) * (0.55 + 0.45 * fadeT);
        puff.mesh.scale.setScalar(Math.max(0.05, s));
        puff.mesh.rotation.y += clampedDt * 0.35;
        puff.mat.opacity = 0.76 * fadeT;
      }
    }
  }

  public clear(): void {
    for (const item of this.activeThrowables) {
      this.root.remove(item.mesh);
    }
    this.activeThrowables.length = 0;

    for (const fx of this.activeSmokes) {
      this.root.remove(fx.group);
      for (const p of fx.puffs) {
        p.mat.dispose();
      }
    }
    this.activeSmokes.length = 0;

    this.clearTntBarrels();
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.root);
    this.grenadeBodyGeo.dispose();
    this.grenadeBandGeo.dispose();
    this.grenadeCapGeo.dispose();
    this.grenadeLedGeo.dispose();
    this.smokeCanGeo.dispose();
    this.smokeStripeGeo.dispose();
    this.puffGeo.dispose();
    this.tntBodyGeo.dispose();
    this.tntBandGeo.dispose();
    this.tntLabelGeo.dispose();
    this.tntLabelTex.dispose();
  }
}
