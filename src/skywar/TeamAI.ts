import * as THREE from 'three';
import type {
  DamageTarget,
  EnemyEntity,
  EnemyKind,
  ProjectileEvent,
  ProjectileOwner,
  TeamId,
  WeaponId
} from '../types';
import type { SkyWarMapData } from './SkyWarMap';
import type { FighterPlane, PlaneSystem } from './PlaneSystem';
import type { GatlingTurret, TurretManager } from './GatlingTurret';

export interface TeamAICallbacks {
  onFireProjectile?: (ev: ProjectileEvent) => void;
  onBotKilled?: (
    bot: SkyWarBot,
    killer: ProjectileOwner | 'explosion',
    wasInTurret: boolean,
    turretId: string | null
  ) => void;
  onBotPop?: (pos: THREE.Vector3, team: TeamId) => void;
  onSmokeThrow?: (pos: THREE.Vector3) => void;
  onSound?: (name: string, pos?: THREE.Vector3) => void;
  isObscuredBySmoke?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
}

export interface SkyWarBot extends EnemyEntity {
  role: 'turret' | 'pilot' | 'assault';
  spawnPos: THREE.Vector3;
  respawnTimer: number;
  hopPhase: number;
  fireCooldown: number;
  smokeCooldown: number;
  preferredTurretId: string | null;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  crownGroup: THREE.Group | null;
  confusedSign: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  hitFlashTimer: number;
  ragdollTimer: number;
  ragdollVel: THREE.Vector3;
  ragdollSpin: THREE.Vector3;
  waypoint: THREE.Vector3;
  repathTimer: number;
}

function makeConfusedTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffd54f';
  ctx.beginPath();
  ctx.arc(32, 32, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.font = '900 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function sampleArenaFloorY(x: number, z: number): number {
  // Red Base Island (z: 44..92)
  if (z >= 43 && z <= 93 && Math.abs(x) <= 37) {
    // Red turret bastion
    if (Math.hypot(x + 12, z - 47) < 5.5) return 11.2;
    return 8.1;
  }
  // Blue Base Island (z: -92..-44)
  if (z <= -43 && z >= -93 && Math.abs(x) <= 37) {
    // Blue turret bastion
    if (Math.hypot(x - 12, z + 47) < 5.5) return 11.2;
    return 8.1;
  }
  // Central Crystal Island
  if (Math.hypot(x, z) <= 20) {
    if (Math.hypot(x, z) <= 5.6) return 10.4;
    return 7.1;
  }
  // Twin Skybridges
  if (Math.abs(x) <= 5.0 && Math.abs(z) <= 44) {
    return 7.9;
  }
  return 0.4;
}

export class TeamAI {
  public readonly root: THREE.Group;
  public readonly bots: SkyWarBot[] = [];

  private readonly mapData: SkyWarMapData;
  private readonly confusedTex: THREE.CanvasTexture;
  private readonly lootPool: WeaponId[] = ['banana_shotgun', 'crystal_rifle', 'plasma_launcher'];

  constructor(mapData: SkyWarMapData) {
    this.mapData = mapData;
    this.root = new THREE.Group();
    this.root.name = 'SkyWarTeamAI';
    this.confusedTex = makeConfusedTexture();

    this.spawnInitialRoster();
  }

  private spawnInitialRoster(): void {
    // 4 RED ALLY MONK PLUSH BOTS (1 turret guard + 3 ground assault)
    this.createBot('red_turret_1', 'red', 'turret', this.mapData.redBotSpawns[0], 'turret_red');
    this.createBot('red_assault_1', 'red', 'assault', this.mapData.redBotSpawns[1], null);
    this.createBot('red_assault_2', 'red', 'assault', this.mapData.redBotSpawns[2], null);
    this.createBot('red_assault_3', 'red', 'assault', this.mapData.redBotSpawns[3], null);

    // 5 BLUE ENEMY MONK PLUSH BOTS:
    // - 2 Crowned Turret Gunners (Blue Base Nest + Center Mega Nest -> KO steals Gatling!)
    // - 1 Blue Ace Pilot (takes off in Blue Plane!)
    // - 2 Blue Ground Assault Bots (battle on bridge, toss smoke, drop loot!)
    this.createBot('blue_turret_1', 'blue', 'turret', this.mapData.blueBotSpawns[0], 'turret_blue');
    this.createBot('blue_turret_2', 'blue', 'turret', this.mapData.blueBotSpawns[1], 'turret_center');
    this.createBot('blue_pilot_1', 'blue', 'pilot', this.mapData.blueBotSpawns[3], null);
    this.createBot('blue_assault_1', 'blue', 'assault', this.mapData.blueBotSpawns[2], null);
    this.createBot('blue_assault_2', 'blue', 'assault', this.mapData.blueBotSpawns[4], null);
  }

