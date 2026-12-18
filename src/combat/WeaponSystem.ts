import * as THREE from 'three';
import {
  WEAPON_DEFS,
  WEAPON_ORDER,
  type AimRay,
  type ColliderBox,
  type DamageTarget,
  type InteractableTarget,
  type PlayerState,
  type ProjectileEvent,
  type ProjectileOwner,
  type WeaponDef,
  type WeaponId
} from '../types';
import { VFXSystem } from './VFXSystem';

export type LootKind = 'weapon' | 'shells' | 'grenade' | 'smoke' | 'crystals' | 'medkit';

export interface UpgradeStatus {
  canUpgrade: boolean;
  isMaxTier: boolean;
  currentWeapon: WeaponDef;
  nextWeapon: WeaponDef | null;
  killsRequired: number;
  currentKills: number;
  crystalCost: number;
  currentCrystals: number;
  reason: string;
}

export interface ComboState {
  count: number;
  timer: number;
  maxTimer: number;
  label: string;
}

export interface AmmoStatus {
  isInfinite: boolean;
  ammoInMag: number;
  magSize: number;
  shells: number;
  isReloading: boolean;
  reloadTimer: number;
}

export interface WeaponSystemCallbacks {
  onFire?: (weaponId: WeaponId, pos: THREE.Vector3) => void;
  onReload?: (weaponId: WeaponId) => void;
  onUpgrade?: (newWeapon: WeaponDef, copies: number) => void;
  onDowngrade?: (fallbackWeapon: WeaponDef) => void;
  onCopyLost?: (remainingCopies: number, weapon: WeaponDef) => void;
  onAutoFallback?: (fallbackWeapon: WeaponDef) => void;
  onGatlingStolen?: () => void;
  onLootPickup?: (kind: LootKind, label: string, weaponId?: WeaponId) => void;
  onHitConfirm?: (target: DamageTarget, damage: number) => void;
  onComboChange?: (count: number, timer: number, label: string) => void;
  onNotify?: (msg: string, tone?: 'info' | 'good' | 'warn') => void;
  onKnockback?: (targetId: string, impulse: THREE.Vector3) => void;
}

export const UPGRADE_CRYSTAL_COSTS: Record<number, number> = {
  2: 15,
  3: 30,
  4: 50,
  5: 80
};

interface PooledProjectile {
  active: boolean;
  mesh: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  auraMat: THREE.MeshBasicMaterial;
  trailMat: THREE.MeshBasicMaterial;
  coreMesh: THREE.Mesh;
  auraMesh: THREE.Mesh;
  trailMesh: THREE.Mesh;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  damage: number;
  color: number;
  owner: ProjectileOwner;
  weaponId?: WeaponId;
  radius: number;
  splashRadius: number;
  bouncy: boolean;
  bouncesLeft: number;
}

interface LootDropEntity {
  id: string;
  kind: LootKind;
  weaponId?: WeaponId;
  amount: number;
  label: string;
  position: THREE.Vector3;
  baseY: number;
  age: number;
  maxAge: number;
  group: THREE.Group;
  itemMesh: THREE.Object3D;
  ringMesh: THREE.Mesh;
}

const MAX_PROJECTILES = 120;
const PLASMA_GRAVITY = 12.5;
const COMBO_WINDOW = 5.5;

function createLaserBeam(color: number, startZ: number, length = 14): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(0.0045, 0.0045, length, 5);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.42,
    depthWrite: false
  });
  const beam = new THREE.Mesh(geo, mat);
  beam.name = 'laser_sight';
  beam.position.set(0, 0.04, startZ - length * 0.5);
  return beam;
}

/**
 * Builds one of the 5 iconic sculpted cartoonish 3D weapons procedurally!
 * Oriented pointing along -Z (Three.js forward) with grip at origin.
 */
