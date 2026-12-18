import * as THREE from 'three';
import {
  getCartoonGrassTexture,
  getCrystalVeinTexture,
  getMountainRockTexture,
  getWoodPlankTexture
} from '../assets/ProceduralAssets';
import type { ColliderBox, DamageTarget, InteractableTarget, PlayerState } from '../types';
import { createBoxFromCenterSize } from './CollisionWorld';
import {
  createCrystalClusterMesh,
  makeSignTexture,
  makeWaterfallTexture,
  type CrystalNode,
  type PhysicalArcadeButton
} from './MountainHub';

export interface ZoneLaserGate {
  zoneIndex: 1 | 2 | 3;
  z: number;
  group: THREE.Group;
  laserGroup: THREE.Group;
  signMesh: THREE.Mesh;
  pylonCaps: THREE.Mesh[];
  collider: ColliderBox;
  remaining: number;
  unlocked: boolean;
  shatterTimer: number;
}

export interface CheckpointBeacon {
  level: 33 | 50 | 90;
  position: THREE.Vector3;
  spawnPos: THREE.Vector3;
  beam: THREE.Mesh;
  ring: THREE.Mesh;
  orb: THREE.Mesh;
  activated: boolean;
}

/**
 * Generates a vibrant stylized volcanic basalt texture laced with glowing orange-cyan magma-crystal fissures!
 */