  private createBot(
    id: string,
    team: 'red' | 'blue',
    role: 'turret' | 'pilot' | 'assault',
    spawnPos: THREE.Vector3,
    preferredTurretId: string | null
  ): void {
    const isRed = team === 'red';
    const teamColor = isRed ? 0xef3b3b : 0x2979ff;
    const furColor = isRed ? 0x9c5a2c : 0x7a4821;
    const bellyColor = 0xf5d0a9;

    const group = new THREE.Group();
    group.name = `Bot_${id}`;

    const furMat = new THREE.MeshLambertMaterial({ color: furColor });
    const bellyMat = new THREE.MeshLambertMaterial({ color: bellyColor });
    const jerseyMat = new THREE.MeshLambertMaterial({ color: teamColor });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    const goldMat = new THREE.MeshLambertMaterial({
      color: 0xffd54f,
      emissive: 0xffab00,
      emissiveIntensity: 0.45
    });

    // CHUNKY LEGLESS MONK PLUSH TORSO (no legs — pure Gorilla-Tag plush!)
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8), jerseyMat);
    torso.scale.set(1.0, 1.12, 0.9);
    torso.position.y = 0.85;
    torso.castShadow = true;
    group.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), bellyMat);
    belly.position.set(0, 0.8, -0.34);
    belly.scale.set(0.85, 0.95, 0.5);
    group.add(belly);

    // Monk Plush Head + Fuzzy Ears + Snout + Button Eyes (facing -Z!)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 8), furMat);
    head.position.set(0, 1.68, 0);
    head.castShadow = true;
    group.add(head);

    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), bellyMat);
    snout.position.set(0, 1.58, -0.36);
    snout.scale.set(1.05, 0.8, 0.72);
    group.add(snout);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), furMat);
      ear.position.set(side * 0.48, 1.72, 0);
      group.add(ear);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 6), eyeMat);
      eye.position.set(side * 0.16, 1.78, -0.42);
      group.add(eye);
    }

    // Team Bandana / Aviator Goggles for Ace Pilot
    if (role === 'pilot') {
      const goggleStrap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.49, 0.49, 0.14, 10),
        new THREE.MeshLambertMaterial({ color: 0x37474f })
      );
      goggleStrap.position.set(0, 1.84, 0);
      group.add(goggleStrap);

      for (const side of [-1, 1]) {
        const lens = new THREE.Mesh(
          new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8),
          new THREE.MeshBasicMaterial({ color: 0x00e5ff })
        );
        lens.rotation.x = Math.PI / 2;
        lens.position.set(side * 0.17, 1.84, -0.45);
        group.add(lens);
      }

      const scarf = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.12, 0.85),
        new THREE.MeshLambertMaterial({ color: 0xffffff })
      );
      scarf.position.set(0.2, 1.32, 0.42);
      scarf.rotation.x = -0.35;
      group.add(scarf);
    }

    // Articulated Long Slap-Ready Monk Plush Arms (Left & Right)
    const buildArm = (side: -1 | 1): THREE.Group => {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.64, 1.18, 0);

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.98, 8), furMat);
      upper.position.set(side * 0.12, -0.46, 0);
      upper.rotation.z = side * 0.18;
      armPivot.add(upper);

      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), bellyMat);
      palm.position.set(side * 0.22, -0.95, -0.08);
      palm.scale.set(1.0, 0.72, 1.2);
      armPivot.add(palm);

      // Toy Blaster in right hand for assault bots
      if (side === 1 && role === 'assault') {
        const gun = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.72), jerseyMat);
        gun.position.set(0.22, -0.92, -0.42);
        armPivot.add(gun);
      }

      return armPivot;
    };

    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);
    group.add(leftArm);
    group.add(rightArm);

    // GOLDEN CROWN + STEAL-GATLING BEACON for Blue Turret Gunners!
    let crownGroup: THREE.Group | null = null;
    if (team === 'blue' && role === 'turret') {
      crownGroup = new THREE.Group();
      crownGroup.position.set(0, 2.38, 0);

      const crownBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.32, 0.26, 6), goldMat);
      crownGroup.add(crownBase);

      const spikeGeo = new THREE.ConeGeometry(0.12, 0.28, 4);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(spikeGeo, goldMat);
        spike.position.set(Math.cos(a) * 0.28, 0.24, Math.sin(a) * 0.28);
        crownGroup.add(spike);
      }

      // Bright spinning golden halo ring so Nolan immediately spots the Gatling gunner from across the map!
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.72, 0.08, 6, 16),
        new THREE.MeshBasicMaterial({ color: 0xffeb3b })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.25;
      crownGroup.add(halo);

      group.add(crownGroup);
    }

    // Confused "?" Sign (shown when obscured by Smoke Bomb!)
    const confusedSign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 0.75),
      new THREE.MeshBasicMaterial({ map: this.confusedTex, transparent: true, side: THREE.DoubleSide })
    );
    confusedSign.position.set(0, 2.75, 0);
    confusedSign.visible = false;
    group.add(confusedSign);

    // Compact Team HP Bar above head
    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
    );
    hpBg.position.set(0, 2.28, 0);
    group.add(hpBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.12, 0.11),
      new THREE.MeshBasicMaterial({ color: isRed ? 0xff5252 : 0x40c4ff, side: THREE.DoubleSide })
    );
    hpBarFill.position.set(0, 2.28, 0.01);
    group.add(hpBarFill);

    group.position.copy(spawnPos);
    this.root.add(group);

    const enemyKind: EnemyKind =
      role === 'turret' ? 'bot_turret' : role === 'pilot' ? 'bot_pilot' : 'bot_assault';

    const maxHp = role === 'turret' ? 85 : role === 'pilot' ? 75 : 70;
    const carryingWeapon: WeaponId =
      role === 'turret'
        ? 'monk_gatling'
        : this.lootPool[this.bots.length % this.lootPool.length];

    const bot: SkyWarBot = {
      id,
      kind: enemyKind,
      team,
      role,
      mesh: group,
      position: spawnPos.clone(),
      velocity: new THREE.Vector3(),
      hp: maxHp,
      maxHp,
      radius: 1.15,
      speed: role === 'assault' ? 7.8 : 8.5,
      alive: true,
      carryingWeapon,
      inTurretId: null,
      inPlaneId: null,
      confusedTimer: 0,
      spawnPos: spawnPos.clone(),
      respawnTimer: 0,
      hopPhase: Math.random() * Math.PI * 2,
      fireCooldown: 0.8 + Math.random() * 1.2,
      smokeCooldown: 10 + Math.random() * 8,
      preferredTurretId,
      leftArm,
      rightArm,
      crownGroup,
      confusedSign,
      hpBarFill,
      hitFlashTimer: 0,
      ragdollTimer: 0,
      ragdollVel: new THREE.Vector3(),
      ragdollSpin: new THREE.Vector3(),
      waypoint: spawnPos.clone(),
      repathTimer: 0
    };

    this.bots.push(bot);
  }

  public reset(): void {
    for (const bot of this.bots) {
      bot.alive = true;
      bot.hp = bot.maxHp;
      bot.position.copy(bot.spawnPos);
      bot.velocity.set(0, 0, 0);
      bot.inTurretId = null;
      bot.inPlaneId = null;
      bot.respawnTimer = 0;
      bot.ragdollTimer = 0;
      bot.confusedTimer = 0;
      bot.mesh.visible = true;
      bot.mesh.position.copy(bot.position);
      bot.mesh.rotation.set(0, 0, 0);
      bot.waypoint.copy(bot.spawnPos);
      bot.repathTimer = 0;
      bot.hpBarFill.scale.x = 1;
      bot.hpBarFill.position.x = 0;
    }
  }

  public getDamageTargets(): DamageTarget[] {
    const out: DamageTarget[] = [];
    for (const bot of this.bots) {
      if (!bot.alive || bot.inPlaneId) continue;
      out.push({
        id: bot.id,
        kind: 'bot',
        team: bot.team,
        position: bot.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
        radius: bot.inTurretId ? 1.55 : 1.25,
        hp: bot.hp,
        maxHp: bot.maxHp,
        alive: bot.alive,
        onHit: (damage, _hitPos, source) => {
          this.damageBot(bot, damage, source);
        }
      });
    }
    return out;
  }

  public damageBot(
    bot: SkyWarBot,
    damage: number,
    source: ProjectileOwner | 'explosion',
    turretManager?: TurretManager,
    callbacks?: TeamAICallbacks
  ): void {
    if (!bot.alive) return;
    // Prevent friendly fire
    if (bot.team === 'red' && (source === 'player' || source === 'red')) return;
    if (bot.team === 'blue' && source === 'blue') return;

    bot.hp = Math.max(0, bot.hp - damage);
    bot.hitFlashTimer = 0.14;
    const ratio = Math.max(0.01, bot.hp / bot.maxHp);
    bot.hpBarFill.scale.x = ratio;
    bot.hpBarFill.position.x = -(1 - ratio) * 0.56;

    if (bot.hp <= 0) {
      this.killBot(bot, source, turretManager, callbacks);
    }
  }

  private lastTurretManager: TurretManager | null = null;
  private lastCallbacks: TeamAICallbacks | null = null;

  public killBot(
    bot: SkyWarBot,
    killer: ProjectileOwner | 'explosion',
    turretManager?: TurretManager,
    callbacks?: TeamAICallbacks
  ): void {
    if (!bot.alive) return;
    const tm = turretManager ?? this.lastTurretManager;
    const cb = callbacks ?? this.lastCallbacks;

    const wasInTurret = bot.inTurretId !== null && bot.inTurretId !== undefined;
    const turretId: string | null = bot.inTurretId ?? null;

    if (turretId && tm) {
      const t = tm.getById(turretId);
      if (t && t.occupant === bot.id) {
        t.ejectOccupant();
      }
    }

    bot.alive = false;
    bot.hp = 0;
    bot.inTurretId = null;
    bot.inPlaneId = null;
    bot.respawnTimer = 6.5;

    // Hilarious cartoon spin-launch ragdoll KO physics!
    const isExplosion = killer === 'explosion';
    const launchPower = isExplosion ? 18 : 11;
    bot.ragdollTimer = 0.65;
    bot.ragdollVel.set(
      (Math.random() - 0.5) * launchPower,
      isExplosion ? 16 : 11.5,
      (Math.random() - 0.5) * launchPower
    );
    bot.ragdollSpin.set(
      (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 6),
      13 + Math.random() * 6,
      (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 5)
    );
    bot.mesh.visible = true;
    bot.confusedSign.visible = false;

    cb?.onBotKilled?.(bot, killer, wasInTurret, turretId);
  }

  public handlePlaneDestroyed(plane: FighterPlane, killer: ProjectileOwner | 'explosion'): void {
    const pilotBot = this.bots.find((b) => b.inPlaneId === plane.id && b.alive);
    if (pilotBot) {
      this.killBot(pilotBot, killer);
    }
  }

  public releaseTurretIfBot(turret: GatlingTurret): void {
    if (!turret.occupant || turret.occupant === 'player') return;
    const bot = this.bots.find((b) => b.id === turret.occupant);
    if (bot) {
      bot.inTurretId = null;
      const ejected = turret.ejectOccupant();
      bot.position.copy(ejected.exitPos);
    }
  }

  public update(
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    planeSystem: PlaneSystem,
    turretManager: TurretManager,
    callbacks: TeamAICallbacks
  ): void {
    this.lastTurretManager = turretManager;
    this.lastCallbacks = callbacks;

    for (const bot of this.bots) {
      // Handle Spin-Launch Ragdoll KO & Respawn!
      if (!bot.alive) {
        if (bot.ragdollTimer > 0) {
          bot.ragdollTimer -= dt;
          bot.ragdollVel.y -= 26 * dt;
          bot.position.addScaledVector(bot.ragdollVel, dt);
          bot.mesh.position.copy(bot.position);
          bot.mesh.rotation.x += bot.ragdollSpin.x * dt;
          bot.mesh.rotation.y += bot.ragdollSpin.y * dt;
          bot.mesh.rotation.z += bot.ragdollSpin.z * dt;
          // Flailing plush arms while spinning through the sky!
          bot.leftArm.rotation.x = Math.sin(time * 28) * 1.4;
          bot.rightArm.rotation.x = -Math.sin(time * 28) * 1.4;
          // Cartoon impact squash/flash at start of launch
          const popScale = bot.ragdollTimer > 0.52 ? 1.25 : 1.0;
          bot.mesh.scale.setScalar(popScale);

          if (bot.ragdollTimer <= 0) {
            bot.mesh.visible = false;
            bot.mesh.rotation.set(0, 0, 0);
            bot.mesh.scale.set(1, 1, 1);
            callbacks.onBotPop?.(bot.position.clone(), bot.team);
          }
        }

        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) {
          bot.alive = true;
          bot.hp = bot.maxHp;
          bot.position.copy(bot.spawnPos);
          bot.inTurretId = null;
          bot.inPlaneId = null;
          bot.ragdollTimer = 0;
          bot.mesh.visible = true;
          bot.mesh.rotation.set(0, 0, 0);
          bot.mesh.scale.set(1, 1, 1);
          bot.hpBarFill.scale.x = 1;
          bot.hpBarFill.position.x = 0;
        }
        continue;
      }

      // Spin golden crown on Blue Turret Gunners!
      if (bot.crownGroup) {
        bot.crownGroup.rotation.y = time * 2.8;
        bot.crownGroup.position.y = 2.38 + Math.sin(time * 4.5) * 0.1;
      }

      bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
      bot.smokeCooldown = Math.max(0, bot.smokeCooldown - dt);

      // Hit bounce squash feedback
      if (bot.hitFlashTimer > 0) {
        bot.hitFlashTimer -= dt;
        bot.mesh.scale.set(1.16, 0.86, 1.16);
      } else {
        bot.mesh.scale.set(1, 1, 1);
      }

      // --------------------------------------------------------------
      // ROLE 1: BLUE ACE PILOT BOT (Runs to Blue Plane & Flies!)
      // --------------------------------------------------------------
      if (bot.role === 'pilot' && bot.team === 'blue') {
        const bluePlane = planeSystem.bluePlane;
        if (bot.inPlaneId) {
          if (!bluePlane.alive || bluePlane.pilot !== bot.id) {
            bot.inPlaneId = null;
            bot.mesh.visible = true;
          } else {
            // Sit visibly inside the open cockpit of the Blue Plane!
            bot.mesh.visible = true;
            const seatMat = bluePlane.getSeatMatrix();
            const seatPos = new THREE.Vector3();
            const seatQuat = new THREE.Quaternion();
            const seatScale = new THREE.Vector3();
            seatMat.decompose(seatPos, seatQuat, seatScale);
            bot.position.copy(seatPos).add(new THREE.Vector3(0, -0.75, 0));
            bot.mesh.position.copy(bot.position);
            bot.mesh.quaternion.copy(seatQuat);
            bot.leftArm.rotation.x = -0.9;
            bot.rightArm.rotation.x = -0.9;
            continue;
          }
        } else if (bluePlane.alive && bluePlane.pilot === null && bluePlane.onGround) {
          const distToPlane = bot.position.distanceTo(bluePlane.position);
          if (distToPlane < 4.5) {
            if (planeSystem.boardPlane(bluePlane.id, bot.id)) {
              bot.inPlaneId = bluePlane.id;
              continue;
            }
          } else {
            this.hopToward(bot, bluePlane.position, dt, time);
            continue;
          }
        }
      }

      // --------------------------------------------------------------
      // ROLE 2: TURRET GUNNER BOTS (Climb into Gatling Turret & Fire!)
      // --------------------------------------------------------------
      if (bot.role === 'turret') {
        const targetTurret =
          (bot.preferredTurretId ? turretManager.getById(bot.preferredTurretId) : null) ?? null;

        if (bot.inTurretId) {
          const turret = turretManager.getById(bot.inTurretId);
          if (!turret || turret.occupant !== bot.id) {
            bot.inTurretId = null;
          } else {
            // Keep Monk Plush bot seated gripping the turret handles!
            const seatPos = turret.getBotSeatPosition();
            bot.position.copy(seatPos).add(new THREE.Vector3(0, -0.68, 0));
            bot.mesh.position.copy(bot.position);
            bot.mesh.rotation.set(0, turret.yaw, 0);
            bot.leftArm.rotation.set(-1.15, 0, 0.15);
            bot.rightArm.rotation.set(-1.15, 0, -0.15);

            // Find best visible target (player or opposing bots or Red plane!)
            const targetPos = this.findNearestEnemyPos(
              bot,
              playerPos,
              playerAlive,
              planeSystem,
              callbacks
            );
            if (targetPos) {
              bot.confusedSign.visible = false;
              const linedUp = turret.aimAtWorldPoint(targetPos, dt, 2.6);
              if (linedUp && bot.position.distanceTo(targetPos) < 92) {
                turret.fireBotShot(bot.team === 'blue' ? 'blue' : 'red', {
                  onFireProjectile: callbacks.onFireProjectile,
                  onSound: callbacks.onSound
                });
              }
            } else {
              bot.confusedSign.visible = true;
              // Gently sweep turret searching for targets
              turret.yaw += Math.sin(time * 0.9) * dt * 0.5;
            }
            continue;
          }
        } else if (targetTurret && targetTurret.occupant === null) {
          const dist = Math.hypot(
            targetTurret.root.position.x - bot.position.x,
            targetTurret.root.position.z - bot.position.z
          );
          if (dist < 3.6) {
            if (turretManager.enterTurret(targetTurret.id, bot.id, bot.team)) {
              bot.inTurretId = targetTurret.id;
              continue;
            }
          } else {
            this.hopToward(bot, targetTurret.root.position, dt, time);
            continue;
          }
        }
      }

      // --------------------------------------------------------------
      // ROLE 3: GROUND ASSAULT BOTS (Hop across bridges, fight, throw smoke!)
      // --------------------------------------------------------------
      const enemyPos = this.findNearestEnemyPos(bot, playerPos, playerAlive, planeSystem, callbacks);
      if (!enemyPos) {
        bot.confusedSign.visible = true;
        this.hopToward(bot, this.mapData.centerIslandPos, dt, time);
        continue;
      }

      bot.confusedSign.visible = false;
      const distToEnemy = bot.position.distanceTo(enemyPos);

      // Update tactical waypoint (stay on islands & skybridges, don't walk off cliffs!)
      bot.repathTimer -= dt;
      if (bot.repathTimer <= 0) {
        bot.repathTimer = 1.4 + Math.random() * 1.2;
        if (Math.abs(bot.position.z) > 22 && Math.abs(enemyPos.z - bot.position.z) > 25) {
          // Funnel smoothly across the central skybridge (x ≈ 0)!
          bot.waypoint.set((Math.random() - 0.5) * 5, 7.8, bot.position.z > 0 ? 12 : -12);
        } else if (distToEnemy > 16) {
          // Advance toward center island or enemy
          bot.waypoint.set(
            THREE.MathUtils.clamp(enemyPos.x + (Math.random() - 0.5) * 10, -16, 16),
            7.2,
            THREE.MathUtils.clamp(enemyPos.z + (Math.random() - 0.5) * 10, -56, 56)
          );
        } else {
          // Strafe playfully around current position
          bot.waypoint.set(
            THREE.MathUtils.clamp(bot.position.x + (Math.random() - 0.5) * 12, -16, 16),
            bot.position.y,
            THREE.MathUtils.clamp(bot.position.z + (Math.random() - 0.5) * 12, -56, 56)
          );
        }
      }

      this.hopToward(bot, bot.waypoint, dt, time);

      // Face enemy & fire cartoon blaster shots!
      if (distToEnemy < 48) {
        const dx = enemyPos.x - bot.position.x;
        const dz = enemyPos.z - bot.position.z;
        bot.mesh.rotation.y = Math.atan2(-dx, -dz);

        if (bot.fireCooldown <= 0) {
          bot.fireCooldown = 0.85 + Math.random() * 0.55;
          const origin = bot.position.clone().add(new THREE.Vector3(0, 1.2, 0));
          const dir = enemyPos
            .clone()
            .add(new THREE.Vector3(0, 0.8, 0))
            .sub(origin)
            .normalize();
          dir.x += (Math.random() - 0.5) * 0.08;
          dir.y += (Math.random() - 0.5) * 0.06;
          dir.z += (Math.random() - 0.5) * 0.08;
          dir.normalize();

          callbacks.onFireProjectile?.({
            id: `bot_shot_${bot.id}_${Date.now()}`,
            origin,
            direction: dir,
            speed: 52,
            damage: bot.team === 'blue' ? 7 : 12,
            color: bot.team === 'red' ? 0xff7043 : 0x40c4ff,
            owner: bot.team === 'red' ? 'red' : 'blue',
            radius: 0.25
          });
        }

        // Occasionally toss a cartoon smoke bomb on the bridge for cover!
        if (bot.smokeCooldown <= 0 && distToEnemy < 26 && distToEnemy > 10) {
          bot.smokeCooldown = 18 + Math.random() * 10;
          const mid = bot.position.clone().lerp(enemyPos, 0.5);
          callbacks.onSmokeThrow?.(mid);
        }
      }
    }
  }

  private hopToward(bot: SkyWarBot, target: THREE.Vector3, dt: number, time: number): void {
    const dx = target.x - bot.position.x;
    const dz = target.z - bot.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.8) {
      const moveStep = Math.min(dist, bot.speed * dt);
      let nx = bot.position.x + (dx / dist) * moveStep;
      let nz = bot.position.z + (dz / dist) * moveStep;

      // Guide onto bridge deck if crossing canyon gap!
      if (Math.abs(nz) > 19 && Math.abs(nz) < 43) {
        nx = THREE.MathUtils.clamp(nx, -3.6, 3.6);
      }

      bot.position.x = nx;
      bot.position.z = nz;
      bot.mesh.rotation.y = Math.atan2(-dx, -dz);

      // Adorable Gorilla-Tag arm-slap hopping motion!
      bot.hopPhase += dt * 9.0;
      const hopArc = Math.abs(Math.sin(bot.hopPhase));
      const groundY = sampleArenaFloorY(bot.position.x, bot.position.z);
      bot.position.y = groundY + hopArc * 0.95;

      // Swing arms down on slap, up during hop!
      const armSwing = Math.sin(bot.hopPhase) * 0.95;
      bot.leftArm.rotation.x = -0.35 + armSwing;
      bot.rightArm.rotation.x = -0.35 - armSwing * 0.65;
    } else {
      const groundY = sampleArenaFloorY(bot.position.x, bot.position.z);
      bot.position.y = THREE.MathUtils.lerp(bot.position.y, groundY, dt * 8);
      bot.leftArm.rotation.x = Math.sin(time * 2.5 + bot.hopPhase) * 0.15;
      bot.rightArm.rotation.x = -Math.sin(time * 2.5 + bot.hopPhase) * 0.15;
    }

    bot.mesh.position.copy(bot.position);
  }

  private findNearestEnemyPos(
    bot: SkyWarBot,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    planeSystem: PlaneSystem,
    callbacks: TeamAICallbacks
  ): THREE.Vector3 | null {
    let bestPos: THREE.Vector3 | null = null;
    let bestDist = Infinity;

    const consider = (pos: THREE.Vector3, bias = 1.0) => {
      if (callbacks.isObscuredBySmoke?.(bot.position, pos)) return;
      const d = bot.position.distanceTo(pos) * bias;
      if (d < bestDist) {
        bestDist = d;
        bestPos = pos.clone();
      }
    };

    // Blue bots target Player (Red Team!)
    if (bot.team === 'blue' && playerAlive) {
      consider(playerPos, 0.85);
    }

    // Target opposing plane if airborne!
    const enemyPlane = bot.team === 'blue' ? planeSystem.redPlane : planeSystem.bluePlane;
    if (enemyPlane.alive && !enemyPlane.onGround && bot.role === 'turret') {
      consider(enemyPlane.position, 0.9);
    }

    // Target opposing team bots!
    for (const other of this.bots) {
      if (!other.alive || other.team === bot.team) continue;
      consider(other.position, 1.0);
    }

    return bestPos;
  }
}