export function buildWeaponMesh(weaponId: WeaponId, includeLaser = false): THREE.Group {
  const root = new THREE.Group();
  root.name = `weapon_${weaponId}`;

  const gunmetalMat = new THREE.MeshLambertMaterial({ color: 0x2c3844 });
  const darkGripMat = new THREE.MeshLambertMaterial({ color: 0x4e342e });
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x8d5524 });
  const brassMat = new THREE.MeshLambertMaterial({
    color: 0xffca28,
    emissive: 0x4d3300,
    emissiveIntensity: 0.3
  });
  const goldTrimMat = new THREE.MeshLambertMaterial({
    color: 0xffd54f,
    emissive: 0x5c3c00,
    emissiveIntensity: 0.35
  });

  if (weaponId === 'acorn_pistol') {
    // 1. ACORN POP PISTOL: sculpted ergonomic grip, wooden-and-gold acorn drum chamber,
    //    flared brass barrel, animated slide, glowing lime iron sight & laser!
    const acornMat = new THREE.MeshLambertMaterial({ color: 0xd9822b });
    const capMat = new THREE.MeshLambertMaterial({ color: 0x5d4037 });
    const wrapMat = new THREE.MeshLambertMaterial({ color: 0xff7043 });

    // Sculpted ergonomic rounded grip + plushie tape wrap
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.13, 6, 10), darkGripMat);
    grip.position.set(0, -0.085, 0.055);
    grip.rotation.x = 0.28;
    root.add(grip);

    const gripWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.048, 0.06, 10), wrapMat);
    gripWrap.position.set(0, -0.075, 0.052);
    gripWrap.rotation.x = 0.28;
    root.add(gripWrap);

    // Curved brass trigger guard + trigger
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.009, 6, 12, Math.PI), brassMat);
    guard.rotation.y = Math.PI / 2;
    guard.rotation.z = Math.PI;
    guard.position.set(0, -0.025, -0.02);
    root.add(guard);

    // Chunky wooden-and-gold Acorn Drum Chamber!
    const acornDrum = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), acornMat);
    acornDrum.scale.set(1.0, 0.92, 1.15);
    acornDrum.position.set(0, 0.035, -0.065);
    root.add(acornDrum);

    const acornCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
      capMat
    );
    acornCap.rotation.x = -Math.PI / 2;
    acornCap.position.set(0, 0.035, -0.045);
    root.add(acornCap);

    // Gold decorative ribs around acorn drum
    const drumBand = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.011, 6, 14), goldTrimMat);
    drumBand.position.set(0, 0.035, -0.065);
    root.add(drumBand);

    // Animated Top Slide (kicks back when firing!)
    const slide = new THREE.Group();
    slide.name = 'pistol_slide';
    const slideBody = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.24, 10), gunmetalMat);
    slideBody.rotation.x = Math.PI / 2;
    slideBody.position.set(0, 0.072, -0.06);
    slide.add(slideBody);

    // Glowing green fiber-optic rear + front sights
    const sightMat = new THREE.MeshBasicMaterial({ color: 0x76ff03 });
    for (const xOff of [-0.024, 0.024]) {
      const rearDot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), sightMat);
      rearDot.position.set(xOff, 0.125, 0.03);
      slide.add(rearDot);
    }
    const frontSight = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), sightMat);
    frontSight.position.set(0, 0.125, -0.24);
    slide.add(frontSight);
    root.add(slide);

    // Flared Brass Barrel + Crown Muzzle Ring
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.22, 12), brassMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.042, -0.23);
    root.add(barrel);

    const muzzleFlare = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.012, 8, 14), goldTrimMat);
    muzzleFlare.position.set(0, 0.042, -0.34);
    root.add(muzzleFlare);

    // Underbarrel mini laser emitter
    const laserModule = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8), gunmetalMat);
    laserModule.rotation.x = Math.PI / 2;
    laserModule.position.set(0, -0.01, -0.2);
    root.add(laserModule);

    if (includeLaser) {
      const laser = createLaserBeam(0x76ff03, -0.25, 13);
      laser.position.y = -0.01;
      root.add(laser);
    }
  } else if (weaponId === 'banana_shotgun') {
    // 2. BANANA BOOM SHOTGUN: Unmistakable bright-yellow TWIN CURVED BANANA BARRELS,
    //    taped wooden pump forend, gleaming brass breech, glowing bead!
    const bananaMat = new THREE.MeshLambertMaterial({
      color: 0xffeb3b,
      emissive: 0x4a3d00,
      emissiveIntensity: 0.22
    });
    const tipMat = new THREE.MeshLambertMaterial({ color: 0x4e342e });
    const tapeMat = new THREE.MeshLambertMaterial({ color: 0xf5f5f5 });

    // Sculpted wooden shotgun stock & curved grip
    const stock = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.19, 6, 10), woodMat);
    stock.position.set(0, -0.07, 0.12);
    stock.rotation.x = 0.55;
    root.add(stock);

    // Gleaming brass breech block
    const breech = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.125, 0.2), brassMat);
    breech.position.set(0, 0.035, -0.03);
    root.add(breech);

    // Twin Curved Cartoon Banana Barrels! (3 smooth angled segments forming unmistakable banana curve)
    for (const xOff of [-0.056, 0.056]) {
      const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.044, 0.2, 10), bananaMat);
      seg1.rotation.x = Math.PI / 2 - 0.14;
      seg1.position.set(xOff, 0.068, -0.2);
      root.add(seg1);

      const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.22, 10), bananaMat);
      seg2.rotation.x = Math.PI / 2 + 0.04;
      seg2.position.set(xOff, 0.075, -0.39);
      root.add(seg2);

      const seg3 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 0.16, 10), bananaMat);
      seg3.rotation.x = Math.PI / 2 + 0.22;
      seg3.position.set(xOff, 0.052, -0.55);
      root.add(seg3);

      // Brown banana tips at the muzzles!
      const muzzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.055, 10), tipMat);
      muzzleTip.rotation.x = Math.PI / 2 + 0.24;
      muzzleTip.position.set(xOff, 0.034, -0.635);
      root.add(muzzleTip);
    }

    // Center brass barrel clamp + glowing golden front bead sight
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.095, 0.055), brassMat);
    clamp.position.set(0, 0.07, -0.45);
    root.add(clamp);

    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff5722 })
    );
    bead.position.set(0, 0.125, -0.45);
    root.add(bead);

    // Animated taped wooden pump forend!
    const pumpGroup = new THREE.Group();
    pumpGroup.name = 'shotgun_pump';
    const pumpWood = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.16, 6, 10), woodMat);
    pumpWood.rotation.x = Math.PI / 2;
    pumpWood.position.set(0, -0.02, -0.32);
    pumpGroup.add(pumpWood);
    for (const zOff of [-0.26, -0.38]) {
      const tape = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.03, 10), tapeMat);
      tape.rotation.x = Math.PI / 2;
      tape.position.set(0, -0.02, zOff);
      pumpGroup.add(tape);
    }
    root.add(pumpGroup);

    if (includeLaser) {
      const laser = createLaserBeam(0xffeb3b, -0.64, 11);
      laser.position.y = 0.04;
      root.add(laser);
    }
  } else if (weaponId === 'crystal_rifle') {
    // 3. CRYSTAL PULSE RIFLE: Sleek stylized sci-fi cartoon blaster with an OPEN ENERGY CHAMBER
    //    containing a SPINNING CYAN CRYSTAL, glowing neon side rails & holo sight!
    const navyMat = new THREE.MeshLambertMaterial({ color: 0x1e2a3a });
    const whiteMat = new THREE.MeshLambertMaterial({ color: 0xe3f2fd });
    const cyanGlow = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const tealTrim = new THREE.MeshLambertMaterial({ color: 0x26c6da });

    // Ergonomic grip & rear energy stock
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.14, 6, 10), navyMat);
    grip.position.set(0, -0.085, 0.05);
    grip.rotation.x = 0.24;
    root.add(grip);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.22), whiteMat);
    stock.position.set(0, 0.01, 0.14);
    root.add(stock);

    // Lower chassis & upper bridge creating an OPEN ENERGY CHAMBER in the center!
    const lowerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.56), navyMat);
    lowerFrame.position.set(0, -0.025, -0.2);
    root.add(lowerFrame);

    const upperBridge = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.045, 0.54), whiteMat);
    upperBridge.position.set(0, 0.125, -0.21);
    root.add(upperBridge);

    // Glowing Side Energy Rails flanking the open crystal core!
    for (const xOff of [-0.068, 0.068]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.58, 8), cyanGlow);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(xOff, 0.05, -0.24);
      root.add(rail);
    }

    // SPINNING SUSPENDED CYAN CRYSTAL inside the open chamber!
    const spinCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 0), cyanGlow);
    spinCrystal.name = 'spinning_crystal';
    spinCrystal.scale.set(0.72, 0.72, 1.55);
    spinCrystal.position.set(0, 0.05, -0.22);
    root.add(spinCrystal);

    // Crystal Accelerator Muzzle Tip
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 8, 14), tealTrim);
    muzzleRing.position.set(0, 0.05, -0.56);
    root.add(muzzleRing);

    const barrelCore = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.18, 8), cyanGlow);
    barrelCore.rotation.x = Math.PI / 2;
    barrelCore.position.set(0, 0.05, -0.58);
    root.add(barrelCore);

    // Holographic Ring Sight!
    const holoRing = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 6, 16), cyanGlow);
    holoRing.position.set(0, 0.19, -0.08);
    root.add(holoRing);

    if (includeLaser) {
      const laser = createLaserBeam(0x00e5ff, -0.64, 16);
      laser.position.y = 0.05;
      root.add(laser);
    }
  } else if (weaponId === 'plasma_launcher') {
    // 4. PLASMA ORB LAUNCHER: Chunky cartoon bazooka with a PULSING SWIRLING MAGENTA
    //    PLASMA ORB visible inside the wide flared barrel + plushie grip wrap!
    const violetMat = new THREE.MeshLambertMaterial({ color: 0x6a1b9a });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0xce93d8 });
    const coilGlow = new THREE.MeshBasicMaterial({ color: 0xe040fb });
    const orbCoreGlow = new THREE.MeshBasicMaterial({ color: 0xff80ab });
    const plushWrap = new THREE.MeshLambertMaterial({ color: 0xff7043 });

    // Plushie-wrapped handle
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.14, 6, 10), plushWrap);
    grip.position.set(0, -0.095, 0.04);
    grip.rotation.x = 0.22;
    root.add(grip);

    // Rear bazooka exhaust bell
    const rearBell = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.18, 12), gunmetalMat);
    rearBell.rotation.x = Math.PI / 2;
    rearBell.position.set(0, 0.06, 0.14);
    root.add(rearBell);

    // Chunky main cannon cylinder
    const cannonTube = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.42, 14), violetMat);
    cannonTube.rotation.x = Math.PI / 2;
    cannonTube.position.set(0, 0.06, -0.14);
    root.add(cannonTube);

    // Wide open flared plasma funnel muzzle!
    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.115, 0.22, 14, 1, true),
      new THREE.MeshLambertMaterial({ color: 0x37474f, side: THREE.DoubleSide })
    );
    funnel.rotation.x = Math.PI / 2;
    funnel.position.set(0, 0.06, -0.45);
    root.add(funnel);

    // 3 Glowing energy rings around the barrel
    for (const zOff of [-0.06, -0.22, -0.37]) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.022, 8, 16), coilGlow);
      coil.position.set(0, 0.06, zOff);
      root.add(coil);
    }

    // PULSING SWIRLING PLASMA ORB visible right inside the wide funnel!
    const plasmaGroup = new THREE.Group();
    plasmaGroup.name = 'plasma_core';
    plasmaGroup.position.set(0, 0.06, -0.47);
    const innerOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.088, 1), orbCoreGlow);
    const swirlRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 14), coilGlow);
    const swirlRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 14), coilGlow);
    swirlRing2.rotation.x = Math.PI / 2;
    plasmaGroup.add(innerOrb, swirlRing1, swirlRing2);
    root.add(plasmaGroup);

    // Top sight rail & charge bars
    const topSight = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.05, 0.24), trimMat);
    topSight.position.set(0, 0.19, -0.15);
    root.add(topSight);

    if (includeLaser) {
      const laser = createLaserBeam(0xe040fb, -0.56, 14);
      laser.position.y = 0.06;
      root.add(laser);
    }
  } else {
    // 5. MONK BRASS GATLING: Iconic handheld 6-barrel spinning brass minigun with clamp rings,
    //    chunky ammo drum + visible brass bullet belt, carry handle, monk beads & red-hot barrel tips!
    const sashMat = new THREE.MeshLambertMaterial({ color: 0xff7043 });

    // Sculpted Top Carry Handle with support posts
    const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 8), gunmetalMat);
    handleBar.rotation.x = Math.PI / 2;
    handleBar.position.set(0, 0.22, -0.08);
    root.add(handleBar);
    for (const zOff of [0.04, -0.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.11, 8), gunmetalMat);
      post.position.set(0, 0.165, zOff);
      root.add(post);
    }

    // Rear grip
    const rearGrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.13, 6, 10), darkGripMat);
    rearGrip.position.set(0, -0.065, 0.14);
    rearGrip.rotation.x = 0.2;
    root.add(rearGrip);

    // Heavy rounded motor receiver + Monk Sash wrap + golden prayer beads!
    const receiver = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.135, 0.34, 14), gunmetalMat);
    receiver.rotation.x = Math.PI / 2;
    receiver.position.set(0, 0.04, -0.05);
    root.add(receiver);

    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.138, 0.09, 14), sashMat);
    sash.rotation.x = Math.PI / 2;
    sash.position.set(0, 0.04, -0.05);
    root.add(sash);

    // Monk bead accent collar
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), goldTrimMat);
      bead.position.set(Math.cos(a) * 0.142, 0.04 + Math.sin(a) * 0.142, 0.04);
      root.add(bead);
    }

    // Chunky underslung brass ammo drum + VISIBLE BRASS BULLET BELT!
    const ammoDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.2, 14), brassMat);
    ammoDrum.position.set(0.11, -0.11, -0.07);
    root.add(ammoDrum);

    const drumCap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.215, 12), gunmetalMat);
    drumCap.position.set(0.11, -0.11, -0.07);
    root.add(drumCap);

    // Curved row of 6 gleaming brass bullets feeding from drum into receiver!
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.055, 6), goldTrimMat);
      bullet.rotation.z = Math.PI / 2 - t * 0.9;
      bullet.position.set(
        0.13 - t * 0.04,
        -0.05 + t * 0.095,
        -0.12 + Math.sin(t * Math.PI) * 0.02
      );
      root.add(bullet);
    }

    // ROTATING 6-BARREL BRASS CLUSTER with Front/Rear Clamp Rings + Red-Hot Heat Tips!
    const barrelCluster = new THREE.Group();
    barrelCluster.name = 'gatling_barrels';
    barrelCluster.position.set(0, 0.04, -0.49);

    const barrelGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.58, 8);
    barrelGeo.rotateX(Math.PI / 2);

    const heatTipMat = new THREE.MeshLambertMaterial({
      color: 0xffca28,
      emissive: 0xff3d00,
      emissiveIntensity: 0.05
    });
    const tipGeo = new THREE.CylinderGeometry(0.023, 0.022, 0.11, 8);
    tipGeo.rotateX(Math.PI / 2);

    const heatTipsGroup = new THREE.Group();
    heatTipsGroup.name = 'gatling_heat_tips';

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const bx = Math.cos(angle) * 0.072;
      const by = Math.sin(angle) * 0.072;

      const b = new THREE.Mesh(barrelGeo, brassMat);
      b.position.set(bx, by, 0);
      barrelCluster.add(b);

      const tip = new THREE.Mesh(tipGeo, heatTipMat);
      tip.position.set(bx, by, -0.25);
      heatTipsGroup.add(tip);
    }
    barrelCluster.add(heatTipsGroup);

    // Front & Rear Clamp Rings + Center Spindle
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.54, 8), gunmetalMat);
    spindle.rotation.x = Math.PI / 2;
    barrelCluster.add(spindle);

    for (const zOff of [-0.21, 0.02, 0.2]) {
      const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.042, 14), gunmetalMat);
      clamp.rotation.x = Math.PI / 2;
      clamp.position.z = zOff;
      barrelCluster.add(clamp);

      const brassRim = new THREE.Mesh(new THREE.TorusGeometry(0.103, 0.008, 6, 16), goldTrimMat);
      brassRim.position.z = zOff;
      barrelCluster.add(brassRim);
    }

    root.add(barrelCluster);

    if (includeLaser) {
      const laser = createLaserBeam(0xffd54f, -0.78, 18);
      laser.position.y = 0.04;
      root.add(laser);
    }
  }

  return root;
}

