import * as THREE from 'three';
import type { DamageTarget, PlayerState, ProjectileOwner } from '../types';
import { VFXSystem } from './VFXSystem';
import { WeaponSystem } from './WeaponSystem';

export interface BossStatus {
  active: boolean;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  defeated: boolean;
}

export interface BossAICallbacks {
  onPlayerDamage?: (
    amount: number,
    sourcePos: THREE.Vector3,
    knockback?: THREE.Vector3
  ) => void;
  onBossRoar?: (phase: number) => void;
  onBossSlam?: (pos: THREE.Vector3) => void;
  onSummonMinions?: (positions: THREE.Vector3[]) => void;
  onBossVictory?: (playerState: PlayerState) => void;
  onBossDefeat?: (playerState: PlayerState, respawnLevel: number) => void;
  onNotify?: (msg: string, tone?: 'info' | 'good' | 'warn') => void;
}

interface WeakSpot {
  id: string;
  mesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  socketMesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  hp: number;
  maxHp: number;
  alive: boolean;
  baseScale: number;
  worldPos: THREE.Vector3;
}

interface BossShockwave {
  group: THREE.Group;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  origin: THREE.Vector3;
  radius: number;
  maxRadius: number;
  speed: number;
  hitPlayer: boolean;
}

interface CrystalMeteor {
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  boulderMesh: THREE.Mesh;
  targetPos: THREE.Vector3;
  timer: number;
  warningDuration: number;
  fallDuration: number;
  impacted: boolean;
  radius: number;
}

type BossAction =
  | 'idle'
  | 'slam_windup'
  | 'slam_recover'
  | 'roar'
  | 'meteor_cast'
  | 'laser_spin'
  | 'stagger';

const BOSS_MAX_HP = 1800;
const WEAKSPOT_HP = 260;

export class BossAI {
  private scene: THREE.Scene;
  private vfx: VFXSystem;
  private weaponSystem: WeaponSystem;
  private callbacks: BossAICallbacks;
  private root: THREE.Group;

  private active = false;
  private defeated = false;
  private hp = BOSS_MAX_HP;
  private maxHp = BOSS_MAX_HP;
  private phase: 1 | 2 | 3 = 1;

  private arenaCenter = new THREE.Vector3(0, 0, 0);
  private arenaRadius = 24;
  private bossPos = new THREE.Vector3(0, 0, -10);

  // Boss rig parts
  private bossGroup: THREE.Group;
  private torsoGroup: THREE.Group;
  private leftArmPivot: THREE.Group;
  private rightArmPivot: THREE.Group;
  private jawMesh: THREE.Mesh;
  private crownGroup: THREE.Group;
  private laserGroup: THREE.Group;
  private hpBarGroup: THREE.Group;
  private hpBarFill: THREE.Mesh;
  private hpBarFillMat: THREE.MeshBasicMaterial;
  private bodyMaterials: THREE.MeshLambertMaterial[] = [];
  private bodyBaseColors: number[] = [];
  private fistGlowMats: THREE.MeshBasicMaterial[] = [];
  private weakSpots: WeakSpot[] = [];

  // Combat state machine
  private action: BossAction = 'idle';
  private actionTimer = 1.6;
  private slamCountRemaining = 0;
  private summonCooldown = 9.0;
  private supplyRespawnTimer = 15.0;
  private hitFlashTimer = 0;
  private animTime = 0;
  private laserAngle = 0;
  private laserHitCooldown = 0;
  private fireworksTimer = 0;
  private fireworksBurstsLeft = 0;
  private spawnedPhase3Gatling = false;

  // Active arena hazards
  private shockwaves: BossShockwave[] = [];
  private meteors: CrystalMeteor[] = [];

