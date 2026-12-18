import * as THREE from 'three';
import { getCrystalVeinTexture } from '../assets/ProceduralAssets';
import type { ColliderBox, InteractableTarget } from '../types';
import { createBoxFromCenterSize } from './CollisionWorld';
import {
  createCrystalClusterMesh,
  makeSignTexture,
  type CrystalNode
} from './MountainHub';

/**
 * The Level 100 Secret Portal — VOID CROWN ARENA (V2 Epiphany Overhaul).
 * Floating obsidian-and-gold cartoon arena suspended in a starry purple void,
 * featuring pulsing floor energy conduits leading to the Titan's throne,
 * towering outer crystal spires, orbiting crystal asteroids, climbable cover pillars,
 * neon-rimmed bounce pads, TNT pads, and golden crystal supply nodes.
 */
export class BossArena {
  public readonly group = new THREE.Group();
  public readonly colliders: ColliderBox[] = [];
  public readonly interactables: InteractableTarget[] = [];
  public readonly crystalNodes: CrystalNode[] = [];

  public readonly playerSpawn = new THREE.Vector3(0, 1.5, 22);
  public readonly bossSpawn = new THREE.Vector3(0, 0, -10);
  public readonly minionSpawnPoints: THREE.Vector3[] = [];
  public readonly tntSpawnPoints: THREE.Vector3[] = [];

  private overheadVortex = new THREE.Group();
  private orbitingRocks: {
    mesh: THREE.Object3D;
    radius: number;
    angle: number;
    y: number;
    speed: number;
  }[] = [];
  private floorRuneRing?: THREE.Mesh;
  private returnPortalVortex?: THREE.Group;
  private bouncePads: { pad: THREE.Mesh; halo: THREE.Mesh; phase: number }[] = [];
  private conduitPulses: { orb: THREE.Mesh; start: THREE.Vector3; end: THREE.Vector3; phase: number }[] = [];
  private outerHaloRings: THREE.Mesh[] = [];
  private throneHalo?: THREE.Mesh;

  private readonly obsidianMat = new THREE.MeshLambertMaterial({
    color: 0x8a6db8,
    map: getCrystalVeinTexture(0xd500f9, 5)
  });
  private readonly obsidianLightMat = new THREE.MeshLambertMaterial({
    color: 0xa68ad4,
    map: getCrystalVeinTexture(0x00e5ff, 3)
  });
  private readonly goldMat = new THREE.MeshLambertMaterial({
    color: 0xffd54f,
    emissive: 0x996600,
    emissiveIntensity: 0.45
  });
  private readonly crystalPurpleMat = new THREE.MeshLambertMaterial({
    color: 0xd500f9,
    emissive: 0x6a1b9a,
    emissiveIntensity: 0.6
  });
  private readonly crystalCyanMat = new THREE.MeshLambertMaterial({
    color: 0x00e5ff,
    emissive: 0x007799,
    emissiveIntensity: 0.55
  });

  constructor() {
    this.group.name = 'BossArena_VoidCrown';
    this.buildArenaPlatform();
    this.buildCrystalPillarsAndConduits();
    this.buildRimBouncePads();
    this.buildSupplyNodesAndReturnPortal();
    this.buildCosmicBackdropAndSpires();
  }

  private buildArenaPlatform(): void {
    const mainSlab = new THREE.Mesh(
      new THREE.CylinderGeometry(33, 28, 4.0, 8),
      this.obsidianMat
    );
    mainSlab.position.y = -2.0;
    mainSlab.receiveShadow = true;
    this.group.add(mainSlab);

    const underSpire = new THREE.Mesh(
      new THREE.ConeGeometry(24, 22, 8),
      new THREE.MeshLambertMaterial({ color: 0x130b24 })
    );
    underSpire.rotation.x = Math.PI;
    underSpire.position.y = -15.0;
    this.group.add(underSpire);

    const goldRim = new THREE.Mesh(
      new THREE.TorusGeometry(32.5, 0.58, 6, 8),
      this.goldMat
    );
    goldRim.rotation.x = Math.PI / 2;
    goldRim.rotation.z = Math.PI / 8;
    goldRim.position.y = 0.25;
    this.group.add(goldRim);

    // Glowing arcane battle circle & Titan throne runes on the floor
    this.floorRuneRing = new THREE.Mesh(
      new THREE.RingGeometry(11.0, 12.3, 32),
      new THREE.MeshBasicMaterial({
        color: 0xe040fb,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65
      })
    );
    this.floorRuneRing.rotation.x = -Math.PI / 2;
    this.floorRuneRing.position.y = 0.06;
    this.group.add(this.floorRuneRing);

    const innerGoldCircle = new THREE.Mesh(
      new THREE.RingGeometry(5.2, 6.0, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8
      })
    );
    innerGoldCircle.rotation.x = -Math.PI / 2;
    innerGoldCircle.position.set(0, 0.08, -10);
    this.group.add(innerGoldCircle);