function getComboLabel(count: number): string {
  if (count >= 8) return `x${count} GODLIKE MONK!`;
  if (count >= 5) return `x${count} UNSTOPPABLE!`;
  if (count >= 3) return `x${count} MEGA STREAK!`;
  if (count >= 2) return `x${count} DOUBLE KO!`;
  return '';
}

export class WeaponSystem {
  private scene: THREE.Scene;
  private vfx: VFXSystem;
  private callbacks: WeaponSystemCallbacks;
  private root: THREE.Group;

  private projectiles: PooledProjectile[] = [];
  private projCursor = 0;
  private fireCooldown = 0;
  private reloadTimer = 0;

  // Hand viewmodel attachment state
  private attachedParent: THREE.Object3D | null = null;
  private handWeaponGroup: THREE.Group | null = null;
  private handWeaponId: WeaponId | null = null;
  private recoilAmount = 0;
  private gatlingSpinSpeed = 0;
  private gatlingHeat = 0;
  private animTime = 0;
  private laserSightEnabled = true;

  // Combo Streak Tracker!
  private comboCount = 0;
  private comboTimer = 0;

  // Loot drops
  private lootDrops: LootDropEntity[] = [];
  private nextLootId = 1;

  // Scratch vectors
  private tmpDir = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private tmpVec = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    vfx: VFXSystem,
    callbacks: WeaponSystemCallbacks = {}
  ) {
    this.scene = scene;
    this.vfx = vfx;
    this.callbacks = callbacks;
    this.root = new THREE.Group();
    this.root.name = 'WeaponSystemRoot';
    this.scene.add(this.root);

    // Pre-allocate pooled bright glowing cartoon tracer bolts (Quest 3 friendly!)
    const coreGeo = new THREE.SphereGeometry(0.1, 8, 8);
    const auraGeo = new THREE.SphereGeometry(0.17, 8, 8);
    const trailGeo = new THREE.CylinderGeometry(0.02, 0.085, 1.45, 6);
    trailGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const group = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const auraMat = new THREE.MeshBasicMaterial({
        color: 0xffeb3b,
        transparent: true,
        opacity: 0.72,
        depthWrite: false
      });
      const trailMat = new THREE.MeshBasicMaterial({
        color: 0xffb74d,
        transparent: true,
        opacity: 0.78,
        depthWrite: false
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      const auraMesh = new THREE.Mesh(auraGeo, auraMat);
      const trailMesh = new THREE.Mesh(trailGeo, trailMat);
      trailMesh.position.z = 0.72;
      group.add(coreMesh, auraMesh, trailMesh);
      group.visible = false;
      this.root.add(group);

      this.projectiles.push({
        active: false,
        mesh: group,
        coreMat,
        auraMat,
        trailMat,
        coreMesh,
        auraMesh,
        trailMesh,
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 2.2,
        damage: 20,
        color: 0xffeb3b,
        owner: 'player',
        radius: 0.14,
        splashRadius: 0,
        bouncy: false,
        bouncesLeft: 0
      });
    }
  }

  public getWeaponDef(weaponId: WeaponId): WeaponDef {
    return WEAPON_DEFS[weaponId];
  }

  public getComboState(): ComboState {
    return {
      count: this.comboCount,
      timer: this.comboTimer,
      maxTimer: COMBO_WINDOW,
      label: getComboLabel(this.comboCount)
    };
  }

  public getAmmoStatus(playerState: PlayerState): AmmoStatus {
    const def = WEAPON_DEFS[playerState.activeWeapon];
    const isInfinite = playerState.activeWeapon === 'acorn_pistol' || def.ammoCost === 0;
    const shells = Number.isFinite(playerState.shells)
      ? Math.max(0, Math.floor(playerState.shells))
      : 0;
    const ammoInMag = Number.isFinite(playerState.ammoInMag)
      ? Math.max(0, Math.min(def.magSize, Math.floor(playerState.ammoInMag!)))
      : def.magSize;
    return {
      isInfinite,
      ammoInMag,
      magSize: def.magSize,
      shells,
      isReloading: this.reloadTimer > 0,
      reloadTimer: this.reloadTimer
    };
  }

  public forceResetCooldowns(): void {
    this.fireCooldown = 0;
    this.reloadTimer = 0;
  }

  public setLaserSightEnabled(enabled: boolean): void {
    this.laserSightEnabled = enabled;
    if (this.handWeaponGroup) {
      const beam = this.handWeaponGroup.getObjectByName('laser_sight');
      if (beam) beam.visible = enabled;
    }
  }

  /**
   * Attaches/swaps the sculpted stylized 3D weapon mesh onto a VR hand or Desktop weapon mount.
   */
  public attachWeaponToHand(parent: THREE.Object3D, weaponId: WeaponId): THREE.Group {
    if (this.attachedParent === parent && this.handWeaponId === weaponId && this.handWeaponGroup) {
      return this.handWeaponGroup;
    }
    if (this.handWeaponGroup && this.handWeaponGroup.parent) {
      this.handWeaponGroup.parent.remove(this.handWeaponGroup);
    }
    const mesh = buildWeaponMesh(weaponId, true);
    const beam = mesh.getObjectByName('laser_sight');
    if (beam) beam.visible = this.laserSightEnabled;
    parent.add(mesh);
    this.attachedParent = parent;
    this.handWeaponGroup = mesh;
    this.handWeaponId = weaponId;
    return mesh;
  }

  public getRecoilOffset(): number {
    return this.recoilAmount;
  }

  public getUpgradeStatus(playerState: PlayerState): UpgradeStatus {
    const currentDef =
      WEAPON_DEFS[WEAPON_ORDER[Math.max(0, Math.min(4, playerState.weaponTier - 1))]];
    if (playerState.weaponTier >= WEAPON_ORDER.length) {
      return {
        canUpgrade: false,
        isMaxTier: true,
        currentWeapon: currentDef,
        nextWeapon: null,
        killsRequired: currentDef.killsRequired,
        currentKills: Math.max(playerState.kills, playerState.totalKills),
        crystalCost: 0,
        currentCrystals: playerState.crystals,
        reason: 'MAX TIER REACHED (MONK BRASS GATLING)!'
      };
    }

    const nextTier = playerState.weaponTier + 1;
    const nextId = WEAPON_ORDER[nextTier - 1];
    const nextDef = WEAPON_DEFS[nextId];
    const crystalCost = UPGRADE_CRYSTAL_COSTS[nextTier] ?? 20;
    const currentKills = Math.max(playerState.kills, playerState.totalKills);

    const hasKills = currentKills >= nextDef.killsRequired;
    const hasCrystals = playerState.crystals >= crystalCost;
    const canUpgrade = hasKills && hasCrystals;

    let reason = `UPGRADE READY!`;
    if (!hasKills && !hasCrystals) {
      reason = `NEED ${nextDef.killsRequired - currentKills} KILLS & ${crystalCost - playerState.crystals} 💎`;
    } else if (!hasKills) {
      reason = `NEED ${nextDef.killsRequired - currentKills} MORE KILLS!`;
    } else if (!hasCrystals) {
      reason = `NEED ${crystalCost - playerState.crystals} MORE 💎!`;
    }

    return {
      canUpgrade,
      isMaxTier: false,
      currentWeapon: currentDef,
      nextWeapon: nextDef,
      killsRequired: nextDef.killsRequired,
      currentKills,
      crystalCost,
      currentCrystals: playerState.crystals,
      reason
    };
  }

  /**
   * NOLAN'S SIGNATURE "3-COPY UPGRADE STATION" RULE:
   * Upgrades weaponTier, equips new gun, grants 3 upgraded gun copies & resets killsWithCurrentCopy = 0.
   */
  public upgradeWeapon(
    playerState: PlayerState,
    worldPos?: THREE.Vector3
  ): { ok: boolean; message: string; newWeapon?: WeaponId } {
    const status = this.getUpgradeStatus(playerState);
    if (status.isMaxTier || !status.nextWeapon) {
      this.callbacks.onNotify?.(status.reason, 'info');
      return { ok: false, message: status.reason };
    }
    if (!status.canUpgrade) {
      this.callbacks.onNotify?.(status.reason, 'warn');
      return { ok: false, message: status.reason };
    }

    playerState.crystals -= status.crystalCost;
    playerState.weaponTier = status.nextWeapon.tier;
    playerState.activeWeapon = status.nextWeapon.id;
    playerState.upgradedGunCopies = 3;
    playerState.killsWithCurrentCopy = 0;
    playerState.ammoInMag = status.nextWeapon.magSize;
    playerState.shells = Math.min(200, Math.max(0, Math.floor(playerState.shells || 0)) + 40);
    this.reloadTimer = 0;
    this.fireCooldown = 0;

    const msg = `UPGRADE x3: ${status.nextWeapon.name.toUpperCase()}!`;
    this.callbacks.onUpgrade?.(status.nextWeapon, 3);
    this.callbacks.onNotify?.(msg, 'good');

    if (worldPos) {
      this.vfx.spawnCrystalShatter(worldPos, status.nextWeapon.color);
      this.vfx.spawnComicPop(
        worldPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
        'UPGRADE x3!',
        '#00e5ff',
        1.25
      );
    }

    return { ok: true, message: msg, newWeapon: status.nextWeapon.id };
  }

  public grantGatlingBonus(playerState: PlayerState, worldPos?: THREE.Vector3): void {
    const def = WEAPON_DEFS.monk_gatling;
    playerState.weaponTier = 5;
    playerState.activeWeapon = 'monk_gatling';
    playerState.upgradedGunCopies = 3;
    playerState.killsWithCurrentCopy = 0;
    playerState.hasGatlingBonus = true;
    playerState.ammoInMag = def.magSize;
    playerState.shells += 60;

    this.callbacks.onGatlingStolen?.();
    this.callbacks.onNotify?.('STOLE THE GATLING GUN! 3 COPIES EQUIPPED!', 'good');

    if (worldPos) {
      this.vfx.spawnKOBurst(worldPos, 0xffd54f);
      this.vfx.spawnComicPop(
        worldPos.clone().add(new THREE.Vector3(0, 1.9, 0)),
        'GATLING STOLEN!',
        '#ffd54f',
        1.35
      );
    }
  }

  /**
   * Generous checkpoint/wave ammo refill so Nolan never runs dry while climbing!
   */
  public refillCheckpointAmmo(playerState: PlayerState, amount = 40): void {
    playerState.shells += amount;
    const def = WEAPON_DEFS[playerState.activeWeapon];
    playerState.ammoInMag = def.magSize;
  }

  /**
   * Ensures generous starter shells (80+) when starting a fresh session.
   */
  public ensureGenerousStarterAmmo(playerState: PlayerState): void {
    if (playerState.shells < 80) {
      playerState.shells = 80;
    }
    const def = WEAPON_DEFS[playerState.activeWeapon];
    if ((playerState.ammoInMag ?? 0) <= 0) {
      playerState.ammoInMag = def.magSize;
    }
  }

  public selectWeaponSlot(playerState: PlayerState, slot1To5: number): boolean {
    const idx = slot1To5 - 1;
    if (idx < 0 || idx >= WEAPON_ORDER.length) return false;
    if (slot1To5 > playerState.weaponTier) {
      const lockedDef = WEAPON_DEFS[WEAPON_ORDER[idx]];
      this.callbacks.onNotify?.(
        `${lockedDef.name} locked! Upgrade at Upgrade Station (Tier ${slot1To5}).`,
        'warn'
      );
      return false;
    }
    const weaponId = WEAPON_ORDER[idx];
    if (playerState.activeWeapon === weaponId) return true;
    playerState.activeWeapon = weaponId;
    playerState.ammoInMag = WEAPON_DEFS[weaponId].magSize;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    return true;
  }

  /**
   * Registers a kill: locks in 3-copy upgrade tier, refills ammo/resilience,
   * increments Combo Streak with escalating bonus crystals & comic pop-text!
   */
  public registerKill(
    playerState: PlayerState,
    worldPos?: THREE.Vector3,
    bonusCrystals = 10
  ): void {
    const def = WEAPON_DEFS[playerState.activeWeapon];
    playerState.kills += 1;
    playerState.totalKills += 1;

    // Escalating Combo Streak!
    this.comboCount = this.comboTimer > 0 ? this.comboCount + 1 : 1;
    this.comboTimer = COMBO_WINDOW;
    const streakBonus =
      this.comboCount >= 2 ? Math.min(25, (this.comboCount - 1) * 5) : 0;
    const totalCrystals = bonusCrystals + streakBonus;
    playerState.crystals += totalCrystals;

    const streakLabel = getComboLabel(this.comboCount);
    this.callbacks.onComboChange?.(this.comboCount, this.comboTimer, streakLabel);

    const wasUnproven =
      playerState.weaponTier > 1 && playerState.killsWithCurrentCopy === 0;
    playerState.killsWithCurrentCopy += 1;

    const currentAmmo = playerState.ammoInMag ?? def.magSize;
    playerState.ammoInMag = Math.min(
      def.magSize,
      currentAmmo + Math.ceil(def.magSize * 0.5)
    );
    playerState.shells += 8;
    if (playerState.weaponTier > 1 && playerState.upgradedGunCopies < 3) {
      playerState.upgradedGunCopies = Math.min(3, playerState.upgradedGunCopies + 1);
    }

    if (worldPos) {
      if (this.comboCount >= 3) {
        this.vfx.spawnComicPop(
          worldPos.clone().add(new THREE.Vector3(0, 2.2, 0)),
          streakLabel,
          this.comboCount >= 5 ? '#00e5ff' : '#ffeb3b',
          1.25
        );
      }
      const label = wasUnproven
        ? `TIER LOCKED! +${totalCrystals} CRYSTALS`
        : streakBonus > 0
        ? `x${this.comboCount} STREAK! +${totalCrystals} CRYSTALS`
        : `+${totalCrystals} CRYSTALS!`;
      this.vfx.spawnPopup(
        worldPos.clone().add(new THREE.Vector3(0, 1.45, 0)),
        label,
        wasUnproven ? '#76ff03' : '#ffeb3b',
        wasUnproven ? 1.15 : 0.98
      );
    }

    if (wasUnproven) {
      this.callbacks.onNotify?.(
        `Kill scored with ${def.name}! Upgrade tier locked in!`,
        'good'
      );
    }
  }

  public consumeUpgradedCopyIfUnproven(
    playerState: PlayerState,
    reason: 'ammo' | 'knockout',
    worldPos?: THREE.Vector3
  ): void {
    const def = WEAPON_DEFS[playerState.activeWeapon];
    const highestUnlockedId = WEAPON_ORDER[Math.max(0, playerState.weaponTier - 1)];

    if (
      playerState.weaponTier <= 1 ||
      (reason === 'ammo' && playerState.activeWeapon !== highestUnlockedId)
    ) {
      playerState.ammoInMag = def.magSize;
      return;
    }

    if (playerState.killsWithCurrentCopy === 0) {
      playerState.upgradedGunCopies = Math.max(0, playerState.upgradedGunCopies - 1);

      if (playerState.upgradedGunCopies <= 0) {
        playerState.weaponTier = Math.max(1, playerState.weaponTier - 1);
        const fallbackId = WEAPON_ORDER[playerState.weaponTier - 1];
        const fallbackDef = WEAPON_DEFS[fallbackId];
        playerState.activeWeapon = fallbackId;
        playerState.upgradedGunCopies = playerState.weaponTier > 1 ? 3 : 0;
        playerState.killsWithCurrentCopy = 0;
        playerState.ammoInMag = fallbackDef.magSize;

        this.callbacks.onDowngrade?.(fallbackDef);
        this.callbacks.onNotify?.(
          `0 kills on all 3 copies! Downgraded back to ${fallbackDef.name}!`,
          'warn'
        );
        if (worldPos) {
          this.vfx.spawnPopup(
            worldPos.clone().add(new THREE.Vector3(0, 1.6, 0)),
            `LOST UPGRADE -> ${fallbackDef.name}!`,
            '#ff5252',
            1.15
          );
        }
      } else {
        playerState.ammoInMag = def.magSize;
        this.callbacks.onCopyLost?.(playerState.upgradedGunCopies, def);
        this.callbacks.onNotify?.(
          `Copy used with 0 kills! ${playerState.upgradedGunCopies} copies left — score a kill!`,
          'warn'
        );
        if (worldPos) {
          this.vfx.spawnPopup(
            worldPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
            `${playerState.upgradedGunCopies} COPIES LEFT!`,
            '#ffab40',
            1.0
          );
        }
      }
    } else if (reason === 'ammo') {
      playerState.shells = Number.isFinite(playerState.shells)
        ? Math.max(0, Math.floor(playerState.shells))
        : 0;
      if (def.ammoCost > 0 && playerState.shells <= 0) {
        // NEVER leave Nolan stuck unable to shoot! Immediately switch to unlimited Acorn Pop Pistol!
        const pistolDef = WEAPON_DEFS.acorn_pistol;
        playerState.activeWeapon = 'acorn_pistol';
        playerState.ammoInMag = pistolDef.magSize;
        this.reloadTimer = 0;
        this.fireCooldown = 0;
        this.callbacks.onAutoFallback?.(pistolDef);
        this.callbacks.onNotify?.('OUT OF AMMO → PISTOL (∞)!', 'info');
        if (worldPos) {
          this.vfx.spawnPopup(
            worldPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
            'ACORN PISTOL (∞)!',
            '#ffeb3b',
            1.0
          );
        }
        return;
      }
      const reloadCost = Math.min(playerState.shells, Math.max(1, Math.ceil(def.magSize * 0.25)));
      playerState.shells = Math.max(0, playerState.shells - reloadCost);
      playerState.ammoInMag = def.magSize;
      this.reloadTimer = 0.35;
      this.callbacks.onReload?.(def.id);
    }
  }

  public onPlayerKnockedOut(playerState: PlayerState, worldPos?: THREE.Vector3): void {
    this.comboCount = 0;
    this.comboTimer = 0;
    this.callbacks.onComboChange?.(0, 0, '');
    this.consumeUpgradedCopyIfUnproven(playerState, 'knockout', worldPos);
  }

  /**
   * Fires the player's currently equipped weapon with spinning brass shell casings,
   * glowing tracer bolts, recoil/slide/pump animation, and red-hot Gatling barrel heat!
   */
  public firePlayerWeapon(aim: AimRay, playerState: PlayerState): boolean {
    if (!Number.isFinite(this.fireCooldown) || this.fireCooldown > 1.5) {
      this.fireCooldown = 0;
    }
    if (!Number.isFinite(this.reloadTimer) || this.reloadTimer > 0.5) {
      this.reloadTimer = 0;
    }
    if (this.fireCooldown > 0 || this.reloadTimer > 0) return false;

    // Sanitize shells & ammoInMag strictly so HUD can never show corrupted/NaN numbers
    playerState.shells = Number.isFinite(playerState.shells)
      ? Math.max(0, Math.floor(playerState.shells))
      : 0;

    const def = WEAPON_DEFS[playerState.activeWeapon] ?? WEAPON_DEFS.acorn_pistol;
    if (playerState.ammoInMag === undefined || !Number.isFinite(playerState.ammoInMag)) {
      playerState.ammoInMag = def.magSize;
    }
    playerState.ammoInMag = Math.max(0, Math.min(def.magSize, Math.floor(playerState.ammoInMag)));

    // Starter Acorn Pop Pistol ALWAYS has unlimited ammo (∞) and NEVER locks out!
    if (playerState.activeWeapon === 'acorn_pistol') {
      if (playerState.ammoInMag <= 0) {
        playerState.ammoInMag = def.magSize;
      }
    } else if (playerState.ammoInMag <= 0) {
      this.consumeUpgradedCopyIfUnproven(playerState, 'ammo', aim.origin);
      const postDef = WEAPON_DEFS[playerState.activeWeapon];
      if ((playerState.ammoInMag ?? 0) <= 0) {
        playerState.ammoInMag = postDef.magSize;
      }
      // If we just auto-switched to Acorn Pistol (∞), immediately fire on THIS frame!
      const postWeapon = playerState.activeWeapon as WeaponId;
      if (postWeapon !== 'acorn_pistol' && this.reloadTimer > 0) {
        return false;
      }
    }

    const activeDef = WEAPON_DEFS[playerState.activeWeapon];
    const effectiveFireRate =
      activeDef.id === 'acorn_pistol' ? Math.max(5.5, activeDef.fireRate) : activeDef.fireRate;
    const effectiveDamage =
      activeDef.id === 'acorn_pistol' ? Math.max(18, activeDef.damage) : activeDef.damage;

    this.fireCooldown = 1 / effectiveFireRate;
    playerState.ammoInMag = Math.max(0, (playerState.ammoInMag ?? activeDef.magSize) - 1);
    if (activeDef.ammoCost > 0 && playerState.shells > 0) {
      playerState.shells = Math.max(0, playerState.shells - 1);
    }

    // Visual recoil + Gatling barrel spin & red-hot barrel heat!
    this.recoilAmount = Math.min(
      1,
      this.recoilAmount +
        (activeDef.id === 'banana_shotgun'
          ? 0.92
          : activeDef.id === 'plasma_launcher'
          ? 0.95
          : 0.42)
    );
    if (activeDef.id === 'monk_gatling') {
      this.gatlingSpinSpeed = 30;
      this.gatlingHeat = Math.min(1, this.gatlingHeat + 0.14);
    }

    const forward = this.tmpDir.copy(aim.direction).normalize();
    this.tmpRight.crossVectors(forward, this.worldUp);
    if (this.tmpRight.lengthSq() < 1e-4) {
      this.tmpRight.set(1, 0, 0);
    } else {
      this.tmpRight.normalize();
    }
    this.tmpUp.crossVectors(this.tmpRight, forward).normalize();

    const muzzlePos = aim.origin.clone().addScaledVector(forward, 0.52);
    this.vfx.spawnMuzzleFlash(
      muzzlePos,
      forward,
      activeDef.color,
      activeDef.id === 'banana_shotgun' || activeDef.id === 'plasma_launcher' ? 1.65 : 1.1
    );

    // Eject spinning brass shell casings (or bright red shotgun hulls!)
    if (activeDef.id !== 'plasma_launcher') {
      const ejectPos = aim.origin
        .clone()
        .addScaledVector(forward, 0.12)
        .addScaledVector(this.tmpRight, 0.12)
        .addScaledVector(this.tmpUp, 0.04);
      const casingColor =
        activeDef.id === 'banana_shotgun'
          ? 0xff5252
          : activeDef.id === 'crystal_rifle'
          ? 0x00e5ff
          : 0xffd54f;
      const casingScale = activeDef.id === 'banana_shotgun' ? 1.55 : 1.15;
      this.vfx.spawnShellCasing(
        ejectPos,
        this.tmpRight,
        this.tmpUp,
        casingColor,
        casingScale
      );
    }

    const isPlasma = activeDef.id === 'plasma_launcher';

    for (let i = 0; i < activeDef.pellets; i++) {
      const spreadX = (Math.random() - 0.5) * 2 * activeDef.spread;
      const spreadY = (Math.random() - 0.5) * 2 * activeDef.spread;
      const shotDir = forward
        .clone()
        .addScaledVector(this.tmpRight, spreadX)
        .addScaledVector(this.tmpUp, spreadY)
        .normalize();

      this.spawnProjectile({
        id: `p_${Date.now()}_${i}`,
        origin: muzzlePos,
        direction: shotDir,
        speed: activeDef.projectileSpeed,
        damage: effectiveDamage,
        color: activeDef.color,
        owner: 'player',
        weaponId: activeDef.id,
        splashRadius: isPlasma ? 5.2 : 0,
        bouncy: isPlasma,
        radius: isPlasma ? 0.34 : activeDef.id === 'banana_shotgun' ? 0.13 : 0.16
      });
    }

    this.callbacks.onFire?.(activeDef.id, muzzlePos);

    // If Acorn Pistol emptied its clip, seamlessly auto-refill so player is NEVER blocked!
    if (playerState.activeWeapon === 'acorn_pistol') {
      if (playerState.ammoInMag <= 0) {
        playerState.ammoInMag = activeDef.magSize;
      }
    } else if (playerState.ammoInMag <= 0) {
      this.consumeUpgradedCopyIfUnproven(playerState, 'ammo', aim.origin);
    }

    return true;
  }

  public spawnProjectile(event: ProjectileEvent): void {
    const slot = this.projectiles[this.projCursor];
    this.projCursor = (this.projCursor + 1) % MAX_PROJECTILES;

    slot.active = true;
    slot.age = 0;
    slot.maxAge = event.bouncy ? 3.2 : 2.1;
    slot.damage = event.damage;
    slot.color = event.color;
    slot.owner = event.owner;
    slot.weaponId = event.weaponId;
    slot.radius = event.radius ?? 0.16;
    slot.splashRadius = event.splashRadius ?? 0;
    slot.bouncy = Boolean(event.bouncy);
    slot.bouncesLeft = event.bouncy ? 2 : 0;

    slot.pos.copy(event.origin);
    slot.prevPos.copy(event.origin);
    slot.vel.copy(event.direction).normalize().multiplyScalar(event.speed);

    slot.coreMat.color.setHex(0xffffff);
    slot.auraMat.color.setHex(event.color);
    slot.trailMat.color.setHex(event.color);

    const visualScale = event.bouncy ? 2.5 : event.radius ? event.radius / 0.12 : 1.05;
    slot.coreMesh.scale.setScalar(visualScale);
    slot.auraMesh.scale.setScalar(visualScale * 1.15);
    slot.trailMesh.scale.set(
      event.bouncy ? 1.85 : 1.1,
      event.bouncy ? 1.85 : 1.1,
      event.bouncy ? 0.85 : 1.4
    );

    slot.mesh.position.copy(slot.pos);
    slot.mesh.lookAt(
      slot.pos.x + slot.vel.x,
      slot.pos.y + slot.vel.y,
      slot.pos.z + slot.vel.z
    );
    slot.mesh.visible = true;
  }

  public spawnLootDrop(
    pos: THREE.Vector3,
    kind: LootKind,
    weaponId?: WeaponId,
    amount = 1
  ): string {
    const id = `loot_${this.nextLootId++}`;
    const group = new THREE.Group();
    const baseY = Math.max(pos.y, 0.25) + 0.65;
    group.position.set(pos.x, baseY, pos.z);

    let itemMesh: THREE.Object3D;
    let ringColor = 0xffeb3b;
    let label = 'Loot';

    if (kind === 'weapon') {
      const wId = weaponId ?? 'banana_shotgun';
      const def = WEAPON_DEFS[wId];
      itemMesh = buildWeaponMesh(wId, false);
      itemMesh.scale.setScalar(1.35);
      ringColor = def.color;
      label = `${def.name} (x3)`;
    } else if (kind === 'shells') {
      ringColor = 0xff9100;
      label = `+${Math.max(30, amount)} Shells`;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.3, 0.3),
        new THREE.MeshLambertMaterial({ color: 0xff6d00 })
      );
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.08, 0.32),
        new THREE.MeshBasicMaterial({ color: 0xffeb3b })
      );
      box.add(stripe);
      itemMesh = box;
    } else if (kind === 'grenade') {
      ringColor = 0x76ff03;
      label = `+${Math.max(1, amount)} Grenade`;
      const g = new THREE.Group();
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 10, 8),
        new THREE.MeshLambertMaterial({ color: 0x43a047 })
      );
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 0.14, 8),
        new THREE.MeshBasicMaterial({ color: 0xffeb3b })
      );
      pin.position.y = 0.24;
      g.add(sphere, pin);
      itemMesh = g;
    } else if (kind === 'smoke') {
      ringColor = 0x00e5ff;
      label = `+${Math.max(1, amount)} Smoke Bomb`;
      const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.44, 10),
        new THREE.MeshLambertMaterial({ color: 0xeceff1 })
      );
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.17, 0.12, 10),
        new THREE.MeshBasicMaterial({ color: 0x00e5ff })
      );
      can.add(band);
      itemMesh = can;
    } else if (kind === 'medkit') {
      ringColor = 0xff5252;
      label = `+35 HP Plush Patch`;
      const kit = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.32, 0.2),
        new THREE.MeshLambertMaterial({ color: 0xffffff })
      );
      const crossH = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.22),
        new THREE.MeshBasicMaterial({ color: 0xff1744 })
      );
      const crossV = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.24, 0.22),
        new THREE.MeshBasicMaterial({ color: 0xff1744 })
      );
      kit.add(crossH, crossV);
      itemMesh = kit;
    } else {
      ringColor = 0x00e5ff;
      const qty = Math.max(10, amount);
      label = `+${qty} Crystals`;
      itemMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshBasicMaterial({ color: 0x00e5ff })
      );
    }

    group.add(itemMesh);

    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.055, 6, 20),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: 0.88
      })
    );
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = -0.5;
    group.add(ringMesh);

    this.root.add(group);
    this.lootDrops.push({
      id,
      kind,
      weaponId,
      amount,
      label,
      position: new THREE.Vector3(pos.x, baseY, pos.z),
      baseY,
      age: 0,
      maxAge: 45,
      group,
      itemMesh,
      ringMesh
    });

    return id;
  }

  public getLootInteractables(): InteractableTarget[] {
    return this.lootDrops.map((l) => ({
      id: l.id,
      kind: 'loot',
      position: l.position,
      radius: 1.9,
      label: l.label,
      payload: { kind: l.kind, weaponId: l.weaponId, amount: l.amount }
    }));
  }

  private collectLoot(drop: LootDropEntity, playerState: PlayerState): void {
    if (drop.kind === 'weapon' && drop.weaponId) {
      const def = WEAPON_DEFS[drop.weaponId];
      if (drop.weaponId === 'monk_gatling') {
        this.grantGatlingBonus(playerState, drop.position);
      } else {
        if (def.tier > playerState.weaponTier) {
          playerState.weaponTier = def.tier;
        }
        playerState.activeWeapon = def.id;
        playerState.upgradedGunCopies = 3;
        playerState.killsWithCurrentCopy = 0;
        playerState.ammoInMag = def.magSize;
        playerState.shells += 16;
        this.callbacks.onNotify?.(`LOOTED ${def.name.toUpperCase()}! (3 COPIES)`, 'good');
      }
      this.vfx.spawnCrystalShatter(drop.position, def.color);
      this.vfx.spawnPopup(drop.position, `LOOTED ${def.name}!`, '#ffd54f', 1.15);
    } else if (drop.kind === 'shells') {
      const qty = Math.max(30, drop.amount);
      playerState.shells += qty;
      this.vfx.spawnHitSparks(drop.position, 0xff9100, 10);
      this.vfx.spawnPopup(drop.position, `+${qty} SHELLS!`, '#ffab40', 0.95);
    } else if (drop.kind === 'grenade') {
      const qty = Math.max(1, drop.amount);
      playerState.grenades += qty;
      this.vfx.spawnHitSparks(drop.position, 0x76ff03, 10);
      this.vfx.spawnPopup(drop.position, `+${qty} GRENADE!`, '#76ff03', 0.95);
    } else if (drop.kind === 'smoke') {
      const qty = Math.max(1, drop.amount);
      playerState.smokeBombs += qty;
      this.vfx.spawnHitSparks(drop.position, 0x00e5ff, 10);
      this.vfx.spawnPopup(drop.position, `+${qty} SMOKE BOMB!`, '#80deea', 0.95);
    } else if (drop.kind === 'medkit') {
      playerState.hp = Math.min(playerState.maxHp, playerState.hp + 35);
      this.vfx.spawnHitSparks(drop.position, 0xff5252, 10);
      this.vfx.spawnPopup(drop.position, '+35 HP!', '#ff8a80', 1.0);
    } else {
      const qty = Math.max(10, drop.amount);
      playerState.crystals += qty;
      this.vfx.spawnCrystalShatter(drop.position, 0x00e5ff);
      this.vfx.spawnPopup(drop.position, `+${qty} CRYSTALS!`, '#00e5ff', 1.0);
    }

    this.callbacks.onLootPickup?.(drop.kind, drop.label, drop.weaponId);
  }

  private isFriendlyTarget(owner: ProjectileOwner, target: DamageTarget): boolean {
    if (owner === 'player' && (target.kind === 'player' || target.team === 'red')) {
      return true;
    }
    if (owner === 'red' && (target.kind === 'player' || target.team === 'red')) {
      return true;
    }
    if (owner === 'blue' && target.team === 'blue') {
      return true;
    }
    if (owner === 'enemy' && (target.team === 'zombie' || target.team === 'boss')) {
      return true;
    }
    if (owner === 'boss' && (target.team === 'boss' || target.team === 'zombie')) {
      return true;
    }
    return false;
  }

  private detonateSplash(proj: PooledProjectile, targets: DamageTarget[]): void {
    this.vfx.spawnExplosion(proj.pos, proj.splashRadius, proj.color);
    this.vfx.spawnComicPop(
      proj.pos.clone().add(new THREE.Vector3(0, 1.3, 0)),
      'ZAP-BOOM!',
      '#ea80fc',
      1.1
    );
    for (const target of targets) {
      if (!target.alive) continue;
      if (this.isFriendlyTarget(proj.owner, target)) continue;
      const dist = proj.pos.distanceTo(target.position);
      if (dist <= proj.splashRadius + target.radius) {
        const falloff = Math.max(0.35, 1 - dist / (proj.splashRadius + target.radius));
        const dmg = Math.round(proj.damage * falloff);
        target.onHit(dmg, target.position.clone(), proj.owner, proj.weaponId);
        this.callbacks.onHitConfirm?.(target, dmg);

        const knock = this.tmpVec.subVectors(target.position, proj.pos);
        knock.y = 0;
        if (knock.lengthSq() > 0.001) knock.normalize();
        const impulse = knock.clone().multiplyScalar(9.5 * falloff);
        impulse.y = 5.2 * falloff;
        this.callbacks.onKnockback?.(target.id, impulse);
      }
    }
  }

  private segmentIntersectsSphere(
    a: THREE.Vector3,
    b: THREE.Vector3,
    center: THREE.Vector3,
    radius: number
  ): boolean {
    const abX = b.x - a.x;
    const abY = b.y - a.y;
    const abZ = b.z - a.z;
    const abLenSq = abX * abX + abY * abY + abZ * abZ;
    let t = 0;
    if (abLenSq > 1e-6) {
      t =
        ((center.x - a.x) * abX +
          (center.y - a.y) * abY +
          (center.z - a.z) * abZ) /
        abLenSq;
      t = Math.max(0, Math.min(1, t));
    }
    const cx = a.x + abX * t;
    const cy = a.y + abY * t;
    const cz = a.z + abZ * t;
    const dx = center.x - cx;
    const dy = center.y - cy;
    const dz = center.z - cz;
    return dx * dx + dy * dy + dz * dz <= radius * radius;
  }

  private pointHitsCollider(
    pos: THREE.Vector3,
    radius: number,
    colliders: ColliderBox[]
  ): ColliderBox | null {
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (box.tag === 'safezone' || box.tag === 'portal') continue;
      if (
        pos.x + radius >= box.min.x &&
        pos.x - radius <= box.max.x &&
        pos.y + radius >= box.min.y &&
        pos.y - radius <= box.max.y &&
        pos.z + radius >= box.min.z &&
        pos.z - radius <= box.max.z
      ) {
        return box;
      }
    }
    return null;
  }

  public update(
    dt: number,
    colliders: ColliderBox[],
    targets: DamageTarget[],
    playerPos?: THREE.Vector3,
    palmPositions?: THREE.Vector3[],
    playerState?: PlayerState
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    this.animTime += clampedDt;

    // Strict NaN & ceiling guards so shooting can NEVER get permanently stuck!
    if (!Number.isFinite(this.fireCooldown) || this.fireCooldown > 1.5) {
      this.fireCooldown = 0;
    }
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - clampedDt);
    }
    if (!Number.isFinite(this.reloadTimer) || this.reloadTimer > 0.5) {
      this.reloadTimer = 0;
    }
    if (this.reloadTimer > 0) {
      this.reloadTimer = Math.max(0, this.reloadTimer - clampedDt);
      if (this.reloadTimer === 0 && playerState) {
        const activeDef = WEAPON_DEFS[playerState.activeWeapon] ?? WEAPON_DEFS.acorn_pistol;
        if ((playerState.ammoInMag ?? 0) <= 0) {
          playerState.ammoInMag = activeDef.magSize;
        }
      }
    }

    // Decay Combo Streak timer
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - clampedDt);
      if (this.comboTimer <= 0 && this.comboCount > 0) {
        this.comboCount = 0;
        this.callbacks.onComboChange?.(0, 0, '');
      }
    }

    // Animate hand weapon recoil, slide kickback, pump cycle, spinning crystal, plasma orb & red-hot Gatling!
    this.recoilAmount = Math.max(0, this.recoilAmount - clampedDt * 6.2);
    this.gatlingSpinSpeed = Math.max(0, this.gatlingSpinSpeed - clampedDt * 18);
    this.gatlingHeat = Math.max(0, this.gatlingHeat - clampedDt * 0.42);

    if (this.handWeaponGroup) {
      this.handWeaponGroup.position.z = this.recoilAmount * 0.095;
      this.handWeaponGroup.rotation.x = this.recoilAmount * 0.15;

      if (this.handWeaponId === 'acorn_pistol') {
        const slide = this.handWeaponGroup.getObjectByName('pistol_slide');
        if (slide) slide.position.z = this.recoilAmount * 0.06;
      } else if (this.handWeaponId === 'banana_shotgun') {
        const pump = this.handWeaponGroup.getObjectByName('shotgun_pump');
        if (pump) pump.position.z = Math.sin(this.recoilAmount * Math.PI) * 0.09;
      } else if (this.handWeaponId === 'crystal_rifle') {
        const crystal = this.handWeaponGroup.getObjectByName('spinning_crystal');
        if (crystal) {
          crystal.rotation.z += clampedDt * (3.2 + this.recoilAmount * 12);
          crystal.rotation.y += clampedDt * 2.4;
        }
      } else if (this.handWeaponId === 'plasma_launcher') {
        const orb = this.handWeaponGroup.getObjectByName('plasma_core');
        if (orb) {
          orb.rotation.z += clampedDt * 4.5;
          orb.rotation.x += clampedDt * 2.8;
          const pulse = 0.92 + Math.sin(this.animTime * 8) * 0.16 + this.recoilAmount * 0.25;
          orb.scale.setScalar(pulse);
        }
      } else if (this.handWeaponId === 'monk_gatling') {
        const barrels = this.handWeaponGroup.getObjectByName('gatling_barrels');
        if (barrels) {
          barrels.rotation.z += (this.gatlingSpinSpeed + 0.8) * clampedDt;
        }
        const heatTips = this.handWeaponGroup.getObjectByName('gatling_heat_tips');
        if (heatTips) {
          heatTips.traverse((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
              child.material.emissiveIntensity = 0.08 + this.gatlingHeat * 1.45;
              child.material.color.setHex(
                this.gatlingHeat > 0.45 ? 0xff7043 : 0xffca28
              );
            }
          });
        }
      }
    }

    // Update pooled projectiles
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;

      p.age += clampedDt;
      if (p.age >= p.maxAge) {
        if (p.splashRadius > 0) {
          this.detonateSplash(p, targets);
        }
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      p.prevPos.copy(p.pos);
      if (p.bouncy) {
        p.vel.y -= PLASMA_GRAVITY * clampedDt;
      }
      p.pos.addScaledVector(p.vel, clampedDt);

      // 1. Check hits against DamageTargets (prefer weakspots if overlapping)
      let hitTarget: DamageTarget | null = null;
      for (let tIdx = 0; tIdx < targets.length; tIdx++) {
        const target = targets[tIdx];
        if (!target.alive) continue;
        if (this.isFriendlyTarget(p.owner, target)) continue;

        if (
          this.segmentIntersectsSphere(
            p.prevPos,
            p.pos,
            target.position,
            target.radius + p.radius
          )
        ) {
          if (!hitTarget || target.kind === 'boss_weakspot') {
            hitTarget = target;
            if (target.kind === 'boss_weakspot') break;
          }
        }
      }

      if (hitTarget) {
        if (p.splashRadius > 0) {
          this.detonateSplash(p, targets);
        } else {
          hitTarget.onHit(p.damage, p.pos.clone(), p.owner, p.weaponId);
          this.vfx.spawnHitSparks(p.pos, p.color, 8);
          this.callbacks.onHitConfirm?.(hitTarget, p.damage);
        }
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      // 2. Check world colliders & ground bounce
      const hitBox = this.pointHitsCollider(p.pos, p.radius, colliders);
      const hitFloor = p.pos.y <= p.radius;

      if (hitBox || hitFloor) {
        if (p.bouncy && p.bouncesLeft > 0) {
          p.bouncesLeft--;
          if (hitFloor || (hitBox && Math.abs(p.prevPos.y - hitBox.max.y) < 0.5)) {
            p.pos.y = hitFloor ? p.radius : hitBox!.max.y + p.radius;
            p.vel.y = Math.abs(p.vel.y) * 0.78 + 3.5;
          } else {
            p.vel.x = -p.vel.x * 0.8;
            p.vel.z = -p.vel.z * 0.8;
          }
          this.vfx.spawnHitSparks(p.pos, p.color, 7);
        } else {
          if (p.splashRadius > 0) {
            this.detonateSplash(p, targets);
          } else {
            this.vfx.spawnHitSparks(p.pos, p.color, 5);
          }
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
      }

      p.mesh.position.copy(p.pos);
      p.mesh.lookAt(
        p.pos.x + p.vel.x,
        p.pos.y + p.vel.y,
        p.pos.z + p.vel.z
      );
    }

    // Update floating loot pickups
    for (let i = this.lootDrops.length - 1; i >= 0; i--) {
      const drop = this.lootDrops[i];
      drop.age += clampedDt;
      if (drop.age >= drop.maxAge) {
        this.root.remove(drop.group);
        this.lootDrops.splice(i, 1);
        continue;
      }

      const bob = Math.sin(drop.age * 3.4) * 0.17;
      drop.group.position.y = drop.baseY + bob;
      drop.position.y = drop.baseY + bob;
      drop.itemMesh.rotation.y += clampedDt * 2.2;
      drop.ringMesh.position.y = -0.5 - bob;
      const pulse = 1 + Math.sin(drop.age * 5.2) * 0.12;
      drop.ringMesh.scale.setScalar(pulse);

      if (playerState && playerPos) {
        let picked = drop.position.distanceTo(playerPos) <= 2.1;
        if (!picked && palmPositions) {
          for (const palm of palmPositions) {
            if (drop.position.distanceTo(palm) <= 1.2) {
              picked = true;
              break;
            }
          }
        }
        if (picked) {
          this.collectLoot(drop, playerState);
          this.root.remove(drop.group);
          this.lootDrops.splice(i, 1);
        }
      }
    }
  }

  public clearProjectiles(): void {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
  }

  public clearLoot(): void {
    for (const drop of this.lootDrops) {
      this.root.remove(drop.group);
    }
    this.lootDrops.length = 0;
  }

  public clear(): void {
    this.clearProjectiles();
    this.clearLoot();
    this.comboCount = 0;
    this.comboTimer = 0;
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.root);
  }
}
