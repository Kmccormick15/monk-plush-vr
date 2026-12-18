import * as THREE from 'three';
import { createBoxerBuddyMesh, type BoxerBuddyRig } from '../assets/ProceduralAssets';
import type {
  BuddySnapshot,
  BuddyState,
  ColliderBox,
  DamageTarget,
  GameMode,
  InteractableTarget,
  PlayerState
} from '../types';
import type { CollisionWorld } from '../world/CollisionWorld';
import { VFXSystem } from './VFXSystem';

export interface BoxerBuddyCallbacks {
  onBark?: (pos: THREE.Vector3) => void;
  onHappyBark?: (pos: THREE.Vector3) => void;
  onWhimper?: (pos: THREE.Vector3) => void;
  onNeedsHelp?: (state: 'needs_help' | 'dizzy') => void;
  onPetted?: (playerHealed: boolean, isSuperBone: boolean) => void;
  onKnockback?: (targetId: string, impulse: THREE.Vector3) => void;
  onFetchCrystal?: (target: InteractableTarget) => void;
  onFetchLoot?: (target: InteractableTarget) => void;
  onBoopBall?: (impulse: THREE.Vector3) => void;
  onNotify?: (msg: string, tone?: 'info' | 'good' | 'warn') => void;
}

export interface BoxerBuddyUpdateContext {
  mode: GameMode;
  collisionWorld?: CollisionWorld;
  colliders?: ColliderBox[];
  enemyTargets?: DamageTarget[];
  lootTargets?: InteractableTarget[];
  crystalTargets?: InteractableTarget[];
  beachBallPos?: THREE.Vector3 | null;
}

const BUDDY_MAX_HP = 100;
const BUDDY_BASE_SPEED = 6.6;
const BUDDY_SUPER_SPEED = 9.3;
const BUDDY_ATTACK_DAMAGE = 22;
const BUDDY_SUPER_DAMAGE = 44;
const GUARD_SCAN_RADIUS = 18;
const FETCH_SCAN_RADIUS = 16;
const HP_BAR_INNER_W = 0.96;

export class BoxerBuddy {
  private readonly scene: THREE.Scene;
  private readonly vfx: VFXSystem;
  private readonly callbacks: BoxerBuddyCallbacks;
  private readonly rig: BoxerBuddyRig;

  // Position & movement
  private readonly position = new THREE.Vector3(2.2, 0, 1.5);
  private readonly velocity = new THREE.Vector3();
  private yaw = 0;
  private visible = true;

  // Buddy stats & state
  private hp = BUDDY_MAX_HP;
  private readonly maxHp = BUDDY_MAX_HP;
  private state: BuddyState = 'following';
  private boostTimer = 0;
  private attackCooldown = 0;
  private barkCooldown = 0;
  private petCooldown = 0;
  private playerHealCooldown = 0;
  private boopCooldown = 0;
  private needsHelpAlertCooldown = 0;
  private hurtFlashTimer = 0;
  private pounceAnimTimer = 0;
  private happyJumpTimer = 0;

  // Fetch carry state
  private carryingFetchSparkle = false;
  private fetchTargetId: string | null = null;
  private readonly carriedOrb: THREE.Mesh;

  // Animation clocks
  private animTime = 0;
  private gaitPhase = 0;
  private lastPlayerDist = 2.5;

  // Floating 3D Status Badge, Health Bar, & Cute Dizzy Stars
  private readonly hpBarGroup: THREE.Group;
  private readonly hpBarFill: THREE.Mesh;
  private readonly hpBarFillMat: THREE.MeshBasicMaterial;
  private readonly badgeCanvas: HTMLCanvasElement;
  private readonly badgeCtx: CanvasRenderingContext2D;
  private readonly badgeTex: THREE.CanvasTexture;
  private readonly badgeSprite: THREE.Sprite;
  private lastBadgeKey = '';

  private readonly dizzyStarsGroup: THREE.Group;

