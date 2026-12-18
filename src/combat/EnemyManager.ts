import * as THREE from 'three';
import type {
  ColliderBox,
  DamageTarget,
  EnemyEntity,
  EnemyKind,
  GameMode,
  PlayerState,
  ProjectileOwner,
  WeaponId
} from '../types';
import { Throwables } from './Throwables';
import { VFXSystem } from './VFXSystem';
import { buildWeaponMesh, WeaponSystem } from './WeaponSystem';

export interface EnemyManagerCallbacks {
  onPlayerDamage?: (amount: number, sourcePos: THREE.Vector3) => void;
  onZombieKO?: (enemy: EnemyEntity) => void;
  onZombieGroan?: (pos: THREE.Vector3) => void;
  onCheckpointReached?: (level: 33 | 50 | 90) => void;
  onBossPortalUnlocked?: () => void;
  onWaveCleared?: (waveNumber: number, mode: GameMode) => void;
  onNotify?: (msg: string, tone?: 'info' | 'good' | 'warn') => void;
}

interface InternalZombie {
  entity: EnemyEntity;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  bodyGroup: THREE.Object3D;
  questionSprite: THREE.Sprite;
  hpBarFill: THREE.Mesh;
  hpBarFillMat: THREE.MeshBasicMaterial;
  hpBarGroup: THREE.Group;
  primaryColor: number;
  baseScale: number;
  hopPhase: number;
  attackCooldown: number;
  hitFlashTimer: number;
  hitStaggerTimer: number;
  wanderAngle: number;
  wanderTimer: number;
  groanTimer: number;
  flashMaterials: THREE.MeshLambertMaterial[];
  baseColors: number[];
  // Hilarious spin-launch ragdoll KO state!
  ragdoll: boolean;
  ragdollTimer: number;
  ragdollRotVel: THREE.Vector3;
  ragdollPuffAccum: number;
  pendingLootPlayerHp: number;
}

const GRAVITY = 22;
const RAGDOLL_DURATION = 0.65;
const CHECKPOINT_LEVELS: Array<33 | 50 | 90> = [33, 50, 90];
const HP_BAR_INNER_WIDTH = 1.1;

function createQuestionTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.font = '900 92px "Fredoka", "Arial Rounded MT Bold", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#1b1429';
  ctx.strokeText('?', 64, 68);
  ctx.fillStyle = '#80deea';
  ctx.fillText('?', 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

export class EnemyManager {
  private scene: THREE.Scene;
  private vfx: VFXSystem;
  private weaponSystem: WeaponSystem;
  private throwables: Throwables;
  private callbacks: EnemyManagerCallbacks;
  private root: THREE.Group;

  private zombies: InternalZombie[] = [];
  private nextId = 1;
  private mode: GameMode = 'hub';
  private waveNumber = 0;
  private waveDelayTimer = 0;
  private recycleCheckTimer = 0;
  private customSpawnPoints: THREE.Vector3[] = [];
  private questionTex: THREE.CanvasTexture;

  private tmpVec = new THREE.Vector3();
  private tmpVec2 = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    vfx: VFXSystem,
    weaponSystem: WeaponSystem,
    throwables: Throwables,
    callbacks: EnemyManagerCallbacks = {}
  ) {
    this.scene = scene;
    this.vfx = vfx;
    this.weaponSystem = weaponSystem;
    this.throwables = throwables;
    this.callbacks = callbacks;

    this.root = new THREE.Group();
    this.root.name = 'EnemyManagerRoot';
    this.scene.add(this.root);

    this.questionTex = createQuestionTexture();
  }

  public setSpawnPoints(points: THREE.Vector3[]): void {
    this.customSpawnPoints = points.map((p) => p.clone());
  }

  public getWaveNumber(): number {
    return this.waveNumber;
  }

  public getAliveCount(): number {
    let count = 0;
    for (const z of this.zombies) {
      if (z.entity.alive) count++;
    }
    return count;
  }

  public getEnemies(): EnemyEntity[] {
    return this.zombies.filter((z) => z.entity.alive).map((z) => z.entity);
  }

  public setMode(
    mode: GameMode,
    playerState: PlayerState,
    spawnPoints?: THREE.Vector3[]
  ): void {
    this.clear();
    this.mode = mode;
    this.recycleCheckTimer = 0;
    if (spawnPoints && spawnPoints.length > 0) {
      this.setSpawnPoints(spawnPoints);
    }

    if (mode === 'adventure') {
      this.waveNumber = Math.max(1, Math.floor((playerState.level - 1) / 10) + 1);
      this.waveDelayTimer = 0.65;
    } else if (mode === 'zombies') {
      this.waveNumber = 1;
      this.waveDelayTimer = 0.85;
    } else {
      this.waveNumber = 0;
      this.waveDelayTimer = 0;
    }
  }

  public advanceAdventureLevel(
    playerState: PlayerState,
    delta: number,
    popupPos?: THREE.Vector3
  ): void {
    const prevLevel = playerState.level;
    const nextLevel = Math.min(100, prevLevel + delta);
    if (nextLevel <= prevLevel) return;
    playerState.level = nextLevel;

    if (popupPos) {
      this.vfx.spawnPopup(
        popupPos.clone().add(new THREE.Vector3(0, 2.0, 0)),
        `LEVEL ${nextLevel}!`,
        '#76ff03',
        1.25
      );
    }

    for (const cp of CHECKPOINT_LEVELS) {
      if (prevLevel < cp && nextLevel >= cp) {
        // Refill generous shells at every checkpoint!
        this.weaponSystem.refillCheckpointAmmo(playerState, 40);

        if (playerState.hardcoreNoCheckpoints) {
          this.callbacks.onNotify?.(
            `Level ${cp} reached! +40 Shells (HARDCORE — No Checkpoint Saved!)`,
            'warn'
          );
        } else {
          playerState.checkpointLevel = cp;
          const cpLabel =
            cp === 50
              ? 'HALFWAY CHECKPOINT SAVED (LV 50)! +40 SHELLS'
              : `CHECKPOINT SAVED (LV ${cp})! +40 SHELLS`;
          this.callbacks.onCheckpointReached?.(cp);
          this.callbacks.onNotify?.(cpLabel, 'good');
          if (popupPos) {
            this.vfx.spawnCrystalShatter(popupPos, 0xffd54f);
            this.vfx.spawnPopup(
              popupPos.clone().add(new THREE.Vector3(0, 2.6, 0)),
              cpLabel,
              '#ffd54f',
              1.3
            );
          }
        }
      }
    }

    if (prevLevel < 100 && nextLevel >= 100) {
      playerState.bossUnlocked = true;
      this.callbacks.onBossPortalUnlocked?.();
      this.callbacks.onNotify?.(
        'LEVEL 100! SECRET BOSS PORTAL UNLOCKED — FACE THE CRYSTAL TITAN!',
        'good'
      );
      if (popupPos) {
        this.vfx.spawnFireworks(popupPos, 4);
        this.vfx.spawnPopup(
          popupPos.clone().add(new THREE.Vector3(0, 3.0, 0)),
          'BOSS PORTAL UNLOCKED!',
          '#e040fb',
          1.4
        );
      }
    }
  }

  private pickBruteWeapon(wave: number): WeaponId {
    if (wave >= 6) return 'plasma_launcher';
    if (wave >= 3) return 'crystal_rifle';
    return 'banana_shotgun';
  }

  private buildPlushZombieMesh(
    kind: 'shambler' | 'runner' | 'brute',
    carryingWeapon?: WeaponId
  ): {
    root: THREE.Group;
    bodyGroup: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    questionSprite: THREE.Sprite;
    hpBarFill: THREE.Mesh;
    hpBarFillMat: THREE.MeshBasicMaterial;
    hpBarGroup: THREE.Group;
    primaryColor: number;
    baseScale: number;
    flashMaterials: THREE.MeshLambertMaterial[];
    baseColors: number[];
  } {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const baseScale = kind === 'brute' ? 1.46 : kind === 'runner' ? 0.94 : 1.08;
    bodyGroup.scale.setScalar(baseScale);

    const primaryColor =
      kind === 'shambler'
        ? 0x76ff03
        : kind === 'runner'
        ? 0x9c27b0
        : 0x558b2f;
    const bellyColor =
      kind === 'shambler'
        ? 0xdcedc8
        : kind === 'runner'
        ? 0xea80fc
        : 0xff8f00; // chunky orange armor vest!
    const eyeColor =
      kind === 'shambler'
        ? 0xffeb3b
        : kind === 'runner'
        ? 0x00e5ff
        : 0xff5252;

    const flashMaterials: THREE.MeshLambertMaterial[] = [];
    const baseColors: number[] = [];

    const furMat = new THREE.MeshLambertMaterial({ color: primaryColor });
    const bellyMat = new THREE.MeshLambertMaterial({ color: bellyColor });
    flashMaterials.push(furMat, bellyMat);
    baseColors.push(primaryColor, bellyColor);

    const stitchMat = new THREE.MeshBasicMaterial({ color: 0x1b1429 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: eyeColor });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1b1429 });
    const toothMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    // Chunky legless plushie-sack torso
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.43, 0.44, 6, 12),
      furMat
    );
    torso.position.y = 0.68;
    bodyGroup.add(torso);

    // Belly patch or armored orange vest
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), bellyMat);
    belly.scale.set(0.96, 1.06, 0.56);
    belly.position.set(0, 0.66, 0.25);
    bodyGroup.add(belly);

    // Cartoon cross-stitches across plush belly
    for (let i = -1; i <= 1; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.03), stitchMat);
      st.position.set(i * 0.14, 0.54 + Math.abs(i) * 0.04, 0.44);
      st.rotation.z = i * 0.4;
      bodyGroup.add(st);
    }

    // Big goofy plushie head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), furMat);
    head.position.set(0, 1.34, 0.04);
    bodyGroup.add(head);

    // Cute stitched plushie ears
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), furMat);
      ear.position.set(side * 0.41, 1.4, 0);
      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.085, 6, 6), bellyMat);
      innerEar.position.set(side * 0.41, 1.4, 0.08);
      bodyGroup.add(ear, innerEar);
    }

    if (kind === 'shambler') {
      const patch = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.12, 0.04),
        new THREE.MeshLambertMaterial({ color: 0xffcc80 })
      );
      patch.position.set(0.14, 1.56, 0.36);
      patch.rotation.z = -0.25;
      bodyGroup.add(patch);
    } else if (kind === 'runner') {
      const spikeMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
      for (let i = 0; i < 4; i++) {
        const spike = new THREE.Mesh(
          new THREE.ConeGeometry(0.11 - i * 0.012, 0.38 - i * 0.03, 5),
          spikeMat
        );
        spike.position.set(0, 1.78 - i * 0.07, 0.18 - i * 0.16);
        spike.rotation.x = -0.28 * i;
        bodyGroup.add(spike);
      }
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), spikeMat);
        cheek.position.set(side * 0.28, 1.24, 0.33);
        bodyGroup.add(cheek);
      }
    } else if (kind === 'brute') {
      const padGeo = new THREE.BoxGeometry(0.32, 0.24, 0.36);
      const padL = new THREE.Mesh(padGeo, bellyMat);
      padL.position.set(-0.52, 0.98, 0);
      const padR = new THREE.Mesh(padGeo, bellyMat);
      padR.position.set(0.52, 0.98, 0);
      bodyGroup.add(padL, padR);

      const steelMat = new THREE.MeshLambertMaterial({ color: 0x455a64 });
      const hornMat = new THREE.MeshLambertMaterial({ color: 0xfff8e1 });
      const helmetDome = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
        steelMat
      );
      helmetDome.position.set(0, 1.38, 0.04);
      bodyGroup.add(helmetDome);

      const helmetRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.045, 6, 16),
        bellyMat
      );
      helmetRim.rotation.x = Math.PI / 2;
      helmetRim.position.set(0, 1.44, 0.04);
      bodyGroup.add(helmetRim);

      for (const side of [-1, 1]) {
        const hornBase = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 7), hornMat);
        hornBase.position.set(side * 0.48, 1.66, 0.06);
        hornBase.rotation.z = -side * 0.72;
        hornBase.rotation.x = 0.2;
        bodyGroup.add(hornBase);
      }
    }

    // Expressive goofy mismatched glowing cartoon button eyes with pupils
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 8), eyeMat);
    eyeL.position.set(-0.15, 1.4, 0.38);
    const pupL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), pupilMat);
    pupL.position.set(-0.14, 1.41, 0.47);

    const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.088, 8, 8), eyeMat);
    eyeR.position.set(0.16, 1.37, 0.39);
    const pupR = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 6), pupilMat);
    pupR.position.set(0.17, 1.36, 0.46);
    bodyGroup.add(eyeL, pupL, eyeR, pupR);

    // Big goofy stitched grin + 2 buck cartoon teeth
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.065, 0.05), stitchMat);
    mouth.position.set(0, 1.18, 0.39);
    mouth.rotation.z = 0.07;
    bodyGroup.add(mouth);

    for (const xOff of [-0.07, 0.06]) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.075, 0.05), toothMat);
      tooth.position.set(xOff, 1.15, 0.41);
      bodyGroup.add(tooth);
    }

    // Articulated flailing stitched zombie plush arms with round paws
    const armGeo = new THREE.CapsuleGeometry(0.125, 0.46, 5, 8);
    armGeo.rotateX(Math.PI / 2);
    const pawGeo = new THREE.SphereGeometry(0.15, 8, 8);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.48, 0.94, 0.1);
    const leftMesh = new THREE.Mesh(armGeo, furMat);
    leftMesh.position.z = 0.28;
    const leftPaw = new THREE.Mesh(pawGeo, bellyMat);
    leftPaw.position.z = 0.56;
    leftArm.add(leftMesh, leftPaw);
    bodyGroup.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.48, 0.94, 0.1);
    const rightMesh = new THREE.Mesh(armGeo, furMat);
    rightMesh.position.z = 0.28;
    const rightPaw = new THREE.Mesh(pawGeo, bellyMat);
    rightPaw.position.z = 0.56;
    rightArm.add(rightMesh, rightPaw);

    if (carryingWeapon) {
      const gun = buildWeaponMesh(carryingWeapon, false);
      gun.position.set(0.02, 0.04, 0.62);
      gun.rotation.y = Math.PI;
      rightArm.add(gun);
    }
    bodyGroup.add(rightArm);

    // Floating "?" indicator for Smoke Bomb confusion
    const qMat = new THREE.SpriteMaterial({
      map: this.questionTex,
      transparent: true,
      depthTest: false
    });
    const questionSprite = new THREE.Sprite(qMat);
    questionSprite.position.set(0, 2.48 * baseScale, 0);
    questionSprite.scale.set(0.78, 0.78, 1);
    questionSprite.visible = false;
    root.add(questionSprite);

    // Crisp ALWAYS-VISIBLE floating 3D Health Bar above every zombie's head (green -> yellow -> red!)
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 2.12 * baseScale, 0);
    const border = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_INNER_WIDTH + 0.12, 0.22),
      new THREE.MeshBasicMaterial({ color: 0x110c1c, side: THREE.DoubleSide })
    );
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_INNER_WIDTH + 0.04, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x312842, side: THREE.DoubleSide })
    );
    bg.position.z = 0.005;
    const hpBarFillMat = new THREE.MeshBasicMaterial({
      color: 0x00e676,
      side: THREE.DoubleSide
    });
    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_INNER_WIDTH, 0.12),
      hpBarFillMat
    );
    hpBarFill.position.z = 0.012;
    hpBarGroup.add(border, bg, hpBarFill);
    hpBarGroup.visible = true; // ALWAYS visible so Nolan sees every single shot chunk HP down!
    root.add(hpBarGroup);

    return {
      root,
      bodyGroup,
      leftArm,
      rightArm,
      questionSprite,
      hpBarFill,
      hpBarFillMat,
      hpBarGroup,
      primaryColor,
      baseScale,
      flashMaterials,
      baseColors
    };
  }

  public spawnZombie(
    kind: 'shambler' | 'runner' | 'brute',
    pos: THREE.Vector3,
    waveScale = 1
  ): EnemyEntity {
    const id = `zombie_${kind}_${this.nextId++}`;
    const carryingWeapon =
      kind === 'brute' ? this.pickBruteWeapon(Math.max(1, this.waveNumber)) : undefined;

    const parts = this.buildPlushZombieMesh(kind, carryingWeapon);
    parts.root.position.copy(pos);
    this.root.add(parts.root);

    // Snappy, punchy HP values (zero bullet sponges!)
    // Shambler: 36 HP (2 shots Acorn Pistol, 1 shot Banana Shotgun!)
    // Runner: 28 HP (fast & squishy!)
    // Brute: 75 HP (chunky armor, fun & rewarding!)
    const baseHp = kind === 'brute' ? 75 : kind === 'runner' ? 28 : 36;
    const scaleMult = 1 + Math.min(0.45, Math.max(0, waveScale - 1) * 0.06);
    const maxHp = Math.round(baseHp * scaleMult);
    const speed = kind === 'runner' ? 6.2 : kind === 'brute' ? 3.5 : 4.3;
    const radius = kind === 'brute' ? 1.05 : kind === 'runner' ? 0.72 : 0.8;

    const entity: EnemyEntity = {
      id,
      kind: kind as EnemyKind,
      team: 'zombie',
      mesh: parts.root,
      position: pos.clone(),
      velocity: new THREE.Vector3(),
      hp: maxHp,
      maxHp,
      radius,
      speed: speed + Math.min(1.4, (waveScale - 1) * 0.12),
      alive: true,
      carryingWeapon,
      confusedTimer: 0
    };

    this.zombies.push({
      entity,
      leftArm: parts.leftArm,
      rightArm: parts.rightArm,
      bodyGroup: parts.bodyGroup,
      questionSprite: parts.questionSprite,
      hpBarFill: parts.hpBarFill,
      hpBarFillMat: parts.hpBarFillMat,
      hpBarGroup: parts.hpBarGroup,
      primaryColor: parts.primaryColor,
      baseScale: parts.baseScale,
      hopPhase: Math.random() * Math.PI * 2,
      attackCooldown: 0.6,
      hitFlashTimer: 0,
      hitStaggerTimer: 0,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimer: 0,
      groanTimer: 2 + Math.random() * 5,
      flashMaterials: parts.flashMaterials,
      baseColors: parts.baseColors,
      ragdoll: false,
      ragdollTimer: 0,
      ragdollRotVel: new THREE.Vector3(),
      ragdollPuffAccum: 0,
      pendingLootPlayerHp: 100
    });

    this.vfx.spawnShockwave(pos, parts.primaryColor, 2.1, 0.35);
    return entity;
  }

  public spawnMinion(pos: THREE.Vector3, kind: 'shambler' | 'runner' = 'shambler'): EnemyEntity {
    return this.spawnZombie(kind, pos, 1);
  }

  public applyKnockback(enemyId: string, impulse: THREE.Vector3): void {
    const z = this.zombies.find(
      (item) => item.entity.id === enemyId && (item.entity.alive || item.ragdoll)
    );
    if (!z) return;
    z.entity.velocity.add(impulse);
  }

  /**
   * Returns zone-aware spawn points sorted by relevance to the player's current climb position
   * (so Zone 1 Pinepeak Slopes, Zone 2 Amethyst Cliffs, AND Zone 3 Skybridge Ruins ALWAYS have
   * lively Plush-Zombies right ahead of Nolan!).
   */
  private getZoneAwareSpawnPoints(
    playerPos: THREE.Vector3,
    safeZones: ColliderBox[]
  ): THREE.Vector3[] {
    if (this.customSpawnPoints.length === 0) return [];

    const valid = this.customSpawnPoints.filter(
      (pt) => !this.isInsideAnyBox(pt, safeZones, 1.5)
    );
    if (valid.length === 0) return [];

    if (this.mode !== 'adventure') {
      return valid;
    }

    // Adventure mountain climbs along -Z (z from -36 down to -225).
    // Prefer points slightly ahead of playerPos.z (window: [playerPos.z - 65, playerPos.z + 18])!
    const aheadPool = valid.filter(
      (pt) => pt.z <= playerPos.z + 18 && pt.z >= playerPos.z - 68
    );

    const pool = aheadPool.length >= 2 ? aheadPool : valid;
    const idealZ = playerPos.z - 18;
    return [...pool].sort((a, b) => {
      const distA = Math.abs(a.z - idealZ) + Math.abs(a.y - playerPos.y) * 1.4;
      const distB = Math.abs(b.z - idealZ) + Math.abs(b.y - playerPos.y) * 1.4;
      return distA - distB;
    });
  }

  private spawnWave(wave: number, playerPos: THREE.Vector3, colliders: ColliderBox[]): void {
    const isSurvival = this.mode === 'zombies';
    const shamblerCount = Math.min(7, 3 + Math.floor(wave * 0.7));
    const runnerCount = wave >= 2 ? Math.min(4, Math.floor(wave * 0.5)) : 1;
    const bruteCount =
      wave >= 2 || isSurvival ? Math.min(3, Math.floor((wave + 1) / 3) + 1) : 1;

    const queue: Array<'shambler' | 'runner' | 'brute'> = [];
    for (let i = 0; i < shamblerCount; i++) queue.push('shambler');
    for (let i = 0; i < runnerCount; i++) queue.push('runner');
    for (let i = 0; i < bruteCount; i++) queue.push('brute');

    const safeZones = colliders.filter((c) => c.tag === 'safezone');
    const zoneSpawns = this.getZoneAwareSpawnPoints(playerPos, safeZones);

    for (let i = 0; i < queue.length; i++) {
      const spawnPos = this.chooseSpawnPosition(i, playerPos, safeZones, zoneSpawns);
      this.spawnZombie(queue[i], spawnPos, wave);
    }

    // In adventure mode, also ensure Zone 2 & Zone 3 always have forward guards waiting up the trail
    // so climbing ahead NEVER feels empty even before finishing Zone 1!
    if (this.mode === 'adventure' && this.customSpawnPoints.length >= 10) {
      const farAheadSpawns = this.customSpawnPoints.filter(
        (pt) => pt.z < playerPos.z - 55 && !this.isInsideAnyBox(pt, safeZones, 1.5)
      );
      const guardCount = Math.min(3, farAheadSpawns.length);
      for (let g = 0; g < guardCount; g++) {
        const pt = farAheadSpawns[Math.floor((g * farAheadSpawns.length) / guardCount)];
        const kind: 'shambler' | 'runner' | 'brute' =
          g === guardCount - 1 ? 'brute' : g % 2 === 0 ? 'shambler' : 'runner';
        this.spawnZombie(kind, pt.clone(), wave);
      }
    }

    const label =
      this.mode === 'adventure'
        ? `CRYSTAL MOUNTAIN WAVE ${wave} — BLAST THE PLUSH-ZOMBIES!`
        : `ZOMBIE SURVIVAL WAVE ${wave}! (${queue.length} PLUSH-ZOMBIES)`;
    this.callbacks.onNotify?.(label, 'info');
  }

  private chooseSpawnPosition(
    index: number,
    playerPos: THREE.Vector3,
    safeZones: ColliderBox[],
    preferredPool?: THREE.Vector3[]
  ): THREE.Vector3 {
    const pool =
      preferredPool && preferredPool.length > 0
        ? preferredPool
        : this.getZoneAwareSpawnPoints(playerPos, safeZones);

    if (pool.length > 0) {
      const base = pool[index % pool.length];
      const jitter = new THREE.Vector3(
        (Math.random() - 0.5) * 3.5,
        0,
        (Math.random() - 0.5) * 3.5
      );
      const candidate = base.clone().add(jitter);
      if (!this.isInsideAnyBox(candidate, safeZones, 1.5)) {
        return candidate;
      }
    }

    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = ((index + attempt * 0.7) / 6) * Math.PI * 2 + Math.random() * 0.5;
      const dist = 12 + Math.random() * 8;
      const pos = new THREE.Vector3(
        playerPos.x + Math.cos(angle) * dist,
        Math.max(0.1, playerPos.y),
        playerPos.z + Math.sin(angle) * dist
      );
      if (!this.isInsideAnyBox(pos, safeZones, 2.0)) {
        return pos;
      }
    }

    return new THREE.Vector3(
      playerPos.x + 14,
      Math.max(0.1, playerPos.y),
      playerPos.z - 14
    );
  }

  /**
   * Recycles zombies left far behind the player (>42m behind in Adventure climb or fallen into void)
   * onto the nearest spawn points right ahead of the player so the mountain is NEVER empty!
   */
  private recycleStrandedZombies(
    playerPos: THREE.Vector3,
    safeZones: ColliderBox[]
  ): void {
    if (this.mode !== 'adventure') return;
    const zoneSpawns = this.getZoneAwareSpawnPoints(playerPos, safeZones);
    if (zoneSpawns.length === 0) return;

    let spawnIdx = 0;
    for (const z of this.zombies) {
      if (!z.entity.alive) continue;
      const e = z.entity;
      const tooFarBehind = e.position.z > playerPos.z + 42;
      const fellInVoid = e.position.y < -15;
      const wayTooFar = e.position.distanceTo(playerPos) > 78 && e.position.z > playerPos.z + 20;

      if (tooFarBehind || fellInVoid || wayTooFar) {
        const nextPt = zoneSpawns[spawnIdx % zoneSpawns.length];
        spawnIdx++;
        e.position.set(
          nextPt.x + (Math.random() - 0.5) * 3.0,
          nextPt.y + 0.3,
          nextPt.z + (Math.random() - 0.5) * 3.0
        );
        e.velocity.set(0, 0, 0);
        e.mesh.position.copy(e.position);
        this.vfx.spawnShockwave(e.position, z.primaryColor, 1.8, 0.3);
      }
    }
  }

  private isInsideAnyBox(pos: THREE.Vector3, boxes: ColliderBox[], pad = 0): boolean {
    for (const b of boxes) {
      if (
        pos.x >= b.min.x - pad &&
        pos.x <= b.max.x + pad &&
        pos.z >= b.min.z - pad &&
        pos.z <= b.max.z + pad &&
        pos.y >= b.min.y - 2 &&
        pos.y <= b.max.y + 4
      ) {
        return true;
      }
    }
    return false;
  }

  private resolveGroundHeight(pos: THREE.Vector3, colliders: ColliderBox[]): number {
    let bestY = -30;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (b.tag === 'safezone' || b.tag === 'portal') continue;
      if (pos.x >= b.min.x && pos.x <= b.max.x && pos.z >= b.min.z && pos.z <= b.max.z) {
        if (b.max.y <= pos.y + 1.8 && b.max.y > bestY) {
          bestY = b.max.y;
        }
      }
    }
    return bestY > -25 ? bestY : 0;
  }

  private finishRagdollPop(z: InternalZombie): void {
    this.root.remove(z.entity.mesh);

    const popPos = z.entity.position.clone().add(new THREE.Vector3(0, 0.85, 0));
    this.vfx.spawnKOBurst(popPos, z.primaryColor);
    if (z.entity.kind === 'brute') {
      this.vfx.spawnComicPop(
        popPos.clone().add(new THREE.Vector3(0, 0.9, 0)),
        'MEGA BONK!',
        '#ffeb3b',
        1.25
      );
    }

    // Spawn bouncing loot right where the Plush-Zombie popped (generous +30 shells!)
    const dropPos = z.entity.position.clone();
    if (z.entity.kind === 'brute') {
      this.weaponSystem.spawnLootDrop(
        dropPos,
        'weapon',
        z.entity.carryingWeapon ?? 'banana_shotgun'
      );
    } else if (z.entity.kind === 'runner') {
      this.weaponSystem.spawnLootDrop(
        dropPos,
        Math.random() < 0.5 ? 'grenade' : 'smoke',
        undefined,
        1
      );
    } else {
      const roll = Math.random();
      if (z.pendingLootPlayerHp < 65 && roll < 0.3) {
        this.weaponSystem.spawnLootDrop(dropPos, 'medkit', undefined, 35);
      } else if (roll < 0.65) {
        this.weaponSystem.spawnLootDrop(dropPos, 'shells', undefined, 30);
      } else {
        this.weaponSystem.spawnLootDrop(dropPos, 'crystals', undefined, 12);
      }
    }
  }

  private handleZombieHit(
    z: InternalZombie,
    damage: number,
    hitPos: THREE.Vector3,
    source: ProjectileOwner | 'explosion',
    playerState: PlayerState
  ): void {
    if (!z.entity.alive) return;
    const dmg = Math.max(1, Math.round(damage));
    z.entity.hp -= dmg;

    // 1. Bright white/yellow emissive hit-flash (140ms!)
    z.hitFlashTimer = 0.14;
    z.hitStaggerTimer = 0.18;
    for (const mat of z.flashMaterials) {
      mat.color.setHex(0xffffff);
      mat.emissive.setHex(0xffeb3b);
      mat.emissiveIntensity = 0.95;
    }

    // 2. Physical knockback stagger & hop bounce on EVERY bullet hit!
    const pushAway = this.tmpVec.subVectors(z.entity.position, hitPos);
    pushAway.y = 0;
    if (pushAway.lengthSq() > 0.001) {
      pushAway.normalize();
      z.entity.velocity.x += pushAway.x * 4.2;
      z.entity.velocity.z += pushAway.z * 4.2;
    }
    z.entity.velocity.y = Math.max(z.entity.velocity.y, 2.8);

    // 3. Update floating 3D Health Bar (Green -> Yellow -> Red!)
    const ratio = Math.max(0, z.entity.hp / z.entity.maxHp);
    z.hpBarGroup.visible = true;
    z.hpBarFill.scale.x = Math.max(0.01, ratio);
    z.hpBarFill.position.x = -(1 - ratio) * (HP_BAR_INNER_WIDTH * 0.5);
    if (ratio > 0.6) {
      z.hpBarFillMat.color.setHex(0x00e676); // Green
    } else if (ratio > 0.3) {
      z.hpBarFillMat.color.setHex(0xffeb3b); // Yellow
    } else {
      z.hpBarFillMat.color.setHex(0xff1744); // Red
    }

    // 4. Crisp floating damage number + sparks + fluffy plushie stuffing puffs on EVERY hit!
    this.vfx.spawnHitSparks(hitPos, 0xffeb3b, 8);
    this.vfx.spawnStuffingPuffs(hitPos, 5, z.primaryColor);
    const isBigHit = dmg >= 40;
    this.vfx.spawnPopup(
      hitPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.75, 0)),
      isBigHit ? `CRIT -${dmg}!` : `-${dmg}`,
      isBigHit ? '#ffd54f' : '#ff5252',
      isBigHit ? 1.1 : 0.88
    );

    if (z.entity.hp <= 0) {
      // ENTER HILARIOUS SPIN-LAUNCH RAGDOLL KO!
      z.entity.alive = false;
      z.ragdoll = true;
      z.ragdollTimer = RAGDOLL_DURATION;
      z.pendingLootPlayerHp = playerState.hp;
      z.hpBarGroup.visible = false;
      z.questionSprite.visible = false;

      const away = this.tmpVec.subVectors(z.entity.position, hitPos);
      away.y = 0;
      if (away.lengthSq() < 0.01) {
        away.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      }
      away.normalize();
      const launchSpd = source === 'explosion' ? 13.5 : 8.5;
      z.entity.velocity.x += away.x * launchSpd;
      z.entity.velocity.z += away.z * launchSpd;
      z.entity.velocity.y = Math.max(
        z.entity.velocity.y,
        source === 'explosion' ? 12.5 : 8.8
      );

      z.ragdollRotVel.set(
        (Math.random() > 0.5 ? 1 : -1) * (12 + Math.random() * 6),
        (Math.random() - 0.5) * 14,
        (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 6)
      );

      const deathPos = z.entity.position.clone().add(new THREE.Vector3(0, 1.0, 0));
      this.vfx.spawnStuffingPuffs(deathPos, 10, z.primaryColor);
      if (source === 'explosion' || dmg >= 45) {
        this.vfx.spawnComicPop(
          deathPos.clone().add(new THREE.Vector3(0, 0.7, 0)),
          source === 'explosion' ? 'LAUNCHED!' : 'BONK!',
          '#ffeb3b',
          1.1
        );
      }

      const crystalReward =
        z.entity.kind === 'brute' ? 20 : z.entity.kind === 'runner' ? 12 : 10;
      if (source === 'player' || source === 'explosion' || source === 'red') {
        this.weaponSystem.registerKill(playerState, deathPos, crystalReward);
      }

      this.callbacks.onZombieKO?.(z.entity);
    }
  }

  public getDamageTargets(playerState: PlayerState): DamageTarget[] {
    const targets: DamageTarget[] = [];
    for (const z of this.zombies) {
      if (!z.entity.alive) continue;
      targets.push({
        id: z.entity.id,
        kind: 'enemy',
        team: 'zombie',
        position: z.entity.position.clone().add(new THREE.Vector3(0, 0.95, 0)),
        radius: z.entity.radius,
        hp: z.entity.hp,
        maxHp: z.entity.maxHp,
        alive: z.entity.alive,
        onHit: (damage, hitPos, source) => {
          this.handleZombieHit(z, damage, hitPos, source, playerState);
        }
      });
    }
    return targets;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerState: PlayerState,
    colliders: ColliderBox[]
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    const safeZones = colliders.filter((c) => c.tag === 'safezone');

    // Update active ragdolls & prune finished zombies
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (!z.entity.alive && !z.ragdoll) {
        this.zombies.splice(i, 1);
        continue;
      }

      if (z.ragdoll) {
        z.ragdollTimer -= clampedDt;
        const e = z.entity;
        e.velocity.y -= GRAVITY * clampedDt;
        e.position.addScaledVector(e.velocity, clampedDt);

        const groundY = this.resolveGroundHeight(e.position, colliders);
        if (e.position.y < groundY + 0.35) {
          e.position.y = groundY + 0.35;
          if (e.velocity.y < -1) {
            e.velocity.y = -e.velocity.y * 0.55;
            e.velocity.x *= 0.8;
            e.velocity.z *= 0.8;
          }
        }

        e.mesh.position.copy(e.position);
        z.bodyGroup.rotation.x += z.ragdollRotVel.x * clampedDt;
        z.bodyGroup.rotation.y += z.ragdollRotVel.y * clampedDt;
        z.bodyGroup.rotation.z += z.ragdollRotVel.z * clampedDt;

        const flashWhite = Math.sin(z.ragdollTimer * 42) > 0;
        for (let m = 0; m < z.flashMaterials.length; m++) {
          z.flashMaterials[m].color.setHex(flashWhite ? 0xffffff : z.baseColors[m]);
          z.flashMaterials[m].emissive.setHex(flashWhite ? 0xffeb3b : 0x000000);
          z.flashMaterials[m].emissiveIntensity = flashWhite ? 0.8 : 0;
        }

        z.ragdollPuffAccum += clampedDt;
        if (z.ragdollPuffAccum >= 0.09) {
          z.ragdollPuffAccum = 0;
          this.vfx.spawnStuffingPuffs(e.position, 2, z.primaryColor);
        }

        if (z.ragdollTimer <= 0) {
          this.finishRagdollPop(z);
          this.zombies.splice(i, 1);
        }
        continue;
      }
    }

    // Periodically recycle stranded/behind-player zombies ahead on the mountain!
    if (this.mode === 'adventure') {
      this.recycleCheckTimer -= clampedDt;
      if (this.recycleCheckTimer <= 0) {
        this.recycleCheckTimer = 1.0;
        this.recycleStrandedZombies(playerPos, safeZones);
      }
    }

    // Wave progression for Adventure & Survival modes
    if (this.mode === 'adventure' || this.mode === 'zombies') {
      if (this.zombies.length === 0) {
        if (this.waveDelayTimer > 0) {
          this.waveDelayTimer -= clampedDt;
          if (this.waveDelayTimer <= 0) {
            this.spawnWave(this.waveNumber, playerPos, colliders);
          }
        } else {
          this.callbacks.onWaveCleared?.(this.waveNumber, this.mode);
          if (this.mode === 'adventure') {
            this.advanceAdventureLevel(playerState, 10, playerPos);
          } else {
            const bonus = 15 + this.waveNumber * 5;
            playerState.crystals += bonus;
            playerState.hp = Math.min(playerState.maxHp, playerState.hp + 15);
            this.weaponSystem.refillCheckpointAmmo(playerState, 30);
            this.vfx.spawnPopup(
              playerPos.clone().add(new THREE.Vector3(0, 2.1, 0)),
              `WAVE ${this.waveNumber} CLEARED! +${bonus} CRYSTALS`,
              '#ffd54f',
              1.15
            );
          }
          this.waveNumber++;
          this.waveDelayTimer = 2.2;
        }
      }
    }

    // Update each live Plush-Zombie
    for (const z of this.zombies) {
      if (!z.entity.alive) continue;
      const e = z.entity;

      if (z.hitFlashTimer > 0) {
        z.hitFlashTimer -= clampedDt;
        if (z.hitFlashTimer <= 0) {
          for (let m = 0; m < z.flashMaterials.length; m++) {
            z.flashMaterials[m].color.setHex(z.baseColors[m]);
            z.flashMaterials[m].emissive.setHex(0x000000);
            z.flashMaterials[m].emissiveIntensity = 0;
          }
        }
      }

      if (z.hitStaggerTimer > 0) {
        z.hitStaggerTimer = Math.max(0, z.hitStaggerTimer - clampedDt);
      }

      z.groanTimer -= clampedDt;
      if (z.groanTimer <= 0) {
        z.groanTimer = 4.5 + Math.random() * 5.5;
        if (e.position.distanceTo(playerPos) < 22) {
          this.callbacks.onZombieGroan?.(e.position);
        }
      }

      // Smoke Bomb line-of-sight obscuration
      const zombieEye = this.tmpVec.copy(e.position).add(new THREE.Vector3(0, 1.2, 0));
      const obscured = this.throwables.isObscuredBySmoke(zombieEye, playerPos);
      if (obscured) {
        e.confusedTimer = 2.0;
      } else if ((e.confusedTimer ?? 0) > 0) {
        e.confusedTimer = Math.max(0, (e.confusedTimer ?? 0) - clampedDt);
      }

      const isConfused = (e.confusedTimer ?? 0) > 0;
      z.questionSprite.visible = isConfused;
      if (isConfused) {
        z.questionSprite.position.y =
          2.48 * z.baseScale + Math.sin(z.hopPhase * 2) * 0.15;
      }

      // Movement AI
      const toPlayer = this.tmpVec2.subVectors(playerPos, e.position);
      toPlayer.y = 0;
      const distXZ = toPlayer.length();

      let desiredVx = 0;
      let desiredVz = 0;

      if (z.hitStaggerTimer > 0) {
        // Brief knockback stagger recoil!
        desiredVx = e.velocity.x * 0.85;
        desiredVz = e.velocity.z * 0.85;
      } else if (isConfused || playerState.inSafeZone || distXZ > 36) {
        z.wanderTimer -= clampedDt;
        if (z.wanderTimer <= 0) {
          z.wanderTimer = 1.4 + Math.random() * 1.4;
          z.wanderAngle = Math.random() * Math.PI * 2;
        }
        desiredVx = Math.cos(z.wanderAngle) * e.speed * 0.45;
        desiredVz = Math.sin(z.wanderAngle) * e.speed * 0.45;
      } else if (distXZ > 1.25) {
        toPlayer.divideScalar(distXZ);
        desiredVx = toPlayer.x * e.speed;
        desiredVz = toPlayer.z * e.speed;
      }

      const blend = Math.min(1, clampedDt * 5.5);
      e.velocity.x += (desiredVx - e.velocity.x) * blend;
      e.velocity.z += (desiredVz - e.velocity.z) * blend;
      e.velocity.y -= GRAVITY * clampedDt;

      e.position.addScaledVector(e.velocity, clampedDt);

      // Soft separation between zombies
      for (const other of this.zombies) {
        if (other === z || !other.entity.alive) continue;
        const dx = e.position.x - other.entity.position.x;
        const dz = e.position.z - other.entity.position.z;
        const minSep = e.radius + other.entity.radius;
        const dSq = dx * dx + dz * dz;
        if (dSq > 1e-4 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq);
          const push = (minSep - d) * 0.45;
          e.position.x += (dx / d) * push;
          e.position.z += (dz / d) * push;
        }
      }

      // Safe Zone Repulsion: Zombies bounce right back out!
      for (const sz of safeZones) {
        const pad = e.radius + 0.5;
        if (
          e.position.x >= sz.min.x - pad &&
          e.position.x <= sz.max.x + pad &&
          e.position.z >= sz.min.z - pad &&
          e.position.z <= sz.max.z + pad
        ) {
          const centerX = (sz.min.x + sz.max.x) * 0.5;
          const centerZ = (sz.min.z + sz.max.z) * 0.5;
          let pushX = e.position.x - centerX;
          let pushZ = e.position.z - centerZ;
          const len = Math.hypot(pushX, pushZ) || 1;
          pushX /= len;
          pushZ /= len;
          e.velocity.x = pushX * 10;
          e.velocity.z = pushZ * 10;
          e.velocity.y = Math.max(e.velocity.y, 4.5);
          e.position.x += pushX * 0.8;
          e.position.z += pushZ * 0.8;
          this.vfx.spawnHitSparks(e.position, 0x00e5ff, 5);
        }
      }

      // Ground clamping
      const groundY = this.resolveGroundHeight(e.position, colliders);
      if (e.position.y < groundY) {
        e.position.y = groundY;
        if (e.velocity.y < 0) e.velocity.y = 0;
      }

      // Squash-and-stretch bouncy cartoon hop + hit stagger squash!
      const moveSpeed = Math.hypot(e.velocity.x, e.velocity.z);
      z.hopPhase += clampedDt * (4.8 + moveSpeed * 1.25);
      const hopSin = Math.abs(Math.sin(z.hopPhase));
      const bounceY = hopSin * 0.32;
      z.bodyGroup.position.y = bounceY;
      z.bodyGroup.rotation.z = Math.sin(z.hopPhase) * 0.13;
      z.bodyGroup.rotation.x =
        z.hitStaggerTimer > 0 ? -0.28 : e.kind === 'runner' ? 0.16 : 0.04;

      const staggerSquash = z.hitStaggerTimer > 0 ? 0.22 : 0;
      const stretchY = z.baseScale * (0.92 + hopSin * 0.18 - staggerSquash);
      const squashXZ = z.baseScale * (1.06 - hopSin * 0.1 + staggerSquash * 1.1);
      z.bodyGroup.scale.set(squashXZ, stretchY, squashXZ);

      z.leftArm.rotation.x = Math.sin(z.hopPhase * 1.4) * 0.45 - 0.18;
      z.leftArm.rotation.z = 0.15 + Math.cos(z.hopPhase) * 0.18;
      z.rightArm.rotation.x = -Math.sin(z.hopPhase * 1.4) * 0.45 - 0.18;
      z.rightArm.rotation.z = -0.15 - Math.cos(z.hopPhase) * 0.18;

      if (moveSpeed > 0.25 && z.hitStaggerTimer <= 0) {
        e.mesh.rotation.y = Math.atan2(e.velocity.x, e.velocity.z);
      }
      e.mesh.position.copy(e.position);

      // Always billboard floating HP bar cleanly toward player!
      z.hpBarGroup.lookAt(playerPos.x, e.position.y + 2.1 * z.baseScale, playerPos.z);

      // Melee attack
      if (z.attackCooldown > 0) {
        z.attackCooldown -= clampedDt;
      }
      if (
        !isConfused &&
        !playerState.inSafeZone &&
        distXZ <= e.radius + 1.25 &&
        Math.abs(playerPos.y - e.position.y) < 2.2
      ) {
        if (z.attackCooldown <= 0) {
          z.attackCooldown = e.kind === 'runner' ? 0.95 : 1.3;
          const dmg = e.kind === 'brute' ? 16 : e.kind === 'runner' ? 9 : 11;
          this.callbacks.onPlayerDamage?.(dmg, e.position.clone());
          this.vfx.spawnHitSparks(
            e.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
            0xff5252,
            6
          );
        }
      }
    }
  }

  public clear(): void {
    for (const z of this.zombies) {
      this.root.remove(z.entity.mesh);
    }
    this.zombies.length = 0;
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.root);
    this.questionTex.dispose();
  }
}