function makeVolcanoFloorTexture(repeat = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Rich volcanic slate-basalt base
  ctx.fillStyle = '#383042';
  ctx.fillRect(0, 0, 256, 256);

  // Chunky volcanic rock plates
  const plateCols = ['#463d54', '#332c3d', '#4d425c', '#3d344a'];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = plateCols[(r * 3 + c * 5) % plateCols.length];
      ctx.fillRect(c * 64 + 4, r * 64 + 4, 56, 56);
    }
  }

  // Glowing orange magma cracks!
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ff6d00';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(82, 58);
  ctx.lineTo(132, 128);
  ctx.lineTo(256, 124);
  ctx.moveTo(128, 0);
  ctx.lineTo(132, 128);
  ctx.lineTo(188, 256);
  ctx.stroke();

  // Bright yellow hot core inside cracks
  ctx.strokeStyle = '#ffea00';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Cyan crystal-vein accent cracks!
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(28, 256);
  ctx.lineTo(74, 186);
  ctx.lineTo(132, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/**
 * Builds the 3-Sector Crystal Mountain Adventure (Levels 1–100 + 3 Checkpoints + Sky Waterfalls)
 * AND the overhauled Crystal Volcano Zombie Survival Arena (magma fissures, catwalks, torches, TNT pads)!
 */
export class AdventureZones {
  public readonly adventureGroup = new THREE.Group();
  public readonly zombieArenaGroup = new THREE.Group();

  public readonly adventureColliders: ColliderBox[] = [];
  public readonly adventureInteractables: InteractableTarget[] = [];
  public readonly adventureCrystals: CrystalNode[] = [];
  public readonly adventureZombieSpawns: THREE.Vector3[] = [];
  public readonly adventureTntSpawns: THREE.Vector3[] = [];
  public readonly checkpoints: CheckpointBeacon[] = [];
  public readonly zoneGates: ZoneLaserGate[] = [];
  public readonly physicalButtons: PhysicalArcadeButton[] = [];
  private onPhysicalPadHit?: (padId: string, pos: THREE.Vector3) => void;

  public readonly zombieArenaColliders: ColliderBox[] = [];
  public readonly zombieArenaInteractables: InteractableTarget[] = [];
  public readonly zombieArenaCrystals: CrystalNode[] = [];
  public readonly zombieArenaSpawns: THREE.Vector3[] = [];
  public readonly zombieArenaTntSpawns: THREE.Vector3[] = [];

  public readonly zombieSafeBalconyBounds = {
    minX: -9,
    maxX: 9,
    minY: 3.2,
    maxY: 11,
    minZ: 17,
    maxZ: 27
  };

  private summitPortalVortex?: THREE.Group;
  private summitPortalChains?: THREE.Group;
  private summitPortalBolts: THREE.Mesh[] = [];
  private checkpointMiniAnvilRings: THREE.Mesh[] = [];
  private checkpointHubVortices: THREE.Group[] = [];
  private zombieHubVortex?: THREE.Group;
  private bounceMushrooms: { cap: THREE.Mesh; baseY: number; phase: number }[] = [];

  // V2 Animated Elements
  private skyWaterfallTex?: THREE.CanvasTexture;
  private powerBeaconRings: THREE.Object3D[] = [];
  private volcanoTorches: { flame: THREE.Mesh; phase: number }[] = [];
  private lavaGlowMats: THREE.MeshBasicMaterial[] = [];

  // Shared materials (Quest 3 friendly + rich ProceduralAssets textures!)
  private readonly grassMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getCartoonGrassTexture(6)
  });
  private readonly brightGrassMat = new THREE.MeshLambertMaterial({
    color: 0xdfffd6,
    map: getCartoonGrassTexture(5)
  });
  private readonly dirtMat = new THREE.MeshLambertMaterial({ color: 0xc99c63 });
  private readonly rockMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getMountainRockTexture(true, 3)
  });
  private readonly mesaMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getMountainRockTexture(false, 4)
  });
  private readonly mesaDarkMat = new THREE.MeshLambertMaterial({
    color: 0xc49580,
    map: getMountainRockTexture(false, 3)
  });
  private readonly ruinsMat = new THREE.MeshLambertMaterial({
    color: 0xe6effc,
    map: getCrystalVeinTexture(0x00e5ff, 3)
  });
  private readonly goldMat = new THREE.MeshLambertMaterial({
    color: 0xffd54f,
    emissive: 0x8a5a00,
    emissiveIntensity: 0.35
  });
  private readonly woodMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: getWoodPlankTexture(2)
  });
  private readonly darkWoodMat = new THREE.MeshLambertMaterial({
    color: 0xb8845a,
    map: getWoodPlankTexture(2)
  });
  private readonly amethystMat = new THREE.MeshLambertMaterial({
    color: 0xba68c8,
    emissive: 0x6a1b9a,
    emissiveIntensity: 0.45
  });
  private readonly mushroomCapMat = new THREE.MeshLambertMaterial({
    color: 0xff3d3d,
    emissive: 0x660000,
    emissiveIntensity: 0.2
  });
  private readonly mushroomStemMat = new THREE.MeshLambertMaterial({ color: 0xfff3d6 });
  private readonly spotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly holdColors = [0x00e5ff, 0xffeb3b, 0xff4081, 0x76ff03];

  constructor() {
    this.adventureGroup.name = 'AdventureZones';
    this.zombieArenaGroup.name = 'CrystalVolcanoZombieArena';

    this.skyWaterfallTex = makeWaterfallTexture();

    this.buildZone1PinepeakSlopes();
    this.buildZone2AmethystCanyon();
    this.buildZone3SkybridgeRuins();
    this.buildZoneLaserGates();
    this.buildCrystalVolcanoArena();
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

  public getAdventureDamageTargets(): DamageTarget[] {
    return this.physicalButtons.map((b) => b.damageTarget);
  }

  /**
   * Returns all Adventure colliders PLUS only the currently LOCKED Zone Laser Gate colliders.
   */
  public getActiveAdventureColliders(): ColliderBox[] {
    const result = this.adventureColliders.slice();
    for (const gate of this.zoneGates) {
      if (!gate.unlocked) {
        result.push(gate.collider);
      }
    }
    return result;
  }

  /**
   * Updates a Zone Laser Barrier Gate's remaining zombie counter and lock state.
   * Returns true if lock state changed (so WorldBuilder immediately refreshes CollisionWorld!).
   */
  public setZoneGateState(
    zoneIndex: 1 | 2 | 3,
    remainingZombies: number,
    unlocked: boolean
  ): boolean {
    const gate = this.zoneGates.find((g) => g.zoneIndex === zoneIndex);
    if (!gate) return false;

    const cleanRemaining = Math.max(0, Math.round(remainingZombies));
    const shouldUnlock = unlocked || cleanRemaining <= 0;
    const lockChanged = gate.unlocked !== shouldUnlock;
    const countChanged = gate.remaining !== cleanRemaining;

    if (!lockChanged && !countChanged) return false;

    gate.remaining = cleanRemaining;
    gate.unlocked = shouldUnlock;

    if (shouldUnlock) {
      if (lockChanged) {
        gate.shatterTimer = 0.45;
      }
      gate.laserGroup.visible = false;
      for (const cap of gate.pylonCaps) {
        (cap.material as THREE.MeshBasicMaterial).color.setHex(0x00ff88);
      }
    } else {
      gate.laserGroup.visible = true;
      for (const cap of gate.pylonCaps) {
        (cap.material as THREE.MeshBasicMaterial).color.setHex(0xff1744);
      }
    }

    // Refresh crisp ultra-short counter banner!
    const mat = gate.signMesh.material as THREE.MeshBasicMaterial;
    mat.map?.dispose();
    mat.map = makeSignTexture(
      shouldUnlock ? '✅ OPEN!' : `🔒 ${cleanRemaining} LEFT`,
      shouldUnlock ? `ZONE ${zoneIndex} CLEARED!` : 'CLEAR ZOMBIES!',
      {
        bg: shouldUnlock ? '#004d26' : '#5e0a16',
        border: shouldUnlock ? '#00ff88' : '#ffd54f',
        titleColor: shouldUnlock ? '#69ff9c' : '#ffea00',
        subtitleColor: '#ffffff',
        width: 1024,
        height: 360
      }
    );
    mat.needsUpdate = true;

    return lockChanged;
  }

  private buildZoneLaserGates(): void {
    const gateSpecs: {
      zoneIndex: 1 | 2 | 3;
      z: number;
      yBase: number;
      width: number;
      height: number;
      initialCount: number;
    }[] = [
      { zoneIndex: 1, z: -76.5, yBase: 4.2, width: 32, height: 15, initialCount: 5 },
      { zoneIndex: 2, z: -134.5, yBase: 11.5, width: 32, height: 17, initialCount: 6 },
      { zoneIndex: 3, z: -213.5, yBase: 29.0, width: 34, height: 18, initialCount: 7 }
    ];

    const obsidianMat = new THREE.MeshLambertMaterial({ color: 0x201533 });

    for (const spec of gateSpecs) {
      const g = new THREE.Group();
      g.position.set(0, spec.yBase, spec.z);
      this.adventureGroup.add(g);

      const halfW = spec.width * 0.42;
      const pylonCaps: THREE.Mesh[] = [];

      for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.75, 1.0, spec.height * 0.65, 8),
          obsidianMat
        );
        pylon.position.set(side * halfW, spec.height * 0.32, 0);
        g.add(pylon);

        const cap = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.1, 0),
          new THREE.MeshBasicMaterial({ color: 0xff1744 })
        );
        cap.position.set(side * halfW, spec.height * 0.68, 0);
        g.add(cap);
        pylonCaps.push(cap);
      }

      // Glowing red/gold horizontal laser barrier bars + translucent forcefield curtain!
      const laserGroup = new THREE.Group();
      const beamMat = new THREE.MeshBasicMaterial({ color: 0xff1744 });
      const goldBeamMat = new THREE.MeshBasicMaterial({ color: 0xffd54f });
      for (let i = 0; i < 6; i++) {
        const by = 1.2 + i * 1.55;
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.14, halfW * 2, 8),
          i % 2 === 0 ? beamMat : goldBeamMat
        );
        beam.rotation.z = Math.PI / 2;
        beam.position.set(0, by, 0);
        laserGroup.add(beam);
      }

      const curtain = new THREE.Mesh(
        new THREE.PlaneGeometry(halfW * 2, 10.5),
        new THREE.MeshBasicMaterial({
          color: 0xff1744,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      curtain.position.set(0, 5.2, 0);
      laserGroup.add(curtain);
      g.add(laserGroup);

      // HUGE ultra-short counter banner right at center of Gate!
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(8.6, 2.8, 0.3),
        new THREE.MeshBasicMaterial({
          map: makeSignTexture(`🔒 ${spec.initialCount} LEFT`, 'CLEAR ZOMBIES!', {
            bg: '#5e0a16',
            border: '#ffd54f',
            titleColor: '#ffea00',
            subtitleColor: '#ffffff',
            width: 1024,
            height: 360
          })
        })
      );
      signMesh.position.set(0, 6.2, 0.35);
      g.add(signMesh);

      const collider = createBoxFromCenterSize(
        0,
        spec.yBase + spec.height * 0.5,
        spec.z,
        spec.width,
        spec.height,
        1.6,
        'wall',
        undefined,
        `zone_gate_${spec.zoneIndex}`
      );

      this.zoneGates.push({
        zoneIndex: spec.zoneIndex,
        z: spec.z,
        group: g,
        laserGroup,
        signMesh,
        pylonCaps,
        collider,
        remaining: spec.initialCount,
        unlocked: false,
        shatterTimer: 0
      });
    }
  }

  private addPlatform(
    parent: THREE.Group,
    colliders: ColliderBox[],
    cx: number,
    topY: number,
    cz: number,
    sx: number,
    thickness: number,
    sz: number,
    mat: THREE.Material,
    tag: ColliderBox['tag'] = 'ground',
    id?: string
  ): THREE.Mesh {
    const cy = topY - thickness * 0.5;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, thickness, sz), mat);
    mesh.position.set(cx, cy, cz);
    mesh.receiveShadow = true;
    parent.add(mesh);
    colliders.push(
      createBoxFromCenterSize(cx, cy, cz, sx, thickness, sz, tag, undefined, id)
    );
    return mesh;
  }

  private addBouncyMushroom(
    parent: THREE.Group,
    colliders: ColliderBox[],
    x: number,
    y: number,
    z: number,
    radius = 1.65,
    bouncePower = 18.5,
    id?: string
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.36, radius * 0.48, 1.15, 8),
      this.mushroomStemMat
    );
    stem.position.y = 0.58;
    g.add(stem);

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      this.mushroomCapMat
    );
    cap.scale.set(1, 0.55, 1);
    cap.position.y = 1.02;
    g.add(cap);

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spot = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 0.16, 6, 6),
        this.spotMat
      );
      spot.position.set(
        Math.cos(a) * radius * 0.58,
        0.55 * radius * 0.72,
        Math.sin(a) * radius * 0.58
      );
      cap.add(spot);
    }

    parent.add(g);
    this.bounceMushrooms.push({ cap, baseY: 1.02, phase: x * 0.3 + z * 0.2 });

    colliders.push(
      createBoxFromCenterSize(
        x,
        y + 1.05,
        z,
        radius * 1.9,
        1.1,
        radius * 1.9,
        'bounce',
        bouncePower,
        id ?? `bounce_${x}_${z}`
      )
    );
  }

  private addTntSpawnPad(
    parent: THREE.Group,
    spawnList: THREE.Vector3[],
    x: number,
    y: number,
    z: number
  ): void {
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 1.08, 14),
      new THREE.MeshBasicMaterial({
        color: 0xff1744,
        side: THREE.DoubleSide
      })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, y + 0.06, z);
    parent.add(pad);

    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(0.65, 14),
      new THREE.MeshBasicMaterial({
        color: 0xffea00,
        transparent: true,
        opacity: 0.55
      })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(x, y + 0.05, z);
    parent.add(inner);

    spawnList.push(new THREE.Vector3(x, y + 0.75, z));
  }

  private addCrystalTorch(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    colorHex = 0xff9100
  ): void {
    const tg = new THREE.Group();
    tg.position.set(x, y, z);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 2.2, 6),
      this.darkWoodMat
    );
    pole.position.y = 1.1;
    tg.add(pole);

    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.2, 0.38, 6),
      this.goldMat
    );
    cup.position.y = 2.25;
    tg.add(cup);

    const flame = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    flame.scale.set(0.75, 1.45, 0.75);
    flame.position.y = 2.75;
    tg.add(flame);

    parent.add(tg);
    this.volcanoTorches.push({ flame, phase: x * 0.5 + z * 0.3 });
  }

  private addCrystalNode(
    parent: THREE.Group,
    crystals: CrystalNode[],
    interactables: InteractableTarget[],
    id: string,
    x: number,
    y: number,
    z: number,
    tier: 'cyan' | 'purple' | 'gold'
  ): void {
    const value = tier === 'cyan' ? 5 : tier === 'purple' ? 15 : 30;
    const mesh = createCrystalClusterMesh(tier);
    mesh.position.set(x, y, z);
    parent.add(mesh);

    const pos = new THREE.Vector3(x, y + 0.65, z);
    crystals.push({
      id,
      mesh,
      position: pos,
      value,
      tier,
      collected: false,
      respawnTimer: 0,
      popAnim: 0,
      baseY: y,
      phase: (x + z) * 0.25
    });

    const labelTier = tier === 'cyan' ? 'Cyan' : tier === 'purple' ? 'Purple' : 'Gold';
    interactables.push({
      id,
      kind: 'crystal',
      position: pos,
      radius: 2.0,
      label: `Collect ${labelTier} Crystal (+${value})`,
      payload: { value, tier, nodeId: id }
    });
  }

  private addPineTree(
    parent: THREE.Group,
    colliders: ColliderBox[],
    x: number,
    y: number,
    z: number,
    scale = 1
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.45, 2.4, 7),
      this.darkWoodMat
    );
    trunk.position.y = 1.2;
    g.add(trunk);

    const foliage1 = new THREE.Mesh(
      new THREE.ConeGeometry(2.1, 2.5, 8),
      new THREE.MeshLambertMaterial({ color: 0x249c52 })
    );
    foliage1.position.y = 2.9;
    g.add(foliage1);

    const foliage2 = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 2.2, 8),
      new THREE.MeshLambertMaterial({ color: 0x42bf6c })
    );
    foliage2.position.y = 4.5;
    g.add(foliage2);

    g.scale.setScalar(scale);
    parent.add(g);
    colliders.push(
      createBoxFromCenterSize(
        x,
        y + 1.8 * scale,
        z,
        1.2 * scale,
        3.6 * scale,
        1.2 * scale,
        'climb'
      )
    );
  }

  /**
   * Builds a compact glowing Mini Upgrade Station Pedestal + Free Ammo & Health Supply Pad
   * beside checkpoints and the Summit Altar so Nolan can upgrade guns & refill shells along the climb!
   */
  private addMiniUpgradeAndSupplyStation(
    idSuffix: string,
    centerX: number,
    y: number,
    z: number
  ): void {
    // 1. LEFT: Mini Upgrade Station Pedestal
    const ux = centerX - 5.4;
    const uz = z + 1.2;
    const upgGroup = new THREE.Group();
    upgGroup.position.set(ux, y, uz);
    this.adventureGroup.add(upgGroup);

    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.4, 0.7, 8),
      this.rockMat
    );
    ped.position.y = 0.35;
    upgGroup.add(ped);

    const anvil = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.45, 0.75),
      new THREE.MeshLambertMaterial({
        color: 0xe040fb,
        emissive: 0x7b1fa2,
        emissiveIntensity: 0.6
      })
    );
    anvil.position.y = 0.95;
    upgGroup.add(anvil);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.1, 0.08, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xffd54f })
    );
    ring.position.y = 1.45;
    ring.rotation.x = Math.PI * 0.4;
    upgGroup.add(ring);
    this.checkpointMiniAnvilRings.push(ring);

    // GIANT GLOWING GREEN 3D "⚡ UPGRADE" ARCADE BUTTON right on top of the mini forge!
    const upgBtnCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.38, 14),
      new THREE.MeshLambertMaterial({
        color: 0x00e676,
        emissive: 0x00c853,
        emissiveIntensity: 0.65
      })
    );
    upgBtnCap.position.y = 1.38;
    upgGroup.add(upgBtnCap);

    const upgSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.95, 0.14),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('⚡ UPGRADE', 'SLAP OR SHOOT!', {
          bg: '#1b5e20',
          border: '#00ff88',
          titleColor: '#ffea00',
          subtitleColor: '#ffffff'
        })
      })
    );
    upgSign.position.set(0, 2.65, -0.35);
    upgGroup.add(upgSign);

    const upgId = `cp_upgrade_${idSuffix}`;
    const upgWorldPos = new THREE.Vector3(ux, y + 1.38, uz);
    this.physicalButtons.push({
      id: upgId,
      capMesh: upgBtnCap,
      baseY: 1.38,
      pressAnim: 0,
      worldPos: upgWorldPos,
      damageTarget: {
        id: upgId,
        kind: 'target_dummy',
        team: 'neutral',
        position: upgWorldPos,
        radius: 1.1,
        hp: 9999,
        maxHp: 9999,
        alive: true,
        onHit: (_dmg, hitPos) => {
          this.pressButton(upgId);
          this.onPhysicalPadHit?.(upgId, hitPos);
        }
      }
    });

    this.adventureInteractables.push({
      id: upgId,
      kind: 'upgrade',
      position: new THREE.Vector3(ux, y + 1.1, uz),
      radius: 3.6,
      label: '⚡ UPGRADE GUN!',
      payload: { instantUpgrade: true }
    });

    // 2. RIGHT: Free Ammo & Health Supply Pad
    const sx = centerX + 5.4;
    const sz = z + 1.2;
    const supGroup = new THREE.Group();
    supGroup.position.set(sx, y, sz);
    this.adventureGroup.add(supGroup);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.45, 0.32, 10),
      new THREE.MeshLambertMaterial({
        color: 0x00e676,
        emissive: 0x00695c,
        emissiveIntensity: 0.45
      })
    );
    pad.position.y = 0.16;
    supGroup.add(pad);

    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.78, 0.9),
      this.goldMat
    );
    crate.position.y = 0.72;
    supGroup.add(crate);

    // Bright green med-cross hologram floating above crate
    const crossH = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.2, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x00ff88 })
    );
    const crossV = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.68, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x00ff88 })
    );
    const crossGroup = new THREE.Group();
    crossGroup.position.y = 1.6;
    crossGroup.add(crossH, crossV);
    supGroup.add(crossGroup);
    this.checkpointMiniAnvilRings.push(crossH);

    const supSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.95, 0.14),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('AMMO & HEAL', 'WALK OVER!', {
          bg: '#004d40',
          border: '#00ff88',
          titleColor: '#b9f6ca',
          subtitleColor: '#ffd54f'
        })
      })
    );
    supSign.position.set(0, 2.55, -0.35);
    supGroup.add(supSign);

    this.adventureInteractables.push({
      id: `cp_supply_${idSuffix}`,
      kind: 'loot',
      position: new THREE.Vector3(sx, y + 1.0, sz),
      radius: 3.6,
      label: 'Refill Ammo (+40 Shells) & Full HP!',
      payload: { refillAmmo: 40, healHp: 100, isSupplyPad: true, autoEnter: true }
    });
  }

  private addCheckpointBeacon(
    level: 33 | 50 | 90,
    x: number,
    y: number,
    z: number,
    title: string,
    subtitle: string
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    this.adventureGroup.add(g);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.0, 3.4, 0.42, 12),
      this.goldMat
    );
    pad.position.y = 0.21;
    g.add(pad);

    // Flush ground ring on pad top (never eye-level!)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.45, 0.12, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.45;
    g.add(ring);

    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.68, 0),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    orb.position.y = 3.2;
    g.add(orb);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.52, 26, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    beam.position.y = 13.5;
    g.add(beam);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.45, 0.22),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(title, subtitle, {
          bg: level === 50 ? '#4a148c' : '#004d40',
          border: '#ffd54f',
          titleColor: '#ffd54f',
          subtitleColor: '#ffffff'
        })
      })
    );
    sign.position.set(0, 4.9, -2.1);
    g.add(sign);

    this.checkpoints.push({
      level,
      position: new THREE.Vector3(x, y + 1.0, z),
      spawnPos: new THREE.Vector3(x, y + 1.6, z + 2.0),
      beam,
      ring,
      orb,
      activated: false
    });

    // Place a Mini Upgrade Station + Free Ammo/Heal Supply Pad right beside every Checkpoint!
    this.addMiniUpgradeAndSupplyStation(`lv${level}`, x, y, z);

    // V6: Place a glowing cyan "🏠 MAIN HUB" walk-in return portal neatly off to the right-back side
    // so Nolan can choose at ANY checkpoint: pop back to the Hub OR keep climbing!
    const cpIndex = level === 33 ? 1 : level === 50 ? 2 : 3;
    const hx = x + 8.6;
    const hz = z - 2.6;
    const hubGate = new THREE.Group();
    hubGate.position.set(hx, y, hz);
    hubGate.rotation.y = -0.35;
    this.adventureGroup.add(hubGate);

    const hArch = new THREE.Mesh(
      new THREE.TorusGeometry(2.05, 0.28, 8, 18, Math.PI),
      this.goldMat
    );
    hArch.position.y = 2.05;
    hubGate.add(hArch);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.3, 2.2, 6),
        this.goldMat
      );
      post.position.set(side * 2.05, 1.1, 0);
      hubGate.add(post);
    }

    const hVortex = new THREE.Group();
    hVortex.position.set(0, 2.05, 0);
    const hDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 18),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide
      })
    );
    const hSwirl = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.14, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xffd54f })
    );
    hVortex.add(hDisc, hSwirl);
    hubGate.add(hVortex);
    this.checkpointHubVortices.push(hVortex);

    const hSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 1.05, 0.16),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('🏠 MAIN HUB', 'WALK IN!', {
          bg: '#004d66',
          border: '#00e5ff',
          titleColor: '#ffffff',
          subtitleColor: '#ffd54f'
        })
      })
    );
    hSign.position.set(0, 4.7, 0.2);
    hubGate.add(hSign);

    this.adventureInteractables.push({
      id: `cp_return_hub_${cpIndex}`,
      kind: 'portal',
      position: new THREE.Vector3(hx, y + 1.4, hz),
      radius: 3.0,
      label: '🏠 MAIN HUB (Walk In!)',
      payload: { targetMode: 'hub', autoEnter: true }
    });
  }

  private buildZone1PinepeakSlopes(): void {
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      0,
      -34,
      20,
      3.5,
      20,
      this.grassMat,
      'ground',
      'z1_meadow_start'
    );
    const trail1 = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.12, 20), this.dirtMat);
    trail1.position.set(0, 0.05, -34);
    this.adventureGroup.add(trail1);

    // Dramatic mossy stone trail arch welcoming Nolan onto Pinepeak Slopes!
    const trailArch = new THREE.Mesh(
      new THREE.TorusGeometry(6.8, 1.15, 7, 16, Math.PI),
      this.rockMat
    );
    trailArch.position.set(0, 0, -40);
    this.adventureGroup.add(trailArch);

    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      1.5,
      -50,
      26,
      4.5,
      16,
      this.brightGrassMat,
      'ground',
      'z1_terrace_1'
    );
    // Smooth wide low-rise Gorilla-Tag stairs linking y=0 -> y=1.5 (each step <= 0.55m for effortless auto step-up!)
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      0.55,
      -42.0,
      10.0,
      1.1,
      2.6,
      this.dirtMat,
      'climb',
      'z1_step_1a'
    );
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      1.05,
      -43.4,
      10.0,
      1.5,
      2.6,
      this.dirtMat,
      'climb',
      'z1_step_1b'
    );

    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      2,
      3.2,
      -66,
      28,
      5.5,
      18,
      this.grassMat,
      'ground',
      'z1_terrace_2'
    );
    // Smooth wide low-rise steps linking y=1.5 -> y=3.2
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      2.1,
      -57.0,
      10.0,
      1.6,
      2.6,
      this.dirtMat,
      'climb',
      'z1_step_2a'
    );
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      2.68,
      -58.5,
      10.0,
      1.8,
      2.6,
      this.dirtMat,
      'climb',
      'z1_step_2b'
    );

    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      6.0,
      -86,
      26,
      7.5,
      20,
      this.brightGrassMat,
      'ground',
      'z1_cp1_plateau'
    );
    // Smooth 4-step wide staircase up to Checkpoint 1 plateau (y=3.2 -> 6.0, <=0.6m per step!)
    const cp1Steps = [
      { y: 3.8, z: -74.0 },
      { y: 4.4, z: -75.4 },
      { y: 5.0, z: -76.8 },
      { y: 5.55, z: -78.2 }
    ];
    cp1Steps.forEach((st, idx) => {
      this.addPlatform(
        this.adventureGroup,
        this.adventureColliders,
        0,
        st.y,
        st.z,
        10.5,
        2.0,
        2.4,
        this.dirtMat,
        'climb',
        `z1_step_3_${idx}`
      );
    });

    const z1Sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 1.5, 0.22),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'PINEPEAK SLOPES',
          'ZONE 1',
          { bg: '#1b5e20', border: '#76ff03', titleColor: '#ffffff', subtitleColor: '#ffd54f' }
        )
      })
    );
    z1Sign.position.set(7.5, 2.8, -30);
    z1Sign.rotation.y = -0.35;
    this.adventureGroup.add(z1Sign);

    // Climbable WOODEN WATCHTOWER
    const towerX = -10.5;
    const towerY = 3.2;
    const towerZ = -64;
    for (const dx of [-2.0, 2.0]) {
      for (const dz of [-2.0, 2.0]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.34, 6.2, 6),
          this.darkWoodMat
        );
        leg.position.set(towerX + dx, towerY + 3.1, towerZ + dz);
        this.adventureGroup.add(leg);
      }
    }
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      towerX,
      towerY + 6.0,
      towerZ,
      5.4,
      0.55,
      5.4,
      this.woodMat,
      'ground',
      'z1_watchtower_deck'
    );
    for (let i = 0; i < 6; i++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, 0.35), this.goldMat);
      rung.position.set(towerX, towerY + 0.9 + i * 0.92, towerZ + 2.2);
      this.adventureGroup.add(rung);
    }
    this.adventureColliders.push(
      createBoxFromCenterSize(
        towerX,
        towerY + 3.0,
        towerZ + 2.15,
        2.2,
        6.0,
        0.7,
        'climb',
        undefined,
        'z1_watchtower_ladder'
      )
    );

    // Bouncy red-capped mushrooms
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, -6.5, 3.2, -59, 1.65, 18.5, 'z1_mush_tower');
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, 7.5, 3.2, -72, 1.75, 17.5, 'z1_mush_cp1');
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, -7.5, 1.5, -49, 1.55, 15.5, 'z1_mush_early');

    // Pine trees + vibrant flower bushes
    const pineSpots: [number, number, number, number][] = [
      [-9, 0, -32, 1.0],
      [9, 0, -36, 1.15],
      [-11, 1.5, -48, 1.2],
      [11, 1.5, -52, 1.0],
      [13, 3.2, -65, 1.25],
      [-10, 6.0, -83, 1.1],
      [11, 6.0, -85, 1.15]
    ];
    for (const [px, py, pz, s] of pineSpots) {
      this.addPineTree(this.adventureGroup, this.adventureColliders, px, py, pz, s);
    }

    // Explosive Red TNT Barrel Spawn Pads along Zone 1!
    this.addTntSpawnPad(this.adventureGroup, this.adventureTntSpawns, -2.5, 0, -35);
    this.addTntSpawnPad(this.adventureGroup, this.adventureTntSpawns, 3.5, 1.5, -51);
    this.addTntSpawnPad(this.adventureGroup, this.adventureTntSpawns, 0, 3.2, -66);

    const boulders: [number, number, number][] = [
      [-4, 1.5, -52],
      [5, 3.2, -63],
      [-5, 6.0, -80]
    ];
    for (const [bx, by, bz] of boulders) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), this.rockMat);
      rock.position.set(bx, by + 0.9, bz);
      this.adventureGroup.add(rock);
      this.adventureColliders.push(
        createBoxFromCenterSize(bx, by + 0.9, bz, 2.2, 1.8, 2.2, 'wall')
      );
    }

    const z1Cyan: [number, number, number][] = [
      [-3.5, 0.05, -33],
      [4.2, 0.05, -38],
      [-5.5, 1.55, -50],
      [6.0, 1.55, -54],
      [1.5, 3.25, -67],
      [8.5, 3.25, -68],
      [-4.5, 6.05, -86]
    ];
    z1Cyan.forEach(([x, y, z], i) =>
      this.addCrystalNode(
        this.adventureGroup,
        this.adventureCrystals,
        this.adventureInteractables,
        `crystal_z1_${i}`,
        x,
        y,
        z,
        'cyan'
      )
    );
    this.addCrystalNode(
      this.adventureGroup,
      this.adventureCrystals,
      this.adventureInteractables,
      'crystal_z1_watchtower_bonus',
      towerX,
      towerY + 6.05,
      towerZ,
      'purple'
    );

    // All Zone 1 zombie spawns placed strictly IN FRONT of Gate 1 (z > -76.5)
    this.adventureZombieSpawns.push(
      new THREE.Vector3(-4, 0.5, -34),
      new THREE.Vector3(4, 0.5, -38),
      new THREE.Vector3(-5, 2.0, -49),
      new THREE.Vector3(5, 2.0, -52),
      new THREE.Vector3(-3, 3.7, -64),
      new THREE.Vector3(6, 3.7, -68),
      new THREE.Vector3(-4, 3.7, -72),
      new THREE.Vector3(4, 3.7, -73)
    );

    this.addCheckpointBeacon(
      33,
      0,
      6.0,
      -90,
      'CHECKPOINT 1',
      'LV 33'
    );
  }

  private buildZone2AmethystCanyon(): void {
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      6.5,
      -110,
      24,
      6.0,
      28,
      this.mesaMat,
      'ground',
      'z2_gorge_floor'
    );

    for (const side of [-1, 1]) {
      const wallX = side * 13.5;
      this.addPlatform(
        this.adventureGroup,
        this.adventureColliders,
        wallX,
        20,
        -118,
        5.5,
        17,
        42,
        this.mesaDarkMat,
        'climb',
        `z2_canyon_wall_${side}`
      );

      // Glowing crystal Gorilla-Tag climbing handholds!
      for (let i = 0; i < 8; i++) {
        const holdColor = this.holdColors[i % this.holdColors.length];
        const hy = 8.0 + (i % 4) * 1.9;
        const hz = -102 - i * 4.2;
        const hold = new THREE.Mesh(
          new THREE.BoxGeometry(1.0, 0.52, 1.45),
          new THREE.MeshLambertMaterial({
            color: holdColor,
            emissive: holdColor,
            emissiveIntensity: 0.45
          })
        );
        hold.position.set(wallX - side * 2.9, hy, hz);
        this.adventureGroup.add(hold);
        this.adventureColliders.push(
          createBoxFromCenterSize(wallX - side * 2.9, hy, hz, 1.1, 0.55, 1.5, 'climb')
        );
      }
    }

    // Glowing Amethyst Cavern Arch
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 6.5, -124);
    this.adventureGroup.add(archGroup);

    const cavernArch = new THREE.Mesh(
      new THREE.TorusGeometry(11.5, 2.2, 8, 18, Math.PI),
      this.mesaDarkMat
    );
    archGroup.add(cavernArch);

    for (let i = 0; i < 7; i++) {
      const a = 0.25 + (i / 6) * (Math.PI - 0.5);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.2, 6), this.amethystMat);
      spike.position.set(Math.cos(a) * 9.5, Math.sin(a) * 9.5, 0);
      spike.rotation.z = a + Math.PI * 0.5;
      archGroup.add(spike);
    }

    const z2Sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 1.5, 0.22),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'AMETHYST CLIFFS',
          'ZONE 2',
          { bg: '#4a148c', border: '#e040fb', titleColor: '#ffffff', subtitleColor: '#ffd54f' }
        )
      })
    );
    z2Sign.position.set(-7.2, 9.6, -100);
    z2Sign.rotation.y = 0.32;
    this.adventureGroup.add(z2Sign);

    this.addTntSpawnPad(this.adventureGroup, this.adventureTntSpawns, 0, 6.5, -112);

    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      -5.5,
      10.2,
      -126,
      10,
      4.2,
      10,
      this.mesaMat,
      'climb',
      'z2_ledge_mid_left'
    );
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      5.5,
      12.6,
      -131,
      10,
      4.8,
      10,
      this.mesaMat,
      'climb',
      'z2_ledge_mid_right'
    );
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, 0, 6.5, -120, 1.8, 20, 'z2_mush_arch');
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, -6.5, 10.2, -128, 1.6, 18.5, 'z2_mush_mid');

    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      15.0,
      -142,
      24,
      6.5,
      16,
      this.mesaMat,
      'ground',
      'z2_halfway_plateau'
    );

    this.addCheckpointBeacon(
      50,
      0,
      15.0,
      -140,
      'CHECKPOINT 2',
      'LV 50 HALFWAY!'
    );

    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      24.0,
      -162,
      20,
      10.0,
      14,
      this.mesaDarkMat,
      'climb',
      'z2_upper_cliff'
    );
    for (let row = 0; row < 4; row++) {
      for (let col = -2; col <= 2; col++) {
        const hx = col * 3.4 + (row % 2) * 1.1;
        const hy = 16.4 + row * 1.9;
        const holdCol = this.holdColors[(row + Math.abs(col)) % this.holdColors.length];
        const grip = new THREE.Mesh(
          new THREE.BoxGeometry(1.8, 0.55, 1.2),
          new THREE.MeshLambertMaterial({
            color: holdCol,
            emissive: holdCol,
            emissiveIntensity: 0.42
          })
        );
        grip.position.set(hx, hy, -154.6);
        this.adventureGroup.add(grip);
        this.adventureColliders.push(
          createBoxFromCenterSize(hx, hy, -154.6, 1.9, 0.65, 1.3, 'climb')
        );
      }
    }
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, 7.5, 15.0, -148, 1.85, 22.5, 'z2_mush_cliff');
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      -8.5,
      18.2,
      -152,
      5.5,
      2.0,
      5.5,
      this.mesaMat,
      'climb',
      'z2_cliff_step_1'
    );
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      -8.5,
      21.4,
      -156,
      5.5,
      2.0,
      5.5,
      this.mesaMat,
      'climb',
      'z2_cliff_step_2'
    );

    const z2Purple: [number, number, number][] = [
      [-6.5, 6.55, -106],
      [6.8, 6.55, -114],
      [-5.5, 10.25, -126],
      [5.5, 12.65, -131],
      [-6.5, 15.05, -143],
      [6.5, 15.05, -143],
      [0, 24.05, -162]
    ];
    z2Purple.forEach(([x, y, z], i) =>
      this.addCrystalNode(
        this.adventureGroup,
        this.adventureCrystals,
        this.adventureInteractables,
        `crystal_z2_${i}`,
        x,
        y,
        z,
        'purple'
      )
    );

    // All Zone 2 zombie spawns placed strictly IN FRONT of Gate 2 (z > -134.5)
    this.adventureZombieSpawns.push(
      new THREE.Vector3(-5, 7.0, -102),
      new THREE.Vector3(5, 7.0, -106),
      new THREE.Vector3(-4, 7.0, -112),
      new THREE.Vector3(4, 7.0, -117),
      new THREE.Vector3(0, 7.0, -122),
      new THREE.Vector3(-5, 10.7, -126),
      new THREE.Vector3(5, 13.1, -130),
      new THREE.Vector3(2, 13.1, -132)
    );
  }

  private buildZone3SkybridgeRuins(): void {
    const wfMat = new THREE.MeshBasicMaterial({
      map: this.skyWaterfallTex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide
    });

    const addFloatingIsland = (
      x: number,
      topY: number,
      z: number,
      sx: number,
      sz: number,
      id: string,
      withSkyWaterfall = false
    ) => {
      this.addPlatform(
        this.adventureGroup,
        this.adventureColliders,
        x,
        topY,
        z,
        sx,
        2.6,
        sz,
        this.ruinsMat,
        'ground',
        id
      );

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(sx + 0.35, 0.38, sz + 0.35),
        this.goldMat
      );
      trim.position.set(x, topY - 0.25, z);
      this.adventureGroup.add(trim);

      const under = new THREE.Mesh(
        new THREE.ConeGeometry(Math.min(sx, sz) * 0.56, 6.5, 6),
        this.rockMat
      );
      under.rotation.x = Math.PI;
      under.position.set(x, topY - 5.6, z);
      this.adventureGroup.add(under);

      // Cascading Sky-Island Waterfall pouring straight into the clouds!
      if (withSkyWaterfall) {
        const side = x < 0 ? -1 : 1;
        const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 24), wfMat);
        fall.position.set(x + side * (sx * 0.5 + 0.25), topY - 12, z);
        fall.rotation.y = Math.PI * 0.5;
        this.adventureGroup.add(fall);

        const pool = new THREE.Mesh(
          new THREE.CircleGeometry(2.1, 14),
          new THREE.MeshBasicMaterial({ color: 0x38e8ff })
        );
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(x + side * (sx * 0.35), topY + 0.05, z);
        this.adventureGroup.add(pool);
      }
    };

    const z3Sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 1.5, 0.22),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'SKYBRIDGE RUINS',
          'ZONE 3',
          { bg: '#01579b', border: '#ffd54f', titleColor: '#ffd54f', subtitleColor: '#80f0ff' }
        )
      })
    );
    z3Sign.position.set(7.0, 27.2, -167);
    z3Sign.rotation.y = -0.35;
    this.adventureGroup.add(z3Sign);

    // Wide smooth skybridge & anti-stuck stepping stones across Zone 3!
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      24.4,
      -173,
      6.8,
      0.85,
      12,
      this.woodMat,
      'ground',
      'z3_bridge_1'
    );
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      24.98,
      -178.6,
      7.2,
      0.9,
      3.0,
      this.woodMat,
      'climb',
      'z3_bridge_1_lip'
    );

    addFloatingIsland(0, 25.5, -186, 16, 14, 'z3_island_1', true);
    this.addTntSpawnPad(this.adventureGroup, this.adventureTntSpawns, 0, 25.5, -186);
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, -4.5, 25.5, -189, 1.75, 20.5, 'z3_mush_1');
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, 4.5, 25.5, -189, 1.75, 20.5, 'z3_mush_2');

    addFloatingIsland(-10.5, 30.0, -204, 11, 11, 'z3_island_2L', true);
    addFloatingIsland(10.5, 30.0, -204, 11, 11, 'z3_island_2R', true);
    // Smooth wide ascending bridge steps from Island 1 (25.5) -> Cross Bridge (30.0)
    const z3Bridge2Steps = [
      { y: 26.1, z: -193.2 },
      { y: 26.7, z: -194.8 },
      { y: 27.3, z: -196.4 },
      { y: 27.95, z: -198.0 },
      { y: 28.6, z: -199.6 },
      { y: 29.3, z: -201.2 }
    ];
    z3Bridge2Steps.forEach((st, i) => {
      this.addPlatform(
        this.adventureGroup,
        this.adventureColliders,
        0,
        st.y,
        st.z,
        6.2,
        0.9,
        2.6,
        this.woodMat,
        'climb',
        `z3_bridge_2_${i}`
      );
    });
    this.addPlatform(
      this.adventureGroup,
      this.adventureColliders,
      0,
      30.0,
      -204,
      12,
      0.85,
      6.0,
      this.woodMat,
      'ground',
      'z3_cross_bridge'
    );
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, 0, 30.0, -205, 1.85, 20.5, 'z3_mush_3');

    addFloatingIsland(0, 34.0, -222, 22, 18, 'z3_island_cp3', true);
    // Smooth wide ascending steps from Cross Bridge (30.0) -> CP3 Island (34.0)
    const z3Bridge3Steps = [
      { y: 30.6, z: -207.8 },
      { y: 31.2, z: -209.2 },
      { y: 31.8, z: -210.6 },
      { y: 32.4, z: -212.0 },
      { y: 33.0, z: -213.4 },
      { y: 33.55, z: -214.8 }
    ];
    z3Bridge3Steps.forEach((st, i) => {
      this.addPlatform(
        this.adventureGroup,
        this.adventureColliders,
        0,
        st.y,
        st.z,
        6.8,
        0.9,
        2.4,
        this.woodMat,
        'climb',
        `z3_bridge_3_${i}`
      );
    });

    this.addCheckpointBeacon(
      90,
      0,
      34.0,
      -222,
      'CHECKPOINT 3',
      'LV 90'
    );

    // Smooth wide grand stairway from CP3 Island (34.0) -> Summit Altar (40.0), <= 0.6m per step!
    const summitSteps = [
      { y: 34.6, z: -231.0 },
      { y: 35.2, z: -232.3 },
      { y: 35.8, z: -233.6 },
      { y: 36.4, z: -234.9 },
      { y: 37.0, z: -236.2 },
      { y: 37.6, z: -237.5 },
      { y: 38.2, z: -238.8 },
      { y: 38.8, z: -240.1 },
      { y: 39.4, z: -241.4 }
    ];
    summitSteps.forEach((st, i) => {
      this.addPlatform(
        this.adventureGroup,
        this.adventureColliders,
        0,
        st.y,
        st.z,
        7.6,
        1.0,
        2.4,
        this.ruinsMat,
        'climb',
        `z3_summit_step_${i}`
      );
    });
    this.addBouncyMushroom(this.adventureGroup, this.adventureColliders, -5.5, 34.0, -228, 1.75, 21.0, 'z3_mush_summit');

    addFloatingIsland(0, 40.0, -252, 24, 22, 'z3_summit_altar', true);

    const obsidianMat = new THREE.MeshLambertMaterial({ color: 0x1c132b });
    for (const side of [-1, 1]) {
      for (const dz of [-4, 4]) {
        const pil = new THREE.Mesh(
          new THREE.CylinderGeometry(0.65, 0.85, 6.2, 8),
          obsidianMat
        );
        pil.position.set(side * 9.0, 43.1, -252 + dz);
        this.adventureGroup.add(pil);
        this.adventureColliders.push(
          createBoxFromCenterSize(side * 9.0, 43.1, -252 + dz, 1.7, 6.2, 1.7, 'climb')
        );

        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), this.goldMat);
        cap.position.set(side * 9.0, 46.8, -252 + dz);
        this.adventureGroup.add(cap);
      }
    }

    // HUGE ALWAYS-OPEN Summit Boss Portal Gate — Jump/Walk straight in to face the Mega-Zombie Titan!
    const summitGate = new THREE.Group();
    summitGate.position.set(0, 40.0, -258);
    this.adventureGroup.add(summitGate);

    const gateArch = new THREE.Mesh(
      new THREE.TorusGeometry(5.2, 0.85, 8, 26, Math.PI),
      obsidianMat
    );
    gateArch.position.y = 5.0;
    summitGate.add(gateArch);

    const gateGoldHalo = new THREE.Mesh(
      new THREE.TorusGeometry(5.85, 0.24, 6, 26, Math.PI),
      this.goldMat
    );
    gateGoldHalo.position.y = 5.0;
    summitGate.add(gateGoldHalo);

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.2, 5.4, 8),
        obsidianMat
      );
      col.position.set(side * 5.2, 2.7, 0);
      summitGate.add(col);
    }

    this.summitPortalVortex = new THREE.Group();
    this.summitPortalVortex.position.set(0, 4.9, 0);
    const vDisc = new THREE.Mesh(
      new THREE.CircleGeometry(4.45, 28),
      new THREE.MeshBasicMaterial({
        color: 0xaa00ff,
        transparent: true,
        opacity: 0.84,
        side: THREE.DoubleSide
      })
    );
    const vRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.25, 0.32, 6, 22),
      new THREE.MeshBasicMaterial({ color: 0xffd54f })
    );
    const vInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.22, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    this.summitPortalVortex.add(vDisc, vRing, vInner);

    // Crackling golden lightning bolts framing the huge blazing Summit Boss Portal!
    const boltMat = new THREE.MeshBasicMaterial({ color: 0xffea00 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.5, 4), boltMat);
      bolt.position.set(Math.cos(a) * 4.2, Math.sin(a) * 4.2, 0.38);
      bolt.rotation.z = a + Math.PI * 0.5;
      this.summitPortalVortex.add(bolt);
      this.summitPortalBolts.push(bolt);
    }
    this.summitPortalVortex.visible = true; // ALWAYS OPEN at Summit!
    summitGate.add(this.summitPortalVortex);

    // Keep summitPortalChains hidden (Summit Boss Portal is always unlocked when you climb here!)
    this.summitPortalChains = new THREE.Group();
    this.summitPortalChains.visible = false;
    summitGate.add(this.summitPortalChains);

    // Glowing floor runway carpet leading straight into the Boss Portal!
    const runwayGlow = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 0.12, 10.5),
      new THREE.MeshBasicMaterial({ color: 0xe040fb })
    );
    runwayGlow.position.set(0, 40.06, -252.5);
    this.adventureGroup.add(runwayGlow);

    const summitSign = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 2.5, 0.3),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'BOSS FIGHT!',
          'JUMP IN!',
          {
            bg: '#38096b',
            border: '#ffd54f',
            titleColor: '#ffea00',
            subtitleColor: '#69f0ff',
            width: 1280,
            height: 320
          }
        )
      })
    );
    summitSign.position.set(0, 12.2, 0.45);
    summitGate.add(summitSign);

    // Place a final Mini Upgrade Station + Ammo/Heal Pad right on the Summit Altar before the Boss!
    this.addMiniUpgradeAndSupplyStation('summit', 0, 40.0, -245.5);

    this.adventureInteractables.push({
      id: 'portal_summit_boss',
      kind: 'portal',
      position: new THREE.Vector3(0, 42.0, -256.5),
      radius: 5.6,
      label: 'JUMP IN → BOSS FIGHT! (Mega-Zombie Titan)',
      payload: { targetMode: 'boss', requiresLevel100: false, autoEnter: true }
    });

    this.adventureInteractables.push({
      id: 'portal_summit_to_hub',
      kind: 'portal',
      position: new THREE.Vector3(9.5, 41.2, -245),
      radius: 3.6,
      label: 'WALK IN → Warp Back to Mountain Hub',
      payload: { targetMode: 'hub', autoEnter: true }
    });

    const z3Gold: [number, number, number][] = [
      [0, 25.55, -186],
      [-10.5, 30.05, -204],
      [10.5, 30.05, -204],
      [-6.0, 34.05, -221],
      [6.0, 34.05, -221],
      [-6.5, 40.05, -250],
      [6.5, 40.05, -250]
    ];
    z3Gold.forEach(([x, y, z], i) =>
      this.addCrystalNode(
        this.adventureGroup,
        this.adventureCrystals,
        this.adventureInteractables,
        `crystal_z3_gold_${i}`,
        x,
        y,
        z,
        'gold'
      )
    );

    // All Zone 3 zombie spawns placed strictly IN FRONT of Gate 3 (z > -213.5)
    this.adventureZombieSpawns.push(
      new THREE.Vector3(-4, 24.5, -162),
      new THREE.Vector3(4, 24.5, -165),
      new THREE.Vector3(-4, 26.0, -184),
      new THREE.Vector3(4, 26.0, -188),
      new THREE.Vector3(-10, 30.5, -203),
      new THREE.Vector3(10, 30.5, -203),
      new THREE.Vector3(0, 30.5, -205),
      new THREE.Vector3(0, 32.6, -210)
    );
  }

  /**
   * V2 OVERHAUL: CRYSTAL VOLCANO ARENA (Zombie Survival Mode)!
   * Basalt volcanic walls, glowing orange-cyan magma-crystal fissures, elevated wooden catwalks,
   * climbable rock pillars, flickering crystal torches, TNT barrel spawn pads, bounce mushrooms,
   * and a central rotating Crystal Power-Up Beacon!
   */
  private buildCrystalVolcanoArena(): void {
    const volcanoFloorTex = makeVolcanoFloorTexture(5);
    const volcanoWallTex = makeVolcanoFloorTexture(2);

    // Rich volcanic crater floor with glowing magma & cyan crystal fissures!
    const craterFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(30, 32, 3.0, 28),
      new THREE.MeshLambertMaterial({
        color: 0xffffff,
        map: volcanoFloorTex,
        emissive: 0x381908,
        emissiveIntensity: 0.35
      })
    );
    craterFloor.position.set(0, -1.5, 0);
    craterFloor.receiveShadow = true;
    this.zombieArenaGroup.add(craterFloor);

    // Glowing molten magma-crystal trench rings & radial fissures on floor
    const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff6d00 });
    const cyanLavaMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    this.lavaGlowMats.push(lavaMat);

    const magmaRing = new THREE.Mesh(new THREE.RingGeometry(11.4, 12.6, 32), lavaMat);
    magmaRing.rotation.x = -Math.PI / 2;
    magmaRing.position.y = 0.05;
    this.zombieArenaGroup.add(magmaRing);

    const innerCyanRing = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.7, 24), cyanLavaMat);
    innerCyanRing.rotation.x = -Math.PI / 2;
    innerCyanRing.position.y = 0.06;
    this.zombieArenaGroup.add(innerCyanRing);

    // 6 Radial glowing magma veins running from center monolith out to volcano walls
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const vein = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.08, 25),
        i % 2 === 0 ? lavaMat : cyanLavaMat
      );
      vein.position.set(Math.cos(a) * 14, 0.04, Math.sin(a) * 14);
      vein.rotation.y = -a + Math.PI * 0.5;
      this.zombieArenaGroup.add(vein);
    }

    this.zombieArenaColliders.push(
      createBoxFromCenterSize(0, -1.5, 0, 62, 3.0, 62, 'ground', undefined, 'zombie_arena_floor')
    );

    // Jagged Volcanic Basalt Crater Walls + erupting lava-crystal spires around perimeter!
    const basaltWallMat = new THREE.MeshLambertMaterial({
      color: 0xd8c8e8,
      map: volcanoWallTex,
      emissive: 0x26120c,
      emissiveIntensity: 0.35
    });
    const segments = 12;
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const rx = Math.cos(a) * 29.5;
      const rz = Math.sin(a) * 29.5;
      const wallH = 12 + (i % 3) * 3.5;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(16.5, wallH, 4.4), basaltWallMat);
      wall.position.set(rx, wallH * 0.5 - 0.5, rz);
      wall.rotation.y = -a + Math.PI * 0.5;
      this.zombieArenaGroup.add(wall);

      // Glowing volcanic crystal fang jutting inward from crater wall!
      const fang = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.5, 0),
        i % 2 === 0
          ? new THREE.MeshBasicMaterial({ color: 0xff6d00 })
          : new THREE.MeshBasicMaterial({ color: 0x00e5ff })
      );
      fang.scale.set(0.65, 2.3, 0.65);
      fang.position.set(Math.cos(a) * 26.8, 3.2 + (i % 2) * 2.5, Math.sin(a) * 26.8);
      fang.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.35;
      this.zombieArenaGroup.add(fang);

      const boxW = Math.abs(Math.sin(a)) * 12 + 4.5;
      const boxD = Math.abs(Math.cos(a)) * 12 + 4.5;
      this.zombieArenaColliders.push(
        createBoxFromCenterSize(rx, wallH * 0.5, rz, boxW, wallH, boxD, 'wall', undefined, `zombie_rim_${i}`)
      );
    }

    // CENTRAL ROTATING CRYSTAL POWER-UP BEACON!
    const monolith = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 2.6, 7.6, 7),
      basaltWallMat
    );
    monolith.position.set(0, 3.8, 0);
    this.zombieArenaGroup.add(monolith);

    const coreCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.1, 0),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    coreCrystal.scale.set(0.85, 1.45, 0.85);
    coreCrystal.position.set(0, 9.6, 0);
    this.zombieArenaGroup.add(coreCrystal);
    this.powerBeaconRings.push(coreCrystal);

    // Double orbiting neon power-up beacon rings!
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.2 + i * 0.9, 0.16, 6, 24),
        new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffd54f : 0xff6d00 })
      );
      ring.position.set(0, 8.8, 0);
      ring.rotation.x = Math.PI * (0.35 + i * 0.3);
      this.zombieArenaGroup.add(ring);
      this.powerBeaconRings.push(ring);
    }

    this.zombieArenaColliders.push(
      createBoxFromCenterSize(0, 3.8, 0, 4.2, 7.6, 4.2, 'climb', undefined, 'zombie_monolith')
    );

    // ELEVATED WOODEN CATWALKS + CLIMBABLE ROCK PILLARS on West & East sides!
    for (const side of [-1, 1]) {
      const cx = side * 17.5;
      // Elevated catwalk deck (y = 4.2, z = -12..+8)
      this.addPlatform(
        this.zombieArenaGroup,
        this.zombieArenaColliders,
        cx,
        4.2,
        -2,
        4.6,
        0.65,
        20,
        this.woodMat,
        'ground',
        `volcano_catwalk_${side}`
      );
      // Support stilts + climbable volcanic rock pillars at both ends
      for (const pz of [-11, 7]) {
        this.addPlatform(
          this.zombieArenaGroup,
          this.zombieArenaColliders,
          cx,
          4.0,
          pz,
          2.2,
          4.0,
          2.2,
          basaltWallMat,
          'climb',
          `volcano_pillar_${side}_${pz}`
        );
        // Flickering Crystal Torch on every catwalk corner!
        this.addCrystalTorch(
          this.zombieArenaGroup,
          cx - side * 1.9,
          4.2,
          pz,
          side < 0 ? 0xff9100 : 0x00e5ff
        );
      }
      // Step-up ramp from crater floor onto the north end of catwalk
      this.addPlatform(
        this.zombieArenaGroup,
        this.zombieArenaColliders,
        cx,
        2.1,
        -14.2,
        4.2,
        2.1,
        4.6,
        this.darkWoodMat,
        'climb',
        `volcano_catwalk_ramp_${side}`
      );
    }

    // 4 Bouncy Mushroom Jump Pads around the volcano crater!
    const bounceCoords: [number, number][] = [
      [-11.5, -13],
      [11.5, -13],
      [-13.5, 11],
      [13.5, 11]
    ];
    bounceCoords.forEach(([bx, bz], i) => {
      this.addBouncyMushroom(
        this.zombieArenaGroup,
        this.zombieArenaColliders,
        bx,
        0,
        bz,
        1.75,
        19.5,
        `zombie_bounce_${i}`
      );
    });

    // 6 EXPLOSIVE RED TNT BARREL SPAWN PADS at juicy choke points!
    const tntSpots: [number, number, number][] = [
      [-7.5, 0, -7.5],
      [7.5, 0, -7.5],
      [-9.0, 0, 5.5],
      [9.0, 0, 5.5],
      [0, 0, -16.5],
      [0, 0, 9.5]
    ];
    for (const [tx, ty, tz] of tntSpots) {
      this.addTntSpawnPad(this.zombieArenaGroup, this.zombieArenaTntSpawns, tx, ty, tz);
    }

    // 4 Tactical volcanic cover crates
    const crateSpots: [number, number][] = [
      [-6.5, -14],
      [6.5, -14],
      [-10, -2],
      [10, -2]
    ];
    for (const [cx, cz] of crateSpots) {
      this.addPlatform(
        this.zombieArenaGroup,
        this.zombieArenaColliders,
        cx,
        1.9,
        cz,
        2.6,
        1.9,
        2.6,
        this.woodMat,
        'climb'
      );
    }

    // ELEVATED SAFE-ZONE BALCONY at south side (z = 22, y = 4.0)
    this.addPlatform(
      this.zombieArenaGroup,
      this.zombieArenaColliders,
      0,
      4.0,
      22,
      18,
      4.0,
      9.5,
      this.ruinsMat,
      'ground',
      'zombie_safe_balcony'
    );
    this.addPlatform(
      this.zombieArenaGroup,
      this.zombieArenaColliders,
      -10.5,
      2.0,
      19.5,
      4.5,
      2.0,
      6.0,
      this.woodMat,
      'climb',
      'zombie_balcony_ramp_L'
    );
    this.addPlatform(
      this.zombieArenaGroup,
      this.zombieArenaColliders,
      10.5,
      2.0,
      19.5,
      4.5,
      2.0,
      6.0,
      this.woodMat,
      'climb',
      'zombie_balcony_ramp_R'
    );

    // Torches flanking the Safe-Zone Balcony!
    this.addCrystalTorch(this.zombieArenaGroup, -8.2, 4.0, 17.8, 0x00e5ff);
    this.addCrystalTorch(this.zombieArenaGroup, 8.2, 4.0, 17.8, 0x00e5ff);

    const safeRim = new THREE.Mesh(
      new THREE.BoxGeometry(18.2, 0.28, 0.35),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    safeRim.position.set(0, 4.15, 17.3);
    this.zombieArenaGroup.add(safeRim);

    const balconySign = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 1.55, 0.22),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'SAFE BALCONY',
          'SHOOT TNT!',
          { bg: '#4a1408', border: '#ffd54f', titleColor: '#ffd54f', subtitleColor: '#80f0ff' }
        )
      })
    );
    balconySign.position.set(0, 7.8, 25.5);
    balconySign.rotation.y = Math.PI;
    this.zombieArenaGroup.add(balconySign);

    this.zombieHubVortex = new THREE.Group();
    this.zombieHubVortex.position.set(-5.2, 6.2, 25.0);
    const hubDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 18),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide
      })
    );
    const hubRing = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.18, 6, 18), this.goldMat);
    this.zombieHubVortex.add(hubDisc, hubRing);
    this.zombieArenaGroup.add(this.zombieHubVortex);

    this.zombieArenaInteractables.push({
      id: 'zombie_return_hub',
      kind: 'portal',
      position: new THREE.Vector3(-5.2, 5.2, 23.8),
      radius: 3.6,
      label: 'WALK IN → Return to Mountain Hub',
      payload: { targetMode: 'hub', autoEnter: true }
    });

    this.zombieArenaInteractables.push({
      id: 'zombie_balcony_shop',
      kind: 'shop',
      position: new THREE.Vector3(5.2, 5.2, 23.8),
      radius: 3.2,
      label: 'Arena Supply Shop (Press E)'
    });
    const shopBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 1.4), this.goldMat);
    shopBox.position.set(5.2, 4.7, 24.5);
    this.zombieArenaGroup.add(shopBox);

    // Crystal Spawners inside Crystal Volcano Arena (including on the catwalks!)
    const arenaCrystals: [number, number, number, 'cyan' | 'purple' | 'gold'][] = [
      [-17.5, 4.25, -2, 'purple'],
      [17.5, 4.25, -2, 'purple'],
      [0, 0.05, -21, 'purple'],
      [-12, 0.05, -18, 'cyan'],
      [12, 0.05, -18, 'cyan'],
      [0, 0.05, 12, 'gold']
    ];
    arenaCrystals.forEach(([x, y, z, tier], i) => {
      this.addCrystalNode(
        this.zombieArenaGroup,
        this.zombieArenaCrystals,
        this.zombieArenaInteractables,
        `crystal_zombie_${i}`,
        x,
        y,
        z,
        tier
      );
    });

    const spawnAngles = [-2.6, -2.1, -1.6, -1.1, -0.6, -0.1, 0.35, 2.8];
    for (const a of spawnAngles) {
      this.zombieArenaSpawns.push(
        new THREE.Vector3(Math.cos(a) * 21.5, 0.8, Math.sin(a) * 21.5)
      );
    }
  }

  public isPointInZombieSafeZone(pos: THREE.Vector3): boolean {
    const b = this.zombieSafeBalconyBounds;
    return (
      pos.x >= b.minX &&
      pos.x <= b.maxX &&
      pos.y >= b.minY &&
      pos.y <= b.maxY &&
      pos.z >= b.minZ &&
      pos.z <= b.maxZ
    );
  }

  public getCheckpointSpawn(level: 0 | 33 | 50 | 90): {
    position: THREE.Vector3;
    yaw: number;
  } {
    if (level === 0) {
      return { position: new THREE.Vector3(0, 1.5, -26), yaw: 0 };
    }
    const cp = this.checkpoints.find((c) => c.level === level);
    if (cp) {
      return { position: cp.spawnPos.clone(), yaw: 0 };
    }
    return { position: new THREE.Vector3(0, 1.5, -26), yaw: 0 };
  }

  public update(dt: number, time: number, playerState: PlayerState): void {
    // Scroll sky-island waterfalls
    if (this.skyWaterfallTex) {
      this.skyWaterfallTex.offset.y = (time * 1.35) % 1;
    }

    // Pulse bouncy mushrooms
    for (const m of this.bounceMushrooms) {
      const s = 1 + Math.sin(time * 3.0 + m.phase) * 0.035;
      m.cap.scale.set(s, 0.55 / s, s);
    }

    // Rotate central Crystal Volcano Power-Up Beacon
    for (let i = 0; i < this.powerBeaconRings.length; i++) {
      const obj = this.powerBeaconRings[i];
      obj.rotation.y = time * (i === 0 ? 1.6 : i === 1 ? -1.4 : 1.9);
      if (i > 0) obj.rotation.z = time * (0.9 + i * 0.35);
    }

    // Flicker volcanic crystal torches!
    for (const t of this.volcanoTorches) {
      const f = 0.88 + Math.sin(time * 12 + t.phase) * 0.18;
      t.flame.scale.set(0.75 * f, 1.45 * f, 0.75 * f);
      t.flame.rotation.y = time * 2.5 + t.phase;
    }

    // Subtle magma pulse
    const lavaMix = 0.5 + 0.5 * Math.sin(time * 2.6);
    for (const m of this.lavaGlowMats) {
      m.color.setRGB(1.0, 0.36 + lavaMix * 0.24, 0.02 + lavaMix * 0.06);
    }

    // Checkpoint beacon animations
    for (const cp of this.checkpoints) {
      const active =
        !playerState.hardcoreNoCheckpoints &&
        (playerState.checkpointLevel >= cp.level || playerState.level >= cp.level);
      cp.activated = active;
      cp.orb.rotation.y = time * 1.8;
      cp.orb.position.y = 3.2 + Math.sin(time * 2.8 + cp.level) * 0.25;
      cp.ring.rotation.z = time * 1.1;

      const colorHex = active ? 0xffd54f : 0x00e5ff;
      (cp.orb.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      (cp.ring.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      const beamMat = cp.beam.material as THREE.MeshBasicMaterial;
      beamMat.color.setHex(colorHex);
      beamMat.opacity = active ? 0.24 : 0.12;
    }

    // Animate Checkpoint Mini Upgrade rings, buttons & Zone Laser Barrier Gates!
    for (let i = 0; i < this.checkpointMiniAnvilRings.length; i++) {
      this.checkpointMiniAnvilRings[i].rotation.y = time * (1.8 + (i % 2) * 0.6);
    }

    for (const btn of this.physicalButtons) {
      if (btn.pressAnim > 0) {
        btn.pressAnim = Math.max(0, btn.pressAnim - dt);
        const p = Math.sin((btn.pressAnim / 0.26) * Math.PI);
        btn.capMesh.position.y = btn.baseY - p * 0.14;
        btn.capMesh.scale.set(1 + p * 0.12, 1 - p * 0.22, 1 + p * 0.12);
      } else {
        btn.capMesh.position.y = btn.baseY;
        btn.capMesh.scale.set(1, 1, 1);
      }
    }

    for (const gate of this.zoneGates) {
      if (!gate.unlocked) {
        const pulse = 0.85 + Math.sin(time * 8 + gate.zoneIndex) * 0.15;
        gate.laserGroup.scale.y = pulse;
      } else if (gate.shatterTimer > 0) {
        gate.shatterTimer = Math.max(0, gate.shatterTimer - dt);
      }
      gate.signMesh.position.y = 6.2 + Math.sin(time * 2.2 + gate.zoneIndex) * 0.18;
    }

    // Summit Boss Portal is ALWAYS OPEN & BLAZING once you reach the mountain top!
    if (this.summitPortalVortex && this.summitPortalChains) {
      this.summitPortalVortex.visible = true;
      this.summitPortalChains.visible = false;
      this.summitPortalVortex.rotation.z = time * 2.2;
      for (let i = 0; i < this.summitPortalBolts.length; i++) {
        this.summitPortalBolts[i].scale.setScalar(
          0.75 + Math.sin(time * 16 + i * 1.7) * 0.42
        );
      }
    }

    // Spin Checkpoint Main Hub Return Portals
    for (const hv of this.checkpointHubVortices) {
      hv.rotation.z = time * 1.9;
    }

    if (this.zombieHubVortex) {
      this.zombieHubVortex.rotation.z = time * 1.8;
    }
  }
}