    // Center glowing golden runway conduit from player spawn straight to Titan throne!
    const centerConduit = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.08, 28),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    centerConduit.position.set(0, 0.05, 6);
    this.group.add(centerConduit);

    this.colliders.push(
      createBoxFromCenterSize(0, -2.0, 0, 62, 4.0, 62, 'ground', undefined, 'boss_arena_floor')
    );

    // Low perimeter curb blocks on the 8 sides
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const cx = Math.cos(a) * 31.8;
      const cz = Math.sin(a) * 31.8;
      const curb = new THREE.Mesh(
        new THREE.BoxGeometry(10.5, 1.1, 1.4),
        this.obsidianLightMat
      );
      curb.position.set(cx, 0.55, cz);
      curb.rotation.y = -a + Math.PI * 0.5;
      this.group.add(curb);
    }

    // Dramatic Titan Throne Back-Arch framing the Boss behind z = -29!
    const throneArch = new THREE.Group();
    throneArch.position.set(0, 0, -29.5);
    this.group.add(throneArch);

    for (const side of [-1, 1]) {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 16, 6),
        this.obsidianLightMat
      );
      spire.position.set(side * 9.5, 8.0, 0);
      throneArch.add(spire);

      const crystalTip = new THREE.Mesh(
        new THREE.OctahedronGeometry(2.0, 0),
        this.crystalPurpleMat
      );
      crystalTip.scale.set(0.75, 1.6, 0.75);
      crystalTip.position.set(side * 9.5, 17.5, 0);
      throneArch.add(crystalTip);
    }

    this.throneHalo = new THREE.Mesh(
      new THREE.TorusGeometry(9.2, 0.45, 8, 28, Math.PI),
      this.goldMat
    );
    this.throneHalo.position.set(0, 9.5, 0);
    throneArch.add(this.throneHalo);

    const arenaSign = new THREE.Mesh(
      new THREE.BoxGeometry(12.2, 2.5, 0.3),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture(
          'VOID CROWN ARENA — LEVEL 100',
          'DODGE SHOCKWAVES ON BOUNCE PADS • SHATTER TITAN CRYSTALS!',
          {
            bg: '#240942',
            border: '#ffd54f',
            titleColor: '#ffd54f',
            subtitleColor: '#80f0ff',
            width: 1280,
            height: 320
          }
        )
      })
    );
    arenaSign.position.set(0, 14.2, -28.5);
    this.group.add(arenaSign);
  }

  private buildCrystalPillarsAndConduits(): void {
    // 6 Glowing Crystal Cover & Gorilla-Tag Climbing Pillars at 0°/60°/120°/180°/240°/300°
    // Guarantees a wide 17.5m unobstructed sightline straight from playerSpawn to Boss!
    const pillarCount = 6;
    const throneCenter = new THREE.Vector3(0, 0.16, -10);
    const pulseOrbGeo = new THREE.SphereGeometry(0.32, 8, 6);

    for (let i = 0; i < pillarCount; i++) {
      const a = (i / pillarCount) * Math.PI * 2;
      const px = Math.cos(a) * 17.5;
      const pz = Math.sin(a) * 17.5;

      const pGroup = new THREE.Group();
      pGroup.position.set(px, 0, pz);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.45, 1.85, 6.4, 6),
        this.obsidianLightMat
      );
      base.position.y = 3.2;
      pGroup.add(base);

      const mat = i % 2 === 0 ? this.crystalPurpleMat : this.crystalCyanMat;
      const topCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), mat);
      topCrystal.scale.set(0.85, 1.55, 0.85);
      topCrystal.position.y = 7.7;
      pGroup.add(topCrystal);

      for (let r = 0; r < 3; r++) {
        const gripBand = new THREE.Mesh(
          new THREE.TorusGeometry(1.62 - r * 0.08, 0.16, 6, 6),
          this.goldMat
        );
        gripBand.rotation.x = Math.PI / 2;
        gripBand.position.y = 1.6 + r * 1.85;
        pGroup.add(gripBand);
      }

      this.group.add(pGroup);

      this.colliders.push(
        createBoxFromCenterSize(px, 3.3, pz, 3.2, 6.6, 3.2, 'climb', undefined, `boss_pillar_${i}`)
      );

      // Pulsing glowing floor Energy Conduit connecting each pillar straight to the Titan's throne!
      const start = new THREE.Vector3(px, 0.09, pz);
      const mid = start.clone().lerp(throneCenter, 0.5);
      const len = start.distanceTo(throneCenter);
      const conduitColor = i % 2 === 0 ? 0xe040fb : 0x00e5ff;
      const conduit = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.08, len),
        new THREE.MeshBasicMaterial({ color: conduitColor })
      );
      conduit.position.set(mid.x, 0.06, mid.z);
      conduit.lookAt(throneCenter.x, 0.06, throneCenter.z);
      this.group.add(conduit);

      const orb = new THREE.Mesh(
        pulseOrbGeo,
        new THREE.MeshBasicMaterial({ color: 0xffea00 })
      );
      this.group.add(orb);
      this.conduitPulses.push({
        orb,
        start: start.clone(),
        end: throneCenter.clone(),
        phase: i / pillarCount
      });

      const ma = a + Math.PI / 6;
      this.minionSpawnPoints.push(
        new THREE.Vector3(Math.cos(ma) * 20, 0.8, Math.sin(ma) * 20)
      );
    }
  }

  private buildRimBouncePads(): void {
    // 6 Neon-Rimmed High-Launch Rim Bounce Pads around r = 26.2m
    const padCount = 6;
    for (let i = 0; i < padCount; i++) {
      const a = (i / padCount) * Math.PI * 2;
      const bx = Math.cos(a) * 26.2;
      const bz = Math.sin(a) * 26.2;

      const padBase = new THREE.Mesh(
        new THREE.CylinderGeometry(2.15, 2.45, 0.45, 12),
        this.obsidianLightMat
      );
      padBase.position.set(bx, 0.22, bz);
      this.group.add(padBase);

      const springDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.78, 1.78, 0.32, 12),
        new THREE.MeshBasicMaterial({ color: 0x00e5ff })
      );
      springDisc.position.set(bx, 0.52, bz);
      this.group.add(springDisc);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.15, 6, 18), this.goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(bx, 0.56, bz);
      this.group.add(ring);

      // Rising neon shockwave-dodge halo above every bounce pad!
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.65, 0.08, 6, 18),
        new THREE.MeshBasicMaterial({
          color: 0x69f0ff,
          transparent: true,
          opacity: 0.75
        })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.set(bx, 1.25, bz);
      this.group.add(halo);

      this.bouncePads.push({ pad: springDisc, halo, phase: i * 1.1 });

      this.colliders.push(
        createBoxFromCenterSize(bx, 0.65, bz, 3.8, 0.9, 3.8, 'bounce', 21.5, `boss_bounce_${i}`)
      );
    }
  }

  private buildSupplyNodesAndReturnPortal(): void {
    const supplyCoords: [number, number][] = [
      [-12, 12],
      [12, 12],
      [-12, -16],
      [12, -16]
    ];
    supplyCoords.forEach(([sx, sz], i) => {
      const id = `crystal_boss_${i}`;
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.35, 0.4, 8),
        this.goldMat
      );
      ped.position.set(sx, 0.2, sz);
      this.group.add(ped);

      const mesh = createCrystalClusterMesh('gold');
      mesh.position.set(sx, 0.42, sz);
      this.group.add(mesh);

      const pos = new THREE.Vector3(sx, 1.05, sz);
      this.crystalNodes.push({
        id,
        mesh,
        position: pos,
        value: 30,
        tier: 'gold',
        collected: false,
        respawnTimer: 0,
        popAnim: 0,
        baseY: 0.42,
        phase: i * 1.5
      });

      this.interactables.push({
        id,
        kind: 'crystal',
        position: pos,
        radius: 2.2,
        label: 'Grab Golden Boss Crystal (+30)',
        payload: { value: 30, tier: 'gold', nodeId: id }
      });
    });

    // 4 Tactical Explosive TNT Barrel Spawn Pads in the Boss Arena!
    const tntCoords: [number, number][] = [
      [-9.5, -2.5],
      [9.5, -2.5],
      [-11.5, -10.5],
      [11.5, -10.5]
    ];
    for (const [tx, tz] of tntCoords) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 1.05, 14),
        new THREE.MeshBasicMaterial({ color: 0xff1744, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(tx, 0.08, tz);
      this.group.add(ring);
      this.tntSpawnPoints.push(new THREE.Vector3(tx, 0.75, tz));
    }

    // Return-to-Hub Portal behind spawn
    const retGroup = new THREE.Group();
    retGroup.position.set(0, 0, 29.5);
    this.group.add(retGroup);

    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.32, 8, 18, Math.PI),
      this.goldMat
    );
    arch.position.y = 2.3;
    retGroup.add(arch);

    this.returnPortalVortex = new THREE.Group();
    this.returnPortalVortex.position.set(0, 2.3, 0);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.95, 18),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide
      })
    );
    const swirl = new THREE.Mesh(
      new THREE.TorusGeometry(1.3, 0.14, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xffd54f })
    );
    this.returnPortalVortex.add(disc, swirl);
    retGroup.add(this.returnPortalVortex);

    const retSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.05, 0.18),
      new THREE.MeshBasicMaterial({
        map: makeSignTexture('RETURN TO MOUNTAIN HUB', 'EXIT BOSS ARENA', {
          bg: '#004d40',
          border: '#00e5ff',
          titleColor: '#ffffff',
          subtitleColor: '#ffd54f'
        })
      })
    );
    retSign.position.set(0, 5.2, 0);
    retSign.rotation.y = Math.PI;
    retGroup.add(retSign);

    // 2 Free Ammo & Health Supply Crates flanking player spawn in Boss Arena so you never run dry!
    for (const side of [-1, 1]) {
      const sx = side * 14;
      const sz = 16;
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.85, 1.0), this.goldMat);
      crate.position.set(sx, 0.45, sz);
      this.group.add(crate);

      const glow = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.35, 16),
        new THREE.MeshBasicMaterial({ color: 0x00ff88, side: THREE.DoubleSide })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(sx, 0.08, sz);
      this.group.add(glow);

      this.interactables.push({
        id: `boss_supply_${side > 0 ? 'R' : 'L'}`,
        kind: 'loot',
        position: new THREE.Vector3(sx, 1.0, sz),
        radius: 3.4,
        label: 'Boss Arena Ammo (+40) & Heal!',
        payload: { refillAmmo: 40, healHp: 50, isSupplyPad: true, autoEnter: true }
      });
    }

    this.interactables.push({
      id: 'boss_return_hub',
      kind: 'portal',
      position: new THREE.Vector3(0, 1.6, 28.2),
      radius: 3.6,
      label: 'WALK IN → Return to Mountain Hub',
      payload: { targetMode: 'hub', autoEnter: true }
    });
  }

  private buildCosmicBackdropAndSpires(): void {
    // Giant swirling Void Crown Sky Portal hovering overhead!
    this.overheadVortex.position.set(0, 42, -6);
    this.overheadVortex.rotation.x = Math.PI * 0.5;
    this.group.add(this.overheadVortex);

    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(25, 1.5, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0xaa00ff,
        transparent: true,
        opacity: 0.72
      })
    );
    const midRing = new THREE.Mesh(
      new THREE.TorusGeometry(17, 0.95, 6, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.82
      })
    );
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(10, 0.6, 6, 20),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.75
      })
    );
    const core = new THREE.Mesh(
      new THREE.CircleGeometry(14, 24),
      new THREE.MeshBasicMaterial({
        color: 0x4a148c,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide
      })
    );
    this.overheadVortex.add(outerRing, midRing, innerRing, core);

    // 6 Towering Outer Crystal Spires floating just outside the arena abyss!
    const spireAngles = [-2.55, -2.05, -1.08, -0.58, 0.45, 2.68];
    spireAngles.forEach((a, idx) => {
      const r = 40;
      const sx = Math.cos(a) * r;
      const sz = Math.sin(a) * r;
      const spireGroup = new THREE.Group();
      spireGroup.position.set(sx, -6, sz);

      const obelisk = new THREE.Mesh(
        new THREE.ConeGeometry(3.2, 24, 6),
        this.obsidianMat
      );
      obelisk.position.y = 12;
      spireGroup.add(obelisk);

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(2.6, 0),
        idx % 2 === 0 ? this.crystalPurpleMat : this.crystalCyanMat
      );
      crystal.scale.set(0.7, 1.8, 0.7);
      crystal.position.y = 26.5;
      spireGroup.add(crystal);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(3.4, 0.22, 6, 18),
        this.goldMat
      );
      halo.rotation.x = Math.PI * 0.42;
      halo.position.y = 23.5;
      spireGroup.add(halo);
      this.outerHaloRings.push(halo);

      this.group.add(spireGroup);
    });

    // 14 Glowing Crystal Asteroid Chunks orbiting through the starry purple void!
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const radius = 50 + (i % 4) * 10;
      const y = -2 + (i % 5) * 7.2;
      const chunk = new THREE.Group();

      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(2.8 + (i % 3) * 1.35, 0),
        this.obsidianLightMat
      );
      chunk.add(rock);

      const crystalMat =
        i % 3 === 0
          ? this.crystalPurpleMat
          : i % 3 === 1
            ? this.crystalCyanMat
            : this.goldMat;
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.8, 0), crystalMat);
      crystal.scale.set(0.7, 1.9, 0.7);
      crystal.position.y = 3.0;
      chunk.add(crystal);

      chunk.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
      this.group.add(chunk);
      this.orbitingRocks.push({
        mesh: chunk,
        radius,
        angle: a,
        y,
        speed: 0.08 + (i % 4) * 0.032
      });
    }

    // Crisp cartoon starfield points around the cosmic arena
    const starCount = 340;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 110 + Math.random() * 32;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) - 14;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xfff8e1, size: 1.8 })
    );
    this.group.add(stars);
  }

  public update(dt: number, time: number): void {
    this.overheadVortex.rotation.z = time * 0.38;

    if (this.floorRuneRing) {
      this.floorRuneRing.rotation.z = -time * 0.28;
    }

    if (this.returnPortalVortex) {
      this.returnPortalVortex.rotation.z = time * 1.8;
    }

    // Pulse golden energy orbs rushing along floor conduits toward the Crystal Titan!
    for (const cp of this.conduitPulses) {
      const t = (time * 0.55 + cp.phase) % 1;
      cp.orb.position.lerpVectors(cp.start, cp.end, t);
      cp.orb.position.y = 0.25 + Math.sin(t * Math.PI) * 0.35;
      cp.orb.scale.setScalar(0.8 + Math.sin(t * Math.PI) * 0.6);
    }

    for (const halo of this.outerHaloRings) {
      halo.rotation.z = time * 0.9;
    }

    for (const r of this.orbitingRocks) {
      r.angle += dt * r.speed;
      r.mesh.position.set(
        Math.cos(r.angle) * r.radius,
        r.y + Math.sin(time * 1.1 + r.angle) * 1.5,
        Math.sin(r.angle) * r.radius
      );
      r.mesh.rotation.y += dt * 0.35;
    }

    for (const bp of this.bouncePads) {
      bp.pad.position.y = 0.52 + Math.sin(time * 4.5 + bp.phase) * 0.06;
      const p = (time * 1.1 + bp.phase * 0.3) % 1;
      bp.halo.position.y = 0.65 + p * 1.8;
      bp.halo.scale.setScalar(0.9 + p * 0.35);
      (bp.halo.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.8;
    }
  }
}