  private tmpVec = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    vfx: VFXSystem,
    weaponSystem: WeaponSystem,
    callbacks: BossAICallbacks = {}
  ) {
    this.scene = scene;
    this.vfx = vfx;
    this.weaponSystem = weaponSystem;
    this.callbacks = callbacks;

    this.root = new THREE.Group();
    this.root.name = 'BossAIRoot';
    this.scene.add(this.root);

    const rig = this.buildCrystalTitanMesh();
    this.bossGroup = rig.bossGroup;
    this.torsoGroup = rig.torsoGroup;
    this.leftArmPivot = rig.leftArmPivot;
    this.rightArmPivot = rig.rightArmPivot;
    this.jawMesh = rig.jawMesh;
    this.crownGroup = rig.crownGroup;
    this.laserGroup = rig.laserGroup;
    this.hpBarGroup = rig.hpBarGroup;
    this.hpBarFill = rig.hpBarFill;
    this.hpBarFillMat = rig.hpBarFillMat;
    this.bodyMaterials = rig.bodyMaterials;
    this.bodyBaseColors = rig.bodyBaseColors;
    this.fistGlowMats = rig.fistGlowMats;
    this.weakSpots = rig.weakSpots;

    this.bossGroup.visible = false;
    this.root.add(this.bossGroup);
  }

  private buildCrystalTitanMesh(): {
    bossGroup: THREE.Group;
    torsoGroup: THREE.Group;
    leftArmPivot: THREE.Group;
    rightArmPivot: THREE.Group;
    jawMesh: THREE.Mesh;
    crownGroup: THREE.Group;
    laserGroup: THREE.Group;
    hpBarGroup: THREE.Group;
    hpBarFill: THREE.Mesh;
    hpBarFillMat: THREE.MeshBasicMaterial;
    bodyMaterials: THREE.MeshLambertMaterial[];
    bodyBaseColors: number[];
    fistGlowMats: THREE.MeshBasicMaterial[];
    weakSpots: WeakSpot[];
  } {
    const bossGroup = new THREE.Group();
    const torsoGroup = new THREE.Group();
    bossGroup.add(torsoGroup);

    const furColor = 0x311b92; // Deep royal zombie-violet plush fur
    const bellyColor = 0x4caf50; // Zombie-emerald plush chest patch
    const darkStitchColor = 0x1a1033;
    const goldColor = 0xffca28;

    const furMat = new THREE.MeshLambertMaterial({ color: furColor });
    const bellyMat = new THREE.MeshLambertMaterial({ color: bellyColor });
    const fistMat = new THREE.MeshLambertMaterial({ color: 0x4a148c });
    const goldMat = new THREE.MeshLambertMaterial({
      color: goldColor,
      emissive: 0x6e4700,
      emissiveIntensity: 0.55
    });
    const stitchMat = new THREE.MeshBasicMaterial({ color: darkStitchColor });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff1744 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0xffeb3b });
    const crystalVeinMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });

    const bodyMaterials = [furMat, bellyMat, fistMat];
    const bodyBaseColors = [furColor, bellyColor, 0x4a148c];
    const fistGlowMats: THREE.MeshBasicMaterial[] = [];

    // GIANT LEGLESS GORILLA-PLUSH TORSO (towering, dramatic silhouette!)
    const lowerTorso = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 1.9, 2.9, 12),
      furMat
    );
    lowerTorso.position.y = 2.65;
    torsoGroup.add(lowerTorso);

    const upperChest = new THREE.Mesh(
      new THREE.SphereGeometry(2.95, 14, 12),
      furMat
    );
    upperChest.scale.set(1.24, 0.98, 0.96);
    upperChest.position.y = 4.75;
    torsoGroup.add(upperChest);

    // Emerald plushie zombie chest plate + glowing crystal energy runes!
    const chestPatch = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 12, 10),
      bellyMat
    );
    chestPatch.scale.set(1.06, 1.0, 0.52);
    chestPatch.position.set(0, 4.45, 1.85);
    torsoGroup.add(chestPatch);

    // Glowing cyan crystal spikes jutting along the Titan's upper back & shoulders!
    for (let i = -2; i <= 2; i++) {
      const backSpike = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65 - Math.abs(i) * 0.08, 0),
        crystalVeinMat
      );
      backSpike.scale.set(0.6, 1.8, 0.6);
      backSpike.position.set(i * 1.15, 6.75 - Math.abs(i) * 0.35, -1.55);
      backSpike.rotation.x = -0.35;
      backSpike.rotation.z = -i * 0.22;
      torsoGroup.add(backSpike);
    }

    // Cartoon cross-stitches across chest
    for (let i = -1; i <= 1; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.12), stitchMat);
      st.position.set(i * 0.92, 3.25, 2.48);
      st.rotation.z = i * 0.35;
      torsoGroup.add(st);
    }

    // Giant Gorilla-Plush Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.85, 14, 12), furMat);
    head.scale.set(1.08, 0.98, 1.05);
    head.position.set(0, 7.45, 0.45);
    torsoGroup.add(head);

    // Snout & Roaring Jaw with big plushie fangs!
    const snout = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.92, 1.45), bellyMat);
    snout.position.set(0, 6.95, 1.82);
    torsoGroup.add(snout);

    const jawMesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.58, 1.25), bellyMat);
    jawMesh.position.set(0, 6.22, 1.72);
    const toothMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const side of [-0.55, 0.55]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), toothMat);
      fang.position.set(side, 0.42, 0.45);
      jawMesh.add(fang);
    }
    torsoGroup.add(jawMesh);

    // Big plush gorilla ears
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.64, 10, 8), furMat);
      ear.position.set(side * 1.95, 7.55, 0.3);
      torsoGroup.add(ear);
    }

    // Fierce cartoonish glowing eyes
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.39, 10, 8), eyeMat);
      eye.position.set(side * 0.72, 7.72, 2.02);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), pupilMat);
      pupil.position.set(side * 0.72, 7.72, 2.34);
      torsoGroup.add(eye, pupil);
    }

    // GIANT GLOWING GOLDEN KING CROWN!
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 9.15, 0.45);
    const crownBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.32, 0.82, 8),
      goldMat
    );
    crownGroup.add(crownBase);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.25, 5), goldMat);
      spike.position.set(Math.cos(angle) * 1.24, 0.82, Math.sin(angle) * 1.24);
      crownGroup.add(spike);

      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.27, 0), crystalVeinMat);
      gem.position.set(Math.cos(angle) * 1.46, 0.06, Math.sin(angle) * 1.46);
      crownGroup.add(gem);
    }
    torsoGroup.add(crownGroup);

    // ENORMOUS ARTICULATED SLAMMING GORILLA ARMS & GLOWING CRYSTAL-GAUNTLET FISTS!
    const buildGiantArm = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 3.55, 5.4, 0.25);

      const upperArm = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.92, 2.15, 6, 10),
        furMat
      );
      upperArm.position.set(side * 0.42, -1.25, 0.22);
      upperArm.rotation.z = side * 0.22;
      pivot.add(upperArm);

      const forearm = new THREE.Mesh(
        new THREE.CapsuleGeometry(1.08, 2.2, 6, 10),
        furMat
      );
      forearm.position.set(side * 0.88, -3.2, 0.9);
      forearm.rotation.x = -0.35;
      pivot.add(forearm);

      // Giant chunky plush fist + glowing energy cuff
      const fist = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.95, 2.4), fistMat);
      fist.position.set(side * 0.98, -4.55, 1.55);
      pivot.add(fist);

      const fistGlowMat = new THREE.MeshBasicMaterial({ color: 0xe040fb });
      fistGlowMats.push(fistGlowMat);

      const wristRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.22, 0.16, 8, 16),
        fistGlowMat
      );
      wristRing.rotation.x = Math.PI / 2;
      wristRing.position.set(side * 0.96, -3.6, 1.35);
      pivot.add(wristRing);

      // Glowing crystal knuckles that flare molten-bright on windup!
      for (let k = -1; k <= 1; k++) {
        const knuck = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.38, 0),
          fistGlowMat
        );
        knuck.position.set(side * 0.98 + k * 0.66, -4.55, 2.75);
        pivot.add(knuck);
      }

      return pivot;
    };

    const leftArmPivot = buildGiantArm(-1);
    const rightArmPivot = buildGiantArm(1);
    torsoGroup.add(leftArmPivot, rightArmPivot);

    // 3 DESTRUCTIBLE / FLASHING CRYSTAL WEAK SPOTS with glowing target halos & scorched sockets!
    const weakSpotSpecs = [
      { id: 'boss_weakspot_left', pos: new THREE.Vector3(-2.8, 6.45, 1.45), scale: 1.15 },
      { id: 'boss_weakspot_right', pos: new THREE.Vector3(2.8, 6.45, 1.45), scale: 1.15 },
      { id: 'boss_weakspot_chest', pos: new THREE.Vector3(0, 4.65, 2.95), scale: 1.3 }
    ];

    const weakSpots: WeakSpot[] = [];
    const wsGeo = new THREE.OctahedronGeometry(0.92, 0);
    const haloGeo = new THREE.TorusGeometry(1.18, 0.1, 8, 20);
    const socketGeo = new THREE.CylinderGeometry(0.85, 0.95, 0.35, 10);
    socketGeo.rotateX(Math.PI / 2);

    for (const spec of weakSpotSpecs) {
      // Scorched crater socket revealed when the weak spot shatters!
      const socketMesh = new THREE.Mesh(
        socketGeo,
        new THREE.MeshLambertMaterial({ color: 0x1b1429 })
      );
      socketMesh.position.copy(spec.pos).add(new THREE.Vector3(0, 0, -0.35));
      socketMesh.visible = false;
      torsoGroup.add(socketMesh);

      const mat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
      const mesh = new THREE.Mesh(wsGeo, mat);
      mesh.position.copy(spec.pos);
      mesh.scale.setScalar(spec.scale);
      torsoGroup.add(mesh);

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.85
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.copy(spec.pos);
      torsoGroup.add(haloMesh);

      weakSpots.push({
        id: spec.id,
        mesh,
        haloMesh,
        socketMesh,
        mat,
        haloMat,
        hp: WEAKSPOT_HP,
        maxHp: WEAKSPOT_HP,
        alive: true,
        baseScale: spec.scale,
        worldPos: new THREE.Vector3()
      });
    }

    // PHASE 3 SPIRAL CRYSTAL LASERS (3 blazing beams sweeping the arena)
    const laserGroup = new THREE.Group();
    laserGroup.position.set(0, 1.25, 0);
    laserGroup.visible = false;
    const beamLen = 28;
    const beamGeo = new THREE.CylinderGeometry(0.32, 0.32, beamLen, 8);
    beamGeo.rotateX(Math.PI / 2);
    const innerBeamGeo = new THREE.CylinderGeometry(0.14, 0.14, beamLen, 6);
    innerBeamGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < 3; i++) {
      const beamMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xe040fb : 0x00e5ff,
        transparent: true,
        opacity: 0.85
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      const core = new THREE.Mesh(
        innerBeamGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      beam.add(core);
      const angle = (i / 3) * Math.PI * 2;
      beam.rotation.y = angle;
      beam.position.set(
        Math.sin(angle) * (beamLen * 0.5),
        0,
        Math.cos(angle) * (beamLen * 0.5)
      );
      laserGroup.add(beam);
    }
    bossGroup.add(laserGroup);

    // HUGE CLEAR FLOATING 3D BOSS HEALTH BAR ABOVE THE TITAN'S GOLDEN CROWN!
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 11.4, 0.45);
    const barW = 7.4;
    const hpBorder = new THREE.Mesh(
      new THREE.PlaneGeometry(barW + 0.36, 0.78),
      new THREE.MeshBasicMaterial({ color: 0x160a28, side: THREE.DoubleSide })
    );
    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(barW + 0.12, 0.56),
      new THREE.MeshBasicMaterial({ color: 0x3b1d5e, side: THREE.DoubleSide })
    );
    hpBg.position.z = 0.02;
    const hpBarFillMat = new THREE.MeshBasicMaterial({
      color: 0xe040fb,
      side: THREE.DoubleSide
    });
    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(barW, 0.46),
      hpBarFillMat
    );
    hpBarFill.position.z = 0.04;
    hpBarGroup.add(hpBorder, hpBg, hpBarFill);
    bossGroup.add(hpBarGroup);

    return {
      bossGroup,
      torsoGroup,
      leftArmPivot,
      rightArmPivot,
      jawMesh,
      crownGroup,
      laserGroup,
      hpBarGroup,
      hpBarFill,
      hpBarFillMat,
      bodyMaterials,
      bodyBaseColors,
      fistGlowMats,
      weakSpots
    };
  }

  private spawnArenaSupplies(): void {
    const offsets = [
      { x: -10, z: 6, kind: 'shells' as const, amt: 35 },
      { x: 10, z: 6, kind: 'shells' as const, amt: 35 },
      { x: -7, z: 12, kind: 'grenade' as const, amt: 2 },
      { x: 7, z: 12, kind: 'medkit' as const, amt: 35 }
    ];
    for (const s of offsets) {
      this.weaponSystem.spawnLootDrop(
        new THREE.Vector3(this.arenaCenter.x + s.x, this.arenaCenter.y + 0.3, this.arenaCenter.z + s.z),
        s.kind,
        undefined,
        s.amt
      );
    }
  }

  public startBossFight(arenaCenter: THREE.Vector3, arenaRadius = 24): void {
    this.clearHazards();
    this.arenaCenter.copy(arenaCenter);
    this.arenaRadius = arenaRadius;
    this.bossPos.set(
      arenaCenter.x,
      arenaCenter.y,
      arenaCenter.z - 10
    );

    this.active = true;
    this.defeated = false;
    this.hp = BOSS_MAX_HP;
    this.maxHp = BOSS_MAX_HP;
    this.phase = 1;
    this.action = 'roar';
    this.actionTimer = 1.4;
    this.summonCooldown = 8.0;
    this.supplyRespawnTimer = 16.0;
    this.spawnedPhase3Gatling = false;
    this.fireworksBurstsLeft = 0;

    for (const ws of this.weakSpots) {
      ws.hp = WEAKSPOT_HP;
      ws.alive = true;
      ws.mesh.visible = true;
      ws.haloMesh.visible = true;
      ws.socketMesh.visible = false;
      ws.mesh.scale.setScalar(ws.baseScale);
      ws.mat.color.setHex(0x00e5ff);
    }

    this.hpBarFill.scale.x = 1;
    this.hpBarFill.position.x = 0;
    this.hpBarFillMat.color.setHex(0xe040fb);

    this.bossGroup.position.copy(this.bossPos);
    this.bossGroup.rotation.set(0, 0, 0); // Immediately face +Z toward the player!
    this.bossGroup.scale.setScalar(1);
    this.bossGroup.visible = true;
    this.laserGroup.visible = false;

    // Immediately drop generous ammo, grenades & health supplies around the Boss Arena!
    this.spawnArenaSupplies();

    this.callbacks.onBossRoar?.(1);
    this.callbacks.onNotify?.(
      'THE CRYSTAL TITAN AWAKENS! SHOOT THE 3 GLOWING CRYSTAL WEAK SPOTS!',
      'warn'
    );
    this.vfx.spawnShockwave(this.bossPos, 0xe040fb, 15, 0.9);
  }

  public stopBossFight(): void {
    this.active = false;
    this.bossGroup.visible = false;
    this.laserGroup.visible = false;
    this.clearHazards();
  }

  public getStatus(): BossStatus {
    return {
      active: this.active,
      hp: Math.max(0, Math.round(this.hp)),
      maxHp: this.maxHp,
      phase: this.phase,
      defeated: this.defeated
    };
  }

  public handlePlayerDefeat(playerState: PlayerState): number {
    this.weaponSystem.onPlayerKnockedOut(playerState, this.arenaCenter);
    const respawnLevel = playerState.hardcoreNoCheckpoints
      ? 1
      : playerState.checkpointLevel > 0
      ? playerState.checkpointLevel
      : 1;

    this.stopBossFight();
    this.callbacks.onNotify?.(
      playerState.hardcoreNoCheckpoints
        ? 'DEFEATED BY CRYSTAL TITAN! HARDCORE MODE — RESTARTING AT LEVEL 1!'
        : `DEFEATED BY CRYSTAL TITAN! RESPAWNING AT LEVEL ${respawnLevel}!`,
      'warn'
    );
    this.callbacks.onBossDefeat?.(playerState, respawnLevel);
    return respawnLevel;
  }

  private applyBossDamage(
    damage: number,
    hitPos: THREE.Vector3,
    isCrit: boolean,
    playerState: PlayerState
  ): void {
    if (!this.active || this.defeated) return;
    this.hp = Math.max(0, this.hp - damage);
    this.hitFlashTimer = 0.1;
    for (const mat of this.bodyMaterials) {
      mat.color.setHex(0xffffff);
    }

    if (isCrit) {
      this.vfx.spawnCrystalShatter(hitPos, 0xffd54f);
      this.vfx.spawnComicPop(hitPos, `CRIT! -${Math.round(damage)}`, '#ffd54f', 1.2);
    } else {
      this.vfx.spawnHitSparks(hitPos, 0xe040fb, 6);
      this.vfx.spawnStuffingPuffs(hitPos, 4, 0x9c27b0);
    }

    const ratio = this.hp / this.maxHp;
    this.hpBarFill.scale.x = Math.max(0.005, ratio);
    this.hpBarFill.position.x = -(1 - ratio) * 3.7;
    if (ratio > 0.66) {
      this.hpBarFillMat.color.setHex(0xe040fb);
    } else if (ratio > 0.33) {
      this.hpBarFillMat.color.setHex(0xff9100);
    } else {
      this.hpBarFillMat.color.setHex(0xff1744);
    }

    if (this.phase === 1 && ratio <= 0.66 && this.hp > 0) {
      this.enterPhase2();
    } else if (this.phase === 2 && ratio <= 0.33 && this.hp > 0) {
      this.enterPhase3();
    }

    if (this.hp <= 0) {
      this.triggerVictory(playerState);
    }
  }

  private enterPhase2(): void {
    this.phase = 2;
    this.action = 'roar';
    this.actionTimer = 1.8;
    this.laserGroup.visible = false;
    this.callbacks.onBossRoar?.(2);
    this.callbacks.onNotify?.(
      'PHASE 2 (66% HP): CRYSTAL METEOR BARRAGE! WATCH THE RED RINGS!',
      'warn'
    );
    this.vfx.spawnShockwave(this.bossPos, 0xff5252, 17, 0.88);
    this.vfx.spawnComicPop(
      this.bossPos.clone().add(new THREE.Vector3(0, 10.5, 0)),
      'PHASE 2: METEOR RAGE!',
      '#ffeb3b',
      1.55
    );
  }

  private enterPhase3(): void {
    this.phase = 3;
    this.action = 'roar';
    this.actionTimer = 2.0;
    this.callbacks.onBossRoar?.(3);
    this.callbacks.onNotify?.(
      'PHASE 3 (33% HP): ENRAGED TITAN! GOLDEN GATLING DROPPED IN THE ARENA!',
      'good'
    );
    this.vfx.spawnShockwave(this.bossPos, 0xffd54f, 19, 0.92);
    this.vfx.spawnComicPop(
      this.bossPos.clone().add(new THREE.Vector3(0, 10.5, 0)),
      'PHASE 3: FINAL RAGE!',
      '#ffd54f',
      1.65
    );

    if (!this.spawnedPhase3Gatling) {
      this.spawnedPhase3Gatling = true;
      const dropPos = this.arenaCenter.clone().add(new THREE.Vector3(0, 0.5, 8));
      this.weaponSystem.spawnLootDrop(dropPos, 'weapon', 'monk_gatling');
      this.vfx.spawnFireworks(dropPos, 3);
      this.vfx.spawnComicPop(
        dropPos.clone().add(new THREE.Vector3(0, 2.3, 0)),
        'GOLDEN GATLING!',
        '#ffd54f',
        1.4
      );
    }
  }

  private triggerVictory(playerState: PlayerState): void {
    this.active = false;
    this.defeated = true;
    this.laserGroup.visible = false;
    this.clearHazards();

    const explosionCenter = this.bossPos.clone().add(new THREE.Vector3(0, 4.8, 0));
    this.vfx.spawnExplosion(explosionCenter, 12, 0xffd54f);
    this.vfx.spawnKOBurst(explosionCenter, 0xffd54f);
    this.vfx.spawnCrystalShatter(explosionCenter, 0x00e5ff);
    this.vfx.spawnFireworks(this.arenaCenter, 10);
    this.bossGroup.visible = false;

    this.fireworksTimer = 0.55;
    this.fireworksBurstsLeft = 8;

    playerState.crystals += 500;
    if (!playerState.unlockedSkins.includes('golden_crown')) {
      playerState.unlockedSkins.push('golden_crown');
    }
    playerState.activeSkin = 'golden_crown';
    playerState.kills += 1;
    playerState.totalKills += 1;

    this.vfx.spawnComicPop(
      this.arenaCenter.clone().add(new THREE.Vector3(0, 4.5, 0)),
      'TITAN DEFEATED!',
      '#ffd54f',
      1.7
    );
    this.vfx.spawnPopup(
      this.arenaCenter.clone().add(new THREE.Vector3(0, 3.0, 0)),
      '+500 CRYSTALS & GOLDEN CROWN SKIN!',
      '#00e5ff',
      1.45
    );
    this.callbacks.onNotify?.(
      'CRYSTAL TITAN DEFEATED! +500 CRYSTALS & GOLDEN CROWN MONK SKIN UNLOCKED!',
      'good'
    );
    this.callbacks.onBossVictory?.(playerState);
  }

  private spawnSlamShockwave(): void {
    const slamPos = this.bossPos.clone();
    slamPos.y = this.arenaCenter.y + 0.3;

    // Blazing double-layer shockwave ring (unmistakable & super readable to jump over!)
    const group = new THREE.Group();
    group.position.copy(slamPos);

    const outerGeo = new THREE.TorusGeometry(1, 0.34, 8, 40);
    outerGeo.rotateX(Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      color: this.phase === 3 ? 0xff1744 : 0xe040fb,
      transparent: true,
      opacity: 0.96
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);

    const innerGeo = new THREE.TorusGeometry(0.96, 0.14, 8, 40);
    innerGeo.rotateX(Math.PI / 2);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffeb3b,
      transparent: true,
      opacity: 1
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    innerMesh.position.y = 0.12;

    group.add(outerMesh, innerMesh);
    group.scale.set(1.6, 1.35, 1.6);
    this.root.add(group);

    this.shockwaves.push({
      group,
      outerMat,
      innerMat,
      origin: slamPos,
      radius: 1.6,
      maxRadius: this.arenaRadius + 7,
      speed: this.phase === 3 ? 14.5 : 11.5,
      hitPlayer: false
    });

    this.callbacks.onBossSlam?.(slamPos);
    this.vfx.spawnHitSparks(slamPos, 0xffd54f, 20);
    this.vfx.spawnStuffingPuffs(slamPos, 8, 0xea80fc);
  }

  private spawnMeteorBarrage(playerPos: THREE.Vector3): void {
    const count = this.phase === 3 ? 7 : 5;
    const ringGeo = new THREE.RingGeometry(1.75, 2.45, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const boulderGeo = new THREE.OctahedronGeometry(1.4, 0);

    for (let i = 0; i < count; i++) {
      let targetPos: THREE.Vector3;
      if (i === 0) {
        targetPos = new THREE.Vector3(playerPos.x, this.arenaCenter.y + 0.08, playerPos.z);
      } else {
        const angle = (i / (count - 1)) * Math.PI * 2 + Math.random() * 0.5;
        const dist = 5 + Math.random() * (this.arenaRadius - 7);
        targetPos = new THREE.Vector3(
          this.arenaCenter.x + Math.cos(angle) * dist,
          this.arenaCenter.y + 0.08,
          this.arenaCenter.z + Math.sin(angle) * dist
        );
      }

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xff1744,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.copy(targetPos);
      this.root.add(ringMesh);

      const boulderMat = new THREE.MeshLambertMaterial({
        color: 0x00e5ff,
        emissive: 0x6a1b9a,
        emissiveIntensity: 0.75
      });
      const boulderMesh = new THREE.Mesh(boulderGeo, boulderMat);
      boulderMesh.position.set(targetPos.x, targetPos.y + 26, targetPos.z);
      boulderMesh.visible = false;
      this.root.add(boulderMesh);

      this.meteors.push({
        ringMesh,
        ringMat,
        boulderMesh,
        targetPos,
        timer: 0,
        warningDuration: 1.25 + i * 0.12,
        fallDuration: 0.42,
        impacted: false,
        radius: 2.5
      });
    }
  }

  public getDamageTargets(playerState: PlayerState): DamageTarget[] {
    if (!this.active || this.defeated) return [];
    const targets: DamageTarget[] = [];

    this.bossGroup.updateMatrixWorld(true);
    for (const ws of this.weakSpots) {
      if (!ws.alive) continue;
      ws.mesh.getWorldPosition(ws.worldPos);
      targets.push({
        id: ws.id,
        kind: 'boss_weakspot',
        team: 'boss',
        position: ws.worldPos.clone(),
        radius: 1.25,
        hp: ws.hp,
        maxHp: ws.maxHp,
        alive: ws.alive,
        onHit: (
          damage: number,
          hitPos: THREE.Vector3,
          _source: ProjectileOwner | 'explosion'
        ) => {
          if (!ws.alive || !this.active) return;
          const critDmg = Math.round(damage * 2.5);
          ws.hp -= critDmg;
          ws.mat.color.setHex(0xffffff);
          this.applyBossDamage(critDmg, hitPos, true, playerState);

          if (ws.hp <= 0 && ws.alive) {
            // SPECTACULAR WEAKSPOT SHATTER EXPLOSION!
            ws.alive = false;
            ws.mesh.visible = false;
            ws.haloMesh.visible = false;
            ws.socketMesh.visible = true;

            this.vfx.spawnExplosion(ws.worldPos, 5.5, 0x00e5ff);
            this.vfx.spawnCrystalShatter(ws.worldPos, 0x00e5ff);
            this.vfx.spawnCrystalShatter(ws.worldPos, 0xffd54f);
            this.vfx.spawnShockwave(ws.worldPos, 0xffd54f, 8.5, 0.55);
            this.vfx.spawnComicPop(
              ws.worldPos.clone().add(new THREE.Vector3(0, 1.4, 0)),
              'SHATTERED! -120!',
              '#00e5ff',
              1.45
            );
            this.callbacks.onNotify?.(
              'CRYSTAL WEAK SPOT SHATTERED! TITAN STAGGERED!',
              'good'
            );

            this.action = 'stagger';
            this.actionTimer = 1.6;
            this.laserGroup.visible = false;
            this.applyBossDamage(120, ws.worldPos, true, playerState);
          }
        }
      });
    }

    targets.push({
      id: 'boss_titan_body',
      kind: 'boss',
      team: 'boss',
      position: this.bossPos.clone().add(new THREE.Vector3(0, 4.75, 0)),
      radius: 3.2,
      hp: this.hp,
      maxHp: this.maxHp,
      alive: this.active && !this.defeated,
      onHit: (damage: number, hitPos: THREE.Vector3) => {
        this.applyBossDamage(damage, hitPos, false, playerState);
      }
    });

    targets.push({
      id: 'boss_titan_head',
      kind: 'boss',
      team: 'boss',
      position: this.bossPos.clone().add(new THREE.Vector3(0, 7.45, 0.45)),
      radius: 1.95,
      hp: this.hp,
      maxHp: this.maxHp,
      alive: this.active && !this.defeated,
      onHit: (damage: number, hitPos: THREE.Vector3) => {
        this.applyBossDamage(Math.round(damage * 1.35), hitPos, false, playerState);
      }
    });

    return targets;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerState: PlayerState
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    this.animTime += clampedDt;

    // Epic multi-burst victory fireworks!
    if (this.defeated && this.fireworksBurstsLeft > 0) {
      this.fireworksTimer -= clampedDt;
      if (this.fireworksTimer <= 0) {
        this.fireworksTimer = 0.65;
        this.fireworksBurstsLeft--;
        this.vfx.spawnFireworks(this.arenaCenter, 5);
      }
    }

    if (!this.active || this.defeated) return;

    if (playerState.hp <= 0) {
      this.handlePlayerDefeat(playerState);
      return;
    }

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= clampedDt;
      if (this.hitFlashTimer <= 0) {
        for (let i = 0; i < this.bodyMaterials.length; i++) {
          this.bodyMaterials[i].color.setHex(this.bodyBaseColors[i]);
        }
      }
    }

    // Pulse the 3 glowing crystal weak spots & rotating target halos!
    for (let i = 0; i < this.weakSpots.length; i++) {
      const ws = this.weakSpots[i];
      if (!ws.alive) continue;
      const pulse = 1 + Math.sin(this.animTime * 6.5 + i * 2) * 0.18;
      ws.mesh.scale.setScalar(ws.baseScale * pulse);
      ws.mesh.rotation.y += clampedDt * 2.6;
      ws.haloMesh.rotation.z += clampedDt * 3.0;
      ws.haloMesh.scale.setScalar(1 + Math.sin(this.animTime * 8 + i) * 0.12);
      ws.mat.color.setHex(
        Math.sin(this.animTime * 8 + i) > 0 ? 0x00e5ff : 0xffd54f
      );
      ws.haloMat.color.setHex(
        Math.sin(this.animTime * 8 + i) > 0 ? 0xffd54f : 0x00e5ff
      );
    }

    // Fist gauntlet glow: dramatic molten flare during slam windup!
    const fistGlowColor =
      this.action === 'slam_windup'
        ? Math.sin(this.animTime * 28) > 0
          ? 0xffeb3b
          : 0xff3d00
        : this.phase === 3
        ? 0xff1744
        : 0xe040fb;
    for (const fm of this.fistGlowMats) {
      fm.color.setHex(fistGlowColor);
    }

    if (this.action !== 'laser_spin') {
      const dx = playerPos.x - this.bossPos.x;
      const dz = playerPos.z - this.bossPos.z;
      const targetYaw = Math.atan2(dx, dz);
      this.bossGroup.rotation.y +=
        (targetYaw - this.bossGroup.rotation.y) * Math.min(1, clampedDt * 3.5);
    }

    this.torsoGroup.position.y = Math.sin(this.animTime * 2.4) * 0.28;
    this.crownGroup.rotation.y = Math.sin(this.animTime * 1.4) * 0.1;
    this.hpBarGroup.lookAt(playerPos.x, this.bossPos.y + 11.4, playerPos.z);

    // Periodically spawn fresh shells & health on the Boss Arena floor so Nolan never runs dry!
    this.supplyRespawnTimer -= clampedDt;
    if (this.supplyRespawnTimer <= 0) {
      this.supplyRespawnTimer = 16.0;
      if (this.weaponSystem.getLootInteractables().length < 3) {
        const side = Math.random() < 0.5 ? -9 : 9;
        this.weaponSystem.spawnLootDrop(
          new THREE.Vector3(this.arenaCenter.x + side, this.arenaCenter.y + 0.3, this.arenaCenter.z + 7),
          'shells',
          undefined,
          35
        );
        this.weaponSystem.spawnLootDrop(
          new THREE.Vector3(this.arenaCenter.x - side, this.arenaCenter.y + 0.3, this.arenaCenter.z + 10),
          playerState.hp < 75 ? 'medkit' : 'crystals',
          undefined,
          35
        );
      }
    }

    this.summonCooldown -= clampedDt;
    if (this.summonCooldown <= 0 && this.action === 'idle') {
      this.summonCooldown = this.phase === 3 ? 13 : 11;
      const m1 = this.arenaCenter.clone().add(new THREE.Vector3(-9, 0.2, 4));
      const m2 = this.arenaCenter.clone().add(new THREE.Vector3(9, 0.2, 4));
      this.callbacks.onSummonMinions?.([m1, m2]);
      this.callbacks.onNotify?.('CRYSTAL TITAN SUMMONED PLUSH-ZOMBIE MINIONS!', 'info');
    }

    // Boss State Machine
    this.actionTimer -= clampedDt;

    if (this.action === 'idle') {
      this.leftArmPivot.rotation.x = Math.sin(this.animTime * 2.5) * 0.18;
      this.rightArmPivot.rotation.x = -Math.sin(this.animTime * 2.5) * 0.18;
      this.jawMesh.position.y = 6.22;

      if (this.actionTimer <= 0) {
        const roll = Math.random();
        if (this.phase === 3 && roll < 0.38) {
          this.action = 'laser_spin';
          this.actionTimer = 4.5;
          this.laserAngle = this.bossGroup.rotation.y;
          this.laserGroup.visible = true;
          this.callbacks.onBossRoar?.(3);
          this.callbacks.onNotify?.('SPIRAL CRYSTAL LASERS! JUMP OR STRAFE AROUND!', 'warn');
        } else if (this.phase >= 2 && roll < 0.72) {
          this.action = 'meteor_cast';
          this.actionTimer = 1.6;
          this.spawnMeteorBarrage(playerPos);
        } else {
          this.action = 'slam_windup';
          this.actionTimer = this.phase === 3 ? 0.75 : 1.05;
          this.slamCountRemaining = this.phase === 3 ? 2 : 1;
        }
      }
    } else if (this.action === 'roar') {
      const pound = Math.sin(this.animTime * 18);
      this.leftArmPivot.rotation.x = -1.2 + pound * 0.48;
      this.rightArmPivot.rotation.x = -1.2 - pound * 0.48;
      this.jawMesh.position.y = 5.82 + Math.sin(this.animTime * 24) * 0.14;
      if (this.actionTimer <= 0) {
        this.action = 'idle';
        this.actionTimer = 0.8;
      }
    } else if (this.action === 'stagger') {
      this.torsoGroup.rotation.z = Math.sin(this.animTime * 14) * 0.16;
      this.leftArmPivot.rotation.x = 0.42;
      this.rightArmPivot.rotation.x = 0.42;
      if (this.actionTimer <= 0) {
        this.torsoGroup.rotation.z = 0;
        this.action = 'idle';
        this.actionTimer = 0.9;
      }
    } else if (this.action === 'slam_windup') {
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.leftArmPivot.rotation.x,
        -2.55,
        clampedDt * 6.5
      );
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.rightArmPivot.rotation.x,
        -2.55,
        clampedDt * 6.5
      );
      if (this.actionTimer <= 0) {
        this.leftArmPivot.rotation.x = 0.38;
        this.rightArmPivot.rotation.x = 0.38;
        this.spawnSlamShockwave();
        this.slamCountRemaining--;
        if (this.slamCountRemaining > 0) {
          this.action = 'slam_windup';
          this.actionTimer = 0.65;
        } else {
          this.action = 'slam_recover';
          this.actionTimer = this.phase === 3 ? 0.7 : 1.1;
        }
      }
    } else if (this.action === 'slam_recover') {
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.leftArmPivot.rotation.x,
        0,
        clampedDt * 4
      );
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
        this.rightArmPivot.rotation.x,
        0,
        clampedDt * 4
      );
      if (this.actionTimer <= 0) {
        this.action = 'idle';
        this.actionTimer = this.phase === 3 ? 0.75 : 1.25;
      }
    } else if (this.action === 'meteor_cast') {
      this.leftArmPivot.rotation.x = -2.25 + Math.sin(this.animTime * 10) * 0.22;
      this.rightArmPivot.rotation.x = -2.25 - Math.sin(this.animTime * 10) * 0.22;
      if (this.actionTimer <= 0) {
        this.action = 'idle';
        this.actionTimer = 1.4;
      }
    } else if (this.action === 'laser_spin') {
      this.laserAngle += clampedDt * 0.85;
      this.laserGroup.rotation.y = this.laserAngle;
      this.leftArmPivot.rotation.x = -1.4;
      this.rightArmPivot.rotation.x = -1.4;

      if (this.laserHitCooldown > 0) {
        this.laserHitCooldown -= clampedDt;
      }

      if (this.laserHitCooldown <= 0) {
        const relX = playerPos.x - this.bossPos.x;
        const relZ = playerPos.z - this.bossPos.z;
        const relY = playerPos.y - (this.bossPos.y + 1.25);
        const distXZ = Math.hypot(relX, relZ);

        if (distXZ < 27 && Math.abs(relY) < 1.15) {
          const playerAngle = Math.atan2(relX, relZ);
          for (let i = 0; i < 3; i++) {
            const beamWorldAngle =
              this.bossGroup.rotation.y + this.laserAngle + (i / 3) * Math.PI * 2;
            const diff = Math.abs(
              Math.atan2(
                Math.sin(playerAngle - beamWorldAngle),
                Math.cos(playerAngle - beamWorldAngle)
              )
            );
            const perpDist = Math.sin(diff) * distXZ;
            if (diff < Math.PI * 0.45 && perpDist < 0.95) {
              this.laserHitCooldown = 0.65;
              this.callbacks.onPlayerDamage?.(16, this.bossPos.clone());
              this.vfx.spawnHitSparks(playerPos, 0xe040fb, 8);
              break;
            }
          }
        }
      }

      if (this.actionTimer <= 0) {
        this.laserGroup.visible = false;
        this.action = 'idle';
        this.actionTimer = 1.1;
      }
    }

    // Update blazing double-layer Fist-Slam Shockwave Rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += sw.speed * clampedDt;
      sw.group.scale.set(sw.radius, 1.35, sw.radius);
      const lifeRatio = 1 - sw.radius / sw.maxRadius;
      sw.outerMat.opacity = Math.max(0, lifeRatio * 0.96);
      sw.innerMat.opacity = Math.max(0, lifeRatio);

      if (!sw.hitPlayer) {
        const distXZ = Math.hypot(
          playerPos.x - sw.origin.x,
          playerPos.z - sw.origin.z
        );
        const playerFootHeight = playerPos.y - this.arenaCenter.y;
        if (Math.abs(distXZ - sw.radius) < 1.2 && playerFootHeight < 1.45) {
          sw.hitPlayer = true;
          const pushDir = this.tmpVec
            .set(playerPos.x - sw.origin.x, 0, playerPos.z - sw.origin.z)
            .normalize();
          const knock = pushDir.clone().multiplyScalar(8.5);
          knock.y = 5.8;
          this.callbacks.onPlayerDamage?.(18, sw.origin.clone(), knock);
          this.vfx.spawnHitSparks(playerPos, 0xffd54f, 10);
        }
      }

      if (sw.radius >= sw.maxRadius) {
        this.root.remove(sw.group);
        sw.outerMat.dispose();
        sw.innerMat.dispose();
        this.shockwaves.splice(i, 1);
      }
    }

    // Update Crystal Meteors
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.timer += clampedDt;

      if (m.timer < m.warningDuration) {
        const pulse = 0.85 + Math.sin(m.timer * 18) * 0.18;
        m.ringMesh.scale.setScalar(pulse);
      } else if (m.timer < m.warningDuration + m.fallDuration) {
        const fallT = (m.timer - m.warningDuration) / m.fallDuration;
        m.boulderMesh.visible = true;
        m.boulderMesh.position.y = THREE.MathUtils.lerp(
          m.targetPos.y + 26,
          m.targetPos.y + 0.9,
          fallT * fallT
        );
        m.boulderMesh.rotation.x += clampedDt * 8;
        m.boulderMesh.rotation.z += clampedDt * 6;
      } else if (!m.impacted) {
        m.impacted = true;
        this.vfx.spawnCrystalShatter(m.targetPos, 0x00e5ff);
        this.vfx.spawnExplosion(m.targetPos, m.radius * 1.25, 0xe040fb);

        const dist = Math.hypot(
          playerPos.x - m.targetPos.x,
          playerPos.z - m.targetPos.z
        );
        if (dist <= m.radius + 0.8 && Math.abs(playerPos.y - m.targetPos.y) < 3.2) {
          this.callbacks.onPlayerDamage?.(22, m.targetPos.clone());
        }

        this.root.remove(m.ringMesh);
        this.root.remove(m.boulderMesh);
        m.ringMat.dispose();
        (m.boulderMesh.material as THREE.Material).dispose();
        this.meteors.splice(i, 1);
      }
    }
  }

  public clearHazards(): void {
    for (const sw of this.shockwaves) {
      this.root.remove(sw.group);
      sw.outerMat.dispose();
      sw.innerMat.dispose();
    }
    this.shockwaves.length = 0;

    for (const m of this.meteors) {
      this.root.remove(m.ringMesh);
      this.root.remove(m.boulderMesh);
      m.ringMat.dispose();
      (m.boulderMesh.material as THREE.Material).dispose();
    }
    this.meteors.length = 0;
  }

  public dispose(): void {
    this.stopBossFight();
    this.scene.remove(this.root);
  }
}