  // Scratch vectors
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly heartWorldPos = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    vfx: VFXSystem,
    callbacks: BoxerBuddyCallbacks = {}
  ) {
    this.scene = scene;
    this.vfx = vfx;
    this.callbacks = callbacks;

    // Photo-matched 3-legged white-and-chestnut Boxer Dog (missing front-right leg, facing +Z!)
    this.rig = createBoxerBuddyMesh();
    this.rig.group.position.copy(this.position);
    this.scene.add(this.rig.group);

    // Cute glowing orb carried in front of muzzle while returning fetched loot/crystals
    this.carriedOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff })
    );
    this.carriedOrb.position.set(0, -0.05, 0.34);
    this.carriedOrb.visible = false;
    this.rig.head.add(this.carriedOrb);

    // Floating 3D Buddy Health Bar + Status Badge anchored cleanly above head
    this.hpBarGroup = new THREE.Group();
    this.hpBarGroup.position.set(0, 0.14, 0);
    const border = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_INNER_W + 0.1, 0.18),
      new THREE.MeshBasicMaterial({ color: 0x160d24, side: THREE.DoubleSide })
    );
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_INNER_W + 0.03, 0.13),
      new THREE.MeshBasicMaterial({ color: 0x322645, side: THREE.DoubleSide })
    );
    bg.position.z = 0.005;
    this.hpBarFillMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      side: THREE.DoubleSide
    });
    this.hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(HP_BAR_INNER_W, 0.095),
      this.hpBarFillMat
    );
    this.hpBarFill.position.z = 0.012;
    this.hpBarGroup.add(border, bg, this.hpBarFill);
    this.rig.heartAnchor.add(this.hpBarGroup);

    // Floating status badge sprite ("🐾 BUDDY", "⚡ SUPER GOOD BOY!", "❤️ PET TO HELP!")
    this.badgeCanvas = document.createElement('canvas');
    this.badgeCanvas.width = 448;
    this.badgeCanvas.height = 96;
    this.badgeCtx = this.badgeCanvas.getContext('2d')!;
    this.badgeTex = new THREE.CanvasTexture(this.badgeCanvas);
    this.badgeTex.minFilter = THREE.LinearFilter;
    const badgeMat = new THREE.SpriteMaterial({
      map: this.badgeTex,
      transparent: true,
      depthTest: false
    });
    this.badgeSprite = new THREE.Sprite(badgeMat);
    this.badgeSprite.position.set(0, 0.42, 0);
    this.badgeSprite.scale.set(1.55, 0.34, 1);
    this.rig.heartAnchor.add(this.badgeSprite);

    // Cute spinning golden cartoon stars when state === 'dizzy' (never grim!)
    this.dizzyStarsGroup = new THREE.Group();
    this.dizzyStarsGroup.position.set(0, -0.08, 0);
    this.dizzyStarsGroup.visible = false;
    const starGeo = new THREE.OctahedronGeometry(0.11, 0);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffeb3b });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const star = new THREE.Mesh(starGeo, starMat);
      star.position.set(Math.cos(a) * 0.42, Math.sin(a * 2) * 0.06, Math.sin(a) * 0.42);
      this.dizzyStarsGroup.add(star);
    }
    this.rig.heartAnchor.add(this.dizzyStarsGroup);

    this.redrawBadge('🐾 BUDDY', '#7ef9ff', '#16243d');
  }

  private redrawBadge(text: string, textColor: string, bgColor: string): void {
    const key = `${text}|${textColor}|${bgColor}`;
    if (key === this.lastBadgeKey) return;
    this.lastBadgeKey = key;

    const ctx = this.badgeCtx;
    const w = this.badgeCanvas.width;
    const h = this.badgeCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Pill background
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = textColor;
    ctx.lineWidth = 6;
    const r = 34;
    ctx.beginPath();
    ctx.roundRect(12, 12, w - 24, h - 24, r);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 34px "Fredoka", "Nunito", "Arial Rounded MT Bold", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#140c20';
    ctx.strokeText(text, w / 2, h / 2 + 2);
    ctx.fillStyle = textColor;
    ctx.fillText(text, w / 2, h / 2 + 2);

    this.badgeTex.needsUpdate = true;
  }

  private updateHealthBarVisual(): void {
    const ratio = Math.max(0, Math.min(1, this.hp / this.maxHp));
    this.hpBarFill.scale.x = Math.max(0.01, ratio);
    this.hpBarFill.position.x = -(1 - ratio) * (HP_BAR_INNER_W * 0.5);

    if (this.boostTimer > 0) {
      this.hpBarFillMat.color.setHex(0xffd700);
      this.redrawBadge('⚡ SUPER GOOD BOY!', '#ffeb3b', '#422800');
    } else if (this.state === 'dizzy' || this.hp <= 35) {
      this.hpBarFillMat.color.setHex(0xff1744);
      this.redrawBadge('❤️ PET TO HELP!', '#ff80ab', '#4a0d24');
    } else if (this.hp <= 60) {
      this.hpBarFillMat.color.setHex(0xffb300);
      this.redrawBadge(
        this.state === 'guarding' ? '🛡️ GUARDING!' : '🐾 BUDDY',
        '#ffe082',
        '#3a2408'
      );
    } else if (this.state === 'fetching') {
      this.hpBarFillMat.color.setHex(0x00e5ff);
      this.redrawBadge('🦴 FETCHING!', '#80deea', '#0e2c3a');
    } else if (this.state === 'guarding') {
      this.hpBarFillMat.color.setHex(0x76ff03);
      this.redrawBadge('🛡️ GUARDING!', '#b2ff59', '#173310');
    } else {
      this.hpBarFillMat.color.setHex(0x00e676);
      this.redrawBadge('🐾 BUDDY', '#7ef9ff', '#16243d');
    }
  }

  public getPosition(): THREE.Vector3 {
    return this.position.clone();
  }

  public getForwardDirection(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.rig.group.visible = visible;
  }

  public getSnapshot(playerPos?: THREE.Vector3): BuddySnapshot {
    const dist = playerPos
      ? this.position.distanceTo(playerPos)
      : this.lastPlayerDist;
    return {
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      state: this.state,
      boostTimer: Math.max(0, Number(this.boostTimer.toFixed(1))),
      distanceToPlayer: Number(dist.toFixed(1))
    };
  }

  public getInteractable(): InteractableTarget {
    const needsHelp = this.state === 'dizzy' || this.state === 'needs_help' || this.hp <= 35;
    return {
      id: 'boxer_buddy',
      kind: 'loot',
      position: this.position.clone().add(new THREE.Vector3(0, 0.8, 0)),
      radius: 2.8,
      label: needsHelp
        ? '❤️ PET / HELP BOXER BUDDY! [F / GRIP]'
        : '🐾 PET BOXER BUDDY [F / GRIP]',
      payload: { isBuddyPet: true }
    };
  }

  public teleportNear(playerPos: THREE.Vector3, forwardYaw?: number): void {
    const yaw = forwardYaw ?? 0;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);

    this.position.set(
      playerPos.x + rightX * 1.9 + fwdX * 1.3,
      Math.max(0, playerPos.y),
      playerPos.z + rightZ * 1.9 + fwdZ * 1.3
    );
    this.velocity.set(0, 0, 0);
    // Face toward the player when spawning beside them!
    this.yaw = Math.atan2(
      playerPos.x - this.position.x,
      playerPos.z - this.position.z
    );
    this.rig.group.position.copy(this.position);
    this.rig.group.rotation.set(0, this.yaw, 0);
  }

  /**
   * Enemies can bonk Buddy in battle so Nolan gets the heroic "help him out!" rescue bond!
   * Never grim — at 0 HP he sits down with spinning cartoon stars waiting for pets!
   */
  public takeDamage(amount: number): void {
    if (!this.visible) return;
    if (this.boostTimer > 0) {
      // Immune to dizzy & takes half damage during Super Good Boy Mode!
      const reduced = Math.max(1, Math.round(amount * 0.35));
      this.hp = Math.max(40, this.hp - reduced);
      return;
    }

    const prevHp = this.hp;
    this.hp = Math.max(0, this.hp - Math.max(1, Math.round(amount)));
    this.hurtFlashTimer = 0.2;

    this.rig.heartAnchor.getWorldPosition(this.heartWorldPos);
    this.vfx.spawnHitSparks(
      this.position.clone().add(new THREE.Vector3(0, 0.65, 0)),
      0xff80ab,
      6
    );

    if (this.hp <= 0) {
      this.state = 'dizzy';
      this.carryingFetchSparkle = false;
      this.carriedOrb.visible = false;
      this.dizzyStarsGroup.visible = true;
      this.callbacks.onWhimper?.(this.position.clone());
      if (this.needsHelpAlertCooldown <= 0) {
        this.needsHelpAlertCooldown = 5.0;
        this.callbacks.onNeedsHelp?.('dizzy');
        this.callbacks.onNotify?.(
          '🐾 BOXER BUDDY IS DIZZY! Rush over & pet him (or press F) to revive!',
          'warn'
        );
      }
    } else if (this.hp <= 35) {
      this.state = 'needs_help';
      if (prevHp > 35 || this.needsHelpAlertCooldown <= 0) {
        this.needsHelpAlertCooldown = 6.0;
        this.callbacks.onWhimper?.(this.position.clone());
        this.callbacks.onNeedsHelp?.('needs_help');
        this.callbacks.onNotify?.(
          '🐾 YOUR BOXER BUDDY NEEDS HELP! Pet him or press F!',
          'warn'
        );
      }
    }

    this.updateHealthBarVisual();
  }

  /**
   * Two-Way Help & Petting Bond!
   * Heals/revives Buddy to 100% HP, bursts floating pink cartoon Hearts, activates Super Good Boy Mode,
   * AND grants the player a heartwarming +15 HP Buddy Boost!
   */
  public petAndHelp(playerState: PlayerState, isSuperBone = false): boolean {
    const needsRescue = this.state === 'dizzy' || this.hp < this.maxHp;
    if (!isSuperBone && !needsRescue && this.petCooldown > 0) {
      return false;
    }

    const wasDizzy = this.state === 'dizzy';
    const wasHurt = this.hp <= 35;

    this.hp = this.maxHp;
    this.boostTimer = Math.max(this.boostTimer, isSuperBone ? 20.0 : 12.0);
    this.state = 'super_boost';
    this.dizzyStarsGroup.visible = false;
    this.rig.setSuperAura(true);
    this.petCooldown = 1.2;
    this.happyJumpTimer = 0.55;

    // Heartwarming +15 HP Buddy Boost for Nolan! (8s cooldown so spamming doesn't make infinite HP)
    let playerHealed = false;
    if (this.playerHealCooldown <= 0 || isSuperBone || wasDizzy) {
      if (playerState.hp < playerState.maxHp) {
        playerState.hp = Math.min(playerState.maxHp, playerState.hp + 15);
        playerHealed = true;
      }
      this.playerHealCooldown = 8.0;
    }

    // Burst floating pink/red cartoon Hearts right above Buddy's head!
    this.rig.group.updateMatrixWorld(true);
    this.rig.heartAnchor.getWorldPosition(this.heartWorldPos);
    this.vfx.spawnHearts(this.heartWorldPos, isSuperBone ? 14 : 10);
    this.vfx.spawnShockwave(this.position, 0xffd700, 3.2, 0.45);

    const popText = isSuperBone
      ? '🦴 SUPER BONE! 20s BOOST!'
      : wasDizzy
      ? '❤️ REVIVED! SUPER GOOD BOY!'
      : wasHurt
      ? '❤️ BUDDY HEALED! +15 HP!'
      : playerHealed
      ? '❤️ SUPER GOOD BOY! +15 HP!'
      : '❤️ SUPER GOOD BOY!';

    this.vfx.spawnComicPop(
      this.heartWorldPos.clone().add(new THREE.Vector3(0, 0.5, 0)),
      isSuperBone ? 'SUPER BONE!' : 'GOOD BOY!',
      '#ffeb3b',
      1.15
    );
    this.vfx.spawnPopup(
      this.heartWorldPos.clone().add(new THREE.Vector3(0, 0.1, 0)),
      popText,
      '#ff80ab',
      1.0
    );

    this.callbacks.onHappyBark?.(this.position.clone());
    this.callbacks.onPetted?.(playerHealed, isSuperBone);
    this.callbacks.onNotify?.(
      isSuperBone
        ? '🦴 Boxer Super-Bone! 100% HP & 20s SUPER GOOD BOY MODE!'
        : wasDizzy || wasHurt
        ? '❤️ You helped Boxer Buddy! 100% HP + SUPER GOOD BOY MODE (2x Power)!'
        : '❤️ Good Boy! SUPER GOOD BOY MODE active (+2x Guard Power)!',
      'good'
    );

    this.updateHealthBarVisual();
    return true;
  }

  /**
   * VR Physical Palm Petting! Reaching out with EITHER Monk Plush palm to gently pat Buddy's head/back
   * automatically pets, heals, and boosts him!
   */
  public checkPalmPet(
    palmPositions: THREE.Vector3[],
    playerState: PlayerState
  ): boolean {
    if (!this.visible || palmPositions.length === 0) return false;
    const headBackPos = this.tmpVec.set(
      this.position.x + Math.sin(this.yaw) * 0.22,
      this.position.y + 0.78,
      this.position.z + Math.cos(this.yaw) * 0.22
    );
    for (const palm of palmPositions) {
      if (palm.distanceTo(headBackPos) <= 0.88) {
        return this.petAndHelp(playerState, false);
      }
    }
    return false;
  }

  private resolveGroundY(
    x: number,
    z: number,
    currentY: number,
    context: BoxerBuddyUpdateContext
  ): number {
    if (context.collisionWorld) {
      const h = context.collisionWorld.getGroundHeight(x, z, currentY + 2.4, -999);
      if (h > -500) return h;
    }
    if (context.colliders && context.colliders.length > 0) {
      let best = -999;
      for (const b of context.colliders) {
        if (b.tag === 'safezone' || b.tag === 'portal') continue;
        if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) {
          if (b.max.y <= currentY + 2.4 && b.max.y > best) {
            best = b.max.y;
          }
        }
      }
      if (best > -500) return best;
    }
    return 0;
  }

  private findBestEnemy(
    playerPos: THREE.Vector3,
    enemies?: DamageTarget[]
  ): DamageTarget | null {
    if (!enemies || enemies.length === 0) return null;
    let best: DamageTarget | null = null;
    let bestScore = Infinity;

    for (const t of enemies) {
      if (!t.alive) continue;
      if (t.kind === 'player' || t.kind === 'target_dummy' || t.team === 'red') {
        continue;
      }
      const distPlayer = t.position.distanceTo(playerPos);
      const distBuddy = t.position.distanceTo(this.position);
      if (distPlayer > GUARD_SCAN_RADIUS + 4 && distBuddy > GUARD_SCAN_RADIUS) {
        continue;
      }
      // Prioritize enemies threatening the player!
      const score = distPlayer * 0.7 + distBuddy * 0.3;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  private findBestFetchTarget(
    playerPos: THREE.Vector3,
    context: BoxerBuddyUpdateContext
  ): { target: InteractableTarget; isCrystal: boolean } | null {
    let best: { target: InteractableTarget; isCrystal: boolean } | null = null;
    let bestDist = FETCH_SCAN_RADIUS;

    if (context.lootTargets) {
      for (const l of context.lootTargets) {
        if (l.payload?.isBuddyPet || l.payload?.isSupplyPad) continue;
        const d = l.position.distanceTo(playerPos);
        if (d > 2.2 && d < bestDist) {
          bestDist = d;
          best = { target: l, isCrystal: false };
        }
      }
    }

    if (!best && context.crystalTargets) {
      for (const c of context.crystalTargets) {
        if (c.kind !== 'crystal') continue;
        const d = c.position.distanceTo(playerPos);
        if (d > 2.4 && d < bestDist) {
          bestDist = d;
          best = { target: c, isCrystal: true };
        }
      }
    }

    return best;
  }

  private moveToward(
    targetX: number,
    targetZ: number,
    speed: number,
    dt: number,
    stopRadius: number
  ): number {
    const dx = targetX - this.position.x;
    const dz = targetZ - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= stopRadius) {
      this.velocity.x *= Math.max(0, 1 - dt * 10);
      this.velocity.z *= Math.max(0, 1 - dt * 10);
      return 0;
    }

    const desiredVx = (dx / dist) * speed;
    const desiredVz = (dz / dist) * speed;
    const blend = Math.min(1, dt * 8.5);
    this.velocity.x += (desiredVx - this.velocity.x) * blend;
    this.velocity.z += (desiredVz - this.velocity.z) * blend;

    // Smooth yaw turn so +Z face points right at destination!
    const targetYaw = Math.atan2(dx, dz);
    const diff = Math.atan2(
      Math.sin(targetYaw - this.yaw),
      Math.cos(targetYaw - this.yaw)
    );
    this.yaw += diff * Math.min(1, dt * 10);

    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerState: PlayerState,
    context: BoxerBuddyUpdateContext
  ): void {
    if (!this.visible) return;
    const clampedDt = Math.min(dt, 0.05);
    this.animTime += clampedDt;

    // Cooldowns
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - clampedDt);
    if (this.barkCooldown > 0) this.barkCooldown = Math.max(0, this.barkCooldown - clampedDt);
    if (this.petCooldown > 0) this.petCooldown = Math.max(0, this.petCooldown - clampedDt);
    if (this.playerHealCooldown > 0)
      this.playerHealCooldown = Math.max(0, this.playerHealCooldown - clampedDt);
    if (this.boopCooldown > 0) this.boopCooldown = Math.max(0, this.boopCooldown - clampedDt);
    if (this.needsHelpAlertCooldown > 0)
      this.needsHelpAlertCooldown = Math.max(0, this.needsHelpAlertCooldown - clampedDt);
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - clampedDt);
    if (this.pounceAnimTimer > 0)
      this.pounceAnimTimer = Math.max(0, this.pounceAnimTimer - clampedDt);
    if (this.happyJumpTimer > 0)
      this.happyJumpTimer = Math.max(0, this.happyJumpTimer - clampedDt);

    // Super Good Boy Mode timer
    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - clampedDt);
      this.rig.auraRing.rotation.z += clampedDt * 2.2;
      const auraPulse = 1 + Math.sin(this.animTime * 7) * 0.08;
      this.rig.auraRing.scale.setScalar(auraPulse);
      if (this.boostTimer <= 0) {
        this.rig.setSuperAura(false);
        if (this.state === 'super_boost') {
          this.state = 'following';
        }
      }
    }

    const distToPlayer = this.position.distanceTo(playerPos);
    this.lastPlayerDist = distToPlayer;

    // Teleport cleanly beside player if Buddy falls into void or gets >32m away (outside plane flight)
    if (!playerState.inPlane && (distToPlayer > 32 || this.position.y < -16)) {
      this.teleportNear(playerPos);
      this.vfx.spawnShockwave(this.position, 0x7ef9ff, 2.0, 0.35);
    }

    const moveSpeed = this.boostTimer > 0 ? BUDDY_SUPER_SPEED : BUDDY_BASE_SPEED;
    let currentHorizSpeed = 0;

    // === STATE AI ===
    if (this.state === 'dizzy') {
      // Sitting cutely with spinning golden stars, waiting for Nolan to pet & revive!
      this.velocity.x *= 0.8;
      this.velocity.z *= 0.8;
      this.dizzyStarsGroup.visible = true;
      this.dizzyStarsGroup.rotation.y += clampedDt * 3.6;

      // Turn head gently toward Nolan pleading for pets!
      const lookYaw = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
      const diff = Math.atan2(Math.sin(lookYaw - this.yaw), Math.cos(lookYaw - this.yaw));
      this.yaw += diff * Math.min(1, clampedDt * 4);
    } else if (playerState.inPlane) {
      // Safely parked on the ground cheering & watching Nolan fly!
      this.state = this.boostTimer > 0 ? 'super_boost' : 'following';
      this.velocity.x *= 0.85;
      this.velocity.z *= 0.85;
      const lookYaw = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
      const diff = Math.atan2(Math.sin(lookYaw - this.yaw), Math.cos(lookYaw - this.yaw));
      this.yaw += diff * Math.min(1, clampedDt * 5);
    } else if (this.carryingFetchSparkle) {
      // Bound happily back to Nolan carrying the fetched crystal/loot!
      this.state = 'fetching';
      this.carriedOrb.visible = true;
      this.carriedOrb.rotation.y += clampedDt * 5;
      currentHorizSpeed = this.moveToward(playerPos.x, playerPos.z, moveSpeed * 1.12, clampedDt, 1.8);
      if (distToPlayer <= 2.3) {
        this.carryingFetchSparkle = false;
        this.carriedOrb.visible = false;
        this.happyJumpTimer = 0.4;
        this.callbacks.onHappyBark?.(this.position.clone());
        this.vfx.spawnPopup(
          this.position.clone().add(new THREE.Vector3(0, 1.5, 0)),
          '🦴 FETCHED FOR YOU!',
          '#80deea',
          0.95
        );
      }
    } else {
      const enemy = this.findBestEnemy(playerPos, context.enemyTargets);
      const fetchable = !enemy ? this.findBestFetchTarget(playerPos, context) : null;

      if (enemy && !playerState.inSafeZone) {
        // === GUARD DOG AI! ===
        this.state = this.boostTimer > 0 ? 'super_boost' : 'guarding';
        if (this.hp <= 35 && this.boostTimer <= 0) {
          this.state = 'needs_help';
        }

        const distEnemy = this.position.distanceTo(enemy.position);
        if (distEnemy < 14 && this.barkCooldown <= 0) {
          this.barkCooldown = 3.2;
          this.callbacks.onBark?.(this.position.clone());
        }

        const attackRange = enemy.radius + 1.35;
        currentHorizSpeed = this.moveToward(
          enemy.position.x,
          enemy.position.z,
          moveSpeed * 1.08,
          clampedDt,
          attackRange * 0.85
        );

        // Pounce / Headbutt attack!
        if (distEnemy <= attackRange + 0.55 && this.attackCooldown <= 0) {
          this.attackCooldown = this.boostTimer > 0 ? 0.72 : 1.05;
          this.pounceAnimTimer = 0.28;
          this.velocity.y = 4.2;

          const dmg = this.boostTimer > 0 ? BUDDY_SUPER_DAMAGE : BUDDY_ATTACK_DAMAGE;
          const hitPos = enemy.position.clone();
          enemy.onHit(dmg, hitPos, 'player');

          // Knockback & joyful "GOOD BOY!" comic pop!
          const knockDir = this.tmpVec2.subVectors(enemy.position, this.position);
          knockDir.y = 0;
          if (knockDir.lengthSq() > 0.001) knockDir.normalize();
          const impulse = knockDir.clone().multiplyScalar(this.boostTimer > 0 ? 11 : 7.5);
          impulse.y = this.boostTimer > 0 ? 6.5 : 4.5;
          this.callbacks.onKnockback?.(enemy.id, impulse);

          this.vfx.spawnHitSparks(hitPos, this.boostTimer > 0 ? 0xffd700 : 0xffab40, 10);
          this.vfx.spawnComicPop(
            hitPos.clone().add(new THREE.Vector3(0, 1.25, 0)),
            this.boostTimer > 0 ? 'SUPER BITE!' : 'GOOD BOY!',
            '#ffeb3b',
            1.0
          );
          this.callbacks.onBark?.(this.position.clone());
        }
      } else if (fetchable) {
        // === HELPER FETCH AI! ===
        this.state = 'fetching';
        this.fetchTargetId = fetchable.target.id;
        const tPos = fetchable.target.position;
        currentHorizSpeed = this.moveToward(tPos.x, tPos.z, moveSpeed * 1.05, clampedDt, 1.0);
        if (Math.hypot(tPos.x - this.position.x, tPos.z - this.position.z) <= 1.45) {
          if (fetchable.isCrystal) {
            this.callbacks.onFetchCrystal?.(fetchable.target);
          } else {
            this.callbacks.onFetchLoot?.(fetchable.target);
          }
          this.carryingFetchSparkle = true;
          this.carriedOrb.visible = true;
          this.vfx.spawnCrystalShatter(tPos, 0x00e5ff);
        }
      } else if (
        context.mode === 'hub' &&
        context.beachBallPos &&
        context.beachBallPos.distanceTo(playerPos) < 15 &&
        this.boopCooldown <= 0
      ) {
        // === HUB PLAYFUL BEACH BALL BOOP! ===
        this.state = this.boostTimer > 0 ? 'super_boost' : 'following';
        const ball = context.beachBallPos;
        const distBall = Math.hypot(ball.x - this.position.x, ball.z - this.position.z);
        currentHorizSpeed = this.moveToward(ball.x, ball.z, moveSpeed * 0.9, clampedDt, 1.0);
        if (distBall <= 1.35) {
          this.boopCooldown = 4.2;
          this.happyJumpTimer = 0.4;
          const boopDir = this.tmpVec2.subVectors(playerPos, ball);
          boopDir.y = 0;
          if (boopDir.lengthSq() < 0.01) boopDir.set(1, 0, 0);
          boopDir.normalize();
          const impulse = boopDir.clone().multiplyScalar(8.5);
          impulse.y = 6.2;
          this.callbacks.onBoopBall?.(impulse);
          this.callbacks.onHappyBark?.(this.position.clone());
          this.vfx.spawnHitSparks(ball, 0xffeb3b, 8);
        }
      } else {
        // === LOYAL FOLLOWING SIDEKICK! ===
        if (this.boostTimer > 0) {
          this.state = 'super_boost';
        } else if (this.hp <= 35) {
          this.state = 'needs_help';
        } else {
          this.state = 'following';
        }

        // Aim for a cozy sidekick spot 2.4m beside the player
        const targetDist = 2.6;
        if (distToPlayer > targetDist) {
          currentHorizSpeed = this.moveToward(
            playerPos.x,
            playerPos.z,
            moveSpeed,
            clampedDt,
            2.1
          );
        } else {
          this.velocity.x *= Math.max(0, 1 - clampedDt * 9);
          this.velocity.z *= Math.max(0, 1 - clampedDt * 9);
          // Look attentively up at Nolan when standing nearby!
          const lookYaw = Math.atan2(
            playerPos.x - this.position.x,
            playerPos.z - this.position.z
          );
          const diff = Math.atan2(
            Math.sin(lookYaw - this.yaw),
            Math.cos(lookYaw - this.yaw)
          );
          this.yaw += diff * Math.min(1, clampedDt * 5);
        }
      }
    }

    // Apply horizontal movement & gravity/ground snap
    this.position.x += this.velocity.x * clampedDt;
    this.position.z += this.velocity.z * clampedDt;
    this.velocity.y -= 20 * clampedDt;
    this.position.y += this.velocity.y * clampedDt;

    const groundY = this.resolveGroundY(
      this.position.x,
      this.position.z,
      this.position.y,
      context
    );
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      if (this.velocity.y < 0) this.velocity.y = 0;
    } else if (groundY > this.position.y + 0.15 && groundY - this.position.y <= 2.0) {
      // Smooth joyful hop up steps/ledges!
      this.position.y = THREE.MathUtils.lerp(this.position.y, groundY, Math.min(1, clampedDt * 12));
    }

    // === AUTHENTIC JOYFUL 3-LEGGED BOXER BOUNDING GAIT & EXPRESSIVE ANIMATION ===
    this.rig.blink(this.animTime);

    const isMoving = currentHorizSpeed > 0.35 && this.state !== 'dizzy';
    if (isMoving) {
      this.gaitPhase += clampedDt * (7.5 + currentHorizSpeed * 1.2);
      const stride = Math.sin(this.gaitPhase);
      const hop = Math.abs(Math.sin(this.gaitPhase));

      // Iconic joyful 3-legged Boxer tripod bound!
      // Front-left reaches & propels; back-left + back-right push off in rhythmic bound!
      this.rig.frontLeftLeg.rotation.x = stride * 0.68;
      this.rig.backLeftLeg.rotation.x = -Math.sin(this.gaitPhase + 0.38) * 0.64;
      this.rig.backRightLeg.rotation.x = -Math.sin(this.gaitPhase + 0.12) * 0.64;

      this.rig.body.position.y = hop * 0.15;
      this.rig.body.rotation.x = Math.cos(this.gaitPhase) * 0.095;
      this.rig.body.rotation.z = stride * 0.055;

      // Bouncy floppy ears!
      this.rig.leftEar.rotation.z = 0.08 + hop * 0.22;
      this.rig.rightEar.rotation.z = -0.08 - hop * 0.22;
    } else if (this.state === 'dizzy') {
      // Sitting down cutely while dizzy!
      this.rig.body.position.y = THREE.MathUtils.lerp(this.rig.body.position.y, -0.14, clampedDt * 7);
      this.rig.body.rotation.x = THREE.MathUtils.lerp(this.rig.body.rotation.x, -0.24, clampedDt * 7);
      this.rig.body.rotation.z = Math.sin(this.animTime * 4.2) * 0.07;
      this.rig.frontLeftLeg.rotation.x = 0.22;
      this.rig.backLeftLeg.rotation.x = -0.82;
      this.rig.backRightLeg.rotation.x = -0.82;
      this.rig.leftEar.rotation.z = -0.12;
      this.rig.rightEar.rotation.z = 0.12;
    } else {
      // Happy attentive idle breathing!
      const idleBreath = Math.sin(this.animTime * 3.4);
      const jumpOff = this.happyJumpTimer > 0 ? Math.sin((this.happyJumpTimer / 0.55) * Math.PI) * 0.34 : 0;
      this.rig.body.position.y = idleBreath * 0.02 + jumpOff;
      this.rig.body.rotation.x = this.pounceAnimTimer > 0 ? 0.28 : 0;
      this.rig.body.rotation.z = 0;
      this.rig.frontLeftLeg.rotation.x = THREE.MathUtils.lerp(this.rig.frontLeftLeg.rotation.x, 0, clampedDt * 10);
      this.rig.backLeftLeg.rotation.x = THREE.MathUtils.lerp(this.rig.backLeftLeg.rotation.x, 0, clampedDt * 10);
      this.rig.backRightLeg.rotation.x = THREE.MathUtils.lerp(this.rig.backRightLeg.rotation.x, 0, clampedDt * 10);
      this.rig.leftEar.rotation.z = idleBreath * 0.06;
      this.rig.rightEar.rotation.z = -idleBreath * 0.06;
    }

    // Happy head tilt & panting pink tongue!
    this.rig.head.rotation.z =
      this.state === 'dizzy'
        ? Math.sin(this.animTime * 3.5) * 0.16
        : Math.sin(this.animTime * 2.1) * 0.06;
    this.rig.tongue.scale.y = 0.92 + Math.sin(this.animTime * 11) * 0.14;

    // Constant wagging nubby Boxer tail (TURBO wag when happy, boosted, or near Nolan!)
    const wagSpeed =
      this.state === 'dizzy'
        ? 3.5
        : this.boostTimer > 0 || this.happyJumpTimer > 0 || distToPlayer < 4
        ? 24
        : 14;
    const wagAmp = this.state === 'dizzy' ? 0.18 : 0.45;
    this.rig.tail.rotation.y = Math.sin(this.animTime * wagSpeed) * wagAmp;

    // Apply transform & billboard floating HP bar toward player
    this.rig.group.position.copy(this.position);
    this.rig.group.rotation.set(0, this.yaw, 0);
    this.hpBarGroup.lookAt(playerPos.x, this.position.y + 1.65, playerPos.z);

    // Pulse the "PET TO HELP!" badge when Buddy needs help
    if (this.state === 'dizzy' || this.hp <= 35) {
      const pulse = 1 + Math.sin(this.animTime * 9) * 0.12;
      this.badgeSprite.scale.set(1.65 * pulse, 0.36 * pulse, 1);
    } else {
      this.badgeSprite.scale.set(1.5, 0.33, 1);
    }

    this.updateHealthBarVisual();
  }

  public dispose(): void {
    this.scene.remove(this.rig.group);
    this.badgeTex.dispose();
  }
}
