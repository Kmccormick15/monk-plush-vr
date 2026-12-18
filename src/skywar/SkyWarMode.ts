import * as THREE from 'three';
import type {
  AimRay,
  ColliderBox,
  DamageTarget,
  InputState,
  InteractableTarget,
  PlayerState,
  ProjectileEvent,
  ProjectileOwner,
  TeamId,
  VehicleMode,
  WeaponId
} from '../types';
import { SkyWarMap } from './SkyWarMap';
import { PlaneSystem, type FighterPlane } from './PlaneSystem';
import { TurretManager } from './GatlingTurret';
import { TeamAI, type SkyWarBot } from './TeamAI';

export interface SkyWarCallbacks {
  /** Fired whenever the player KOs an enemy seated in a Gatling Turret! */
  onEnemyGatlingKilled?: (turretId: string, pos: THREE.Vector3) => void;
  /** Fired when a defeated bot drops a lootable weapon or bonus crystals. */
  onLootDrop?: (pos: THREE.Vector3, weaponId: WeaponId) => void;
  /** Fired when a bot tosses a smoke bomb. */
  onSmokeThrow?: (pos: THREE.Vector3) => void;
  /** Smoke line-of-sight query from Throwables. */
  isObscuredBySmoke?: (posA: THREE.Vector3, posB: THREE.Vector3) => boolean;
  /** Play a sound effect via SoundEngine. */
  onPlaySound?: (soundName: string, pos?: THREE.Vector3) => void;
  /** Trigger VR controller haptics. */
  onHaptic?: (intensity: number, duration: number) => void;
  /** Show a big joyful HUD/VR banner. */
  onBanner?: (title: string, subtitle?: string, color?: string) => void;
  /** Spawn cartoon VFX burst via VFXSystem if desired. */
  onVFXBurst?: (pos: THREE.Vector3, color: number, kind: 'hit' | 'ko' | 'explosion' | 'ring') => void;
  /** Notify GameApp when player enters or exits a plane or Gatling turret. */
  onVehicleModeChange?: (mode: VehicleMode, seatMatrix: THREE.Matrix4 | null, exitPos?: THREE.Vector3) => void;
  /** Apply damage to player from enemy bots/turrets/plane. */
  onPlayerDamage?: (amount: number, sourcePos?: THREE.Vector3) => void;
  /** Award crystals or score kill credit on playerState. */
  onPlayerKill?: (victimPos: THREE.Vector3, bonusCrystals: number) => void;
  /** Fired when plane afterburner engages/disengages (great for FOV boost!). */
  onAfterburnerChange?: (active: boolean) => void;
  /** Trigger juicy screen shake on explosions/radar booms/TNT blasts. */
  onScreenShake?: (intensity: number, duration: number) => void;
  /** Fired when Red or Blue hits scoreLimit (25 KOs). */
  onMatchEnd?: (winner: TeamId, redScore: number, blueScore: number) => void;
}

export interface SkyWarMatchState {
  active: boolean;
  redScore: number;
  blueScore: number;
  scoreLimit: number;
  winner: TeamId | null;
  vehicleMode: VehicleMode;
  parachuting: boolean;
}

interface ActiveTracer {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  owner: ProjectileOwner;
  radius: number;
  life: number;
}

interface CartoonBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class SkyWarMode {
  public readonly root: THREE.Group;
  public readonly map: SkyWarMap;
  public readonly planes: PlaneSystem;
  public readonly turrets: TurretManager;
  public readonly teamAI: TeamAI;

  public redScore = 0;
  public blueScore = 0;
  public readonly scoreLimit = 25;
  public winner: TeamId | null = null;
  public active = false;

  private callbacks: SkyWarCallbacks;
  private tracers: ActiveTracer[] = [];
  private bursts: CartoonBurst[] = [];
  private fireworkTimer = 0;
  private mountedScene: THREE.Scene | null = null;

  private readonly tracerGeo = new THREE.BoxGeometry(0.18, 0.18, 1.55);
  private readonly burstGeo = new THREE.OctahedronGeometry(0.45, 0);
  private readonly seatMatrixCache = new THREE.Matrix4();
  private readonly tmpDir = new THREE.Vector3();

  constructor(callbacks: SkyWarCallbacks = {}) {
    this.callbacks = callbacks;
    this.root = new THREE.Group();
    this.root.name = 'SkyWarModeRoot';

    this.map = new SkyWarMap();
    this.planes = new PlaneSystem(this.map.data.redRunway, this.map.data.blueRunway);
    this.turrets = new TurretManager(this.map.data.turretPads);
    this.teamAI = new TeamAI(this.map.data);

    this.root.add(this.map.data.root);
    this.root.add(this.planes.root);
    this.root.add(this.turrets.root);
    this.root.add(this.teamAI.root);
  }

  public setCallbacks(callbacks: SkyWarCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public mount(scene: THREE.Scene, playerState?: PlayerState): void {
    if (this.mountedScene !== scene) {
      scene.add(this.root);
      this.mountedScene = scene;
    }
    this.root.visible = true;
    this.active = true;
    if (playerState) {
      this.resetMatch(playerState);
    }
  }

  public unmount(scene?: THREE.Scene): void {
    const targetScene = scene ?? this.mountedScene;
    if (targetScene && this.root.parent === targetScene) {
      targetScene.remove(this.root);
    }
    this.root.visible = false;
    this.active = false;
    this.mountedScene = null;
    this.clearTracersAndBursts();
  }

  public resetMatch(playerState: PlayerState): void {
    this.redScore = 0;
    this.blueScore = 0;
    this.winner = null;
    this.fireworkTimer = 0;

    playerState.redScore = 0;
    playerState.blueScore = 0;
    playerState.inPlane = false;
    playerState.inTurret = false;
    playerState.inSafeZone = false;
    playerState.hp = playerState.maxHp;

    this.clearTracersAndBursts();
    this.map.resetDynamicProps();
    this.planes.reset();
    this.turrets.reset();
    this.teamAI.reset();

    this.callbacks.onVehicleModeChange?.('none', null);
    this.callbacks.onBanner?.(
      'RED VS BLUE: RUNWAY SKY WAR!',
      'First to 25 KOs wins! Fly the Red Plane or blast from the Gatling Turret!',
      '#ff5252'
    );
  }

  public getRedSpawnPoint(): { position: THREE.Vector3; yaw: number } {
    return {
      position: this.map.data.redSpawnPos.clone(),
      yaw: this.map.data.redSpawnYaw
    };
  }

  public getColliders(): ColliderBox[] {
    return this.map.data.colliders;
  }

  public getInteractables(): InteractableTarget[] {
    return [
      ...this.map.data.interactables,
      ...this.planes.getInteractables(),
      ...this.turrets.getInteractables()
    ];
  }

  public getDamageTargets(): DamageTarget[] {
    const out: DamageTarget[] = [
      ...this.teamAI.getDamageTargets(),
      ...this.planes.getDamageTargets()
    ];

    // Destructible Red & Blue Radar Towers (dive-bomb or strafe for +5 PTS!)
    for (const radar of this.map.data.radarTowers) {
      if (!radar.alive) continue;
      out.push({
        id: radar.id,
        kind: 'target_dummy',
        team: radar.team,
        position: radar.position,
        radius: 5.2,
        hp: radar.hp,
        maxHp: radar.maxHp,
        alive: radar.alive,
        onHit: (damage, hitPos, source) => {
          this.damageRadarTower(radar.id, damage, hitPos, source);
        }
      });
    }

    // Explosive Red Cartoon TNT Barrels on the Skybridges & Crystal Island!
    for (const barrel of this.map.data.tntBarrels) {
      if (!barrel.alive) continue;
      out.push({
        id: barrel.id,
        kind: 'target_dummy',
        team: 'neutral',
        position: barrel.position,
        radius: 1.35,
        hp: 10,
        maxHp: 10,
        alive: barrel.alive,
        onHit: (_damage, _hitPos, source) => {
          this.detonateTntBarrel(barrel.id, source);
        }
      });
    }

    return out;
  }

  public triggerAfterburner(duration = 2.6): boolean {
    const ok = this.planes.triggerPlayerAfterburner(duration);
    if (ok) {
      this.callbacks.onAfterburnerChange?.(true);
      this.callbacks.onPlaySound?.('plane_liftoff');
      this.callbacks.onBanner?.('AFTERBURNER BOOST!', 'HOLD ON TIGHT — MAXIMUM THRUST!', '#ff6d00');
    }
    return ok;
  }

  public fireTurretBurst(): boolean {
    const turret = this.turrets.getPlayerTurret();
    if (!turret) return false;
    turret.fireBurstOnce({
      onFireProjectile: (ev) => this.spawnTracer(ev),
      onSound: (name, pos) => this.callbacks.onPlaySound?.(name, pos),
      onHaptic: (i, d) => this.callbacks.onHaptic?.(i, d)
    });
    return true;
  }

  public detonateNearestTnt(nearPos?: THREE.Vector3): boolean {
    let best = this.map.data.tntBarrels.find((b) => b.alive) ?? null;
    if (nearPos) {
      let bestDist = Infinity;
      for (const b of this.map.data.tntBarrels) {
        if (!b.alive) continue;
        const d = b.position.distanceTo(nearPos);
        if (d < bestDist) {
          bestDist = d;
          best = b;
        }
      }
    }
    if (!best) return false;
    this.detonateTntBarrel(best.id, 'player');
    return true;
  }

  private lastPlayerState: PlayerState | null = null;

  private damageRadarTower(
    radarId: string,
    damage: number,
    hitPos: THREE.Vector3,
    source: ProjectileOwner | 'explosion'
  ): void {
    const radar = this.map.data.radarTowers.find((r) => r.id === radarId);
    if (!radar || !radar.alive) return;
    if (radar.team === 'red' && (source === 'player' || source === 'red')) return;
    if (radar.team === 'blue' && source === 'blue') return;

    radar.hp = Math.max(0, radar.hp - damage);
    const ratio = Math.max(0.01, radar.hp / radar.maxHp);
    radar.hpBarFill.scale.x = ratio;
    radar.hpBarFill.position.x = -(1 - ratio) * 2.75;
    this.spawnBurst(hitPos, 0xffd54f, 6);

    if (radar.hp <= 0) {
      radar.alive = false;
      radar.respawnTimer = 25.0;
      radar.root.visible = false;

      // MASSIVE multi-stage Radar Tower explosion!
      this.spawnBurst(radar.position, 0xff6d00, 28);
      this.spawnBurst(radar.position.clone().add(new THREE.Vector3(0, 3, 0)), 0xffeb3b, 20);
      this.callbacks.onVFXBurst?.(radar.position, 0xff6d00, 'explosion');
      this.callbacks.onPlaySound?.('explosion', radar.position);
      this.callbacks.onScreenShake?.(0.55, 0.45);
      this.callbacks.onHaptic?.(0.95, 240);

      if (this.lastPlayerState) {
        if (radar.team === 'blue') {
          this.addScore('red', 5, this.lastPlayerState);
          this.lastPlayerState.crystals += 60;
          this.callbacks.onBanner?.(
            'BLUE RADAR TOWER DESTROYED!',
            'DIRECT HIT! +5 TEAM POINTS & +60 CRYSTALS!',
            '#ffd54f'
          );
        } else {
          this.addScore('blue', 3, this.lastPlayerState);
        }
      }
    }
  }

  private detonateTntBarrel(barrelId: string, source: ProjectileOwner | 'explosion'): void {
    const barrel = this.map.data.tntBarrels.find((b) => b.id === barrelId);
    if (!barrel || !barrel.alive) return;
    barrel.alive = false;
    barrel.respawnTimer = 14.0;
    barrel.mesh.visible = false;

    this.callbacks.onPlaySound?.('explosion', barrel.position);
    this.callbacks.onScreenShake?.(0.42, 0.35);
    this.callbacks.onHaptic?.(0.8, 160);
    this.handleExplosion(
      barrel.position.clone(),
      12.5,
      115,
      source === 'blue' ? 'blue' : 'explosion'
    );
  }

  public getVehicleMode(): VehicleMode {
    if (this.planes.getPlayerPlane()) return 'plane';
    if (this.turrets.getPlayerTurret()) return 'turret';
    return 'none';
  }

  public getVehicleSeatMatrix(): THREE.Matrix4 | null {
    const plane = this.planes.getPlayerPlane();
    if (plane) {
      return plane.getSeatMatrix(this.seatMatrixCache);
    }
    const turret = this.turrets.getPlayerTurret();
    if (turret) {
      return turret.getSeatMatrix(this.seatMatrixCache);
    }
    return null;
  }

  public getPlaneTelemetry(): {
    speed: number;
    altitude: number;
    onGround: boolean;
    boostRemaining: number;
  } | null {
    const plane = this.planes.getPlayerPlane();
    if (!plane) return null;
    return {
      speed: Math.round(plane.speed),
      altitude: Math.max(0, Math.round(plane.position.y)),
      onGround: plane.onGround,
      boostRemaining: plane.boostTimer
    };
  }

  public isParachuting(): boolean {
    return this.planes.isParachuting();
  }

  public getMatchState(): SkyWarMatchState {
    return {
      active: this.active,
      redScore: this.redScore,
      blueScore: this.blueScore,
      scoreLimit: this.scoreLimit,
      winner: this.winner,
      vehicleMode: this.getVehicleMode(),
      parachuting: this.planes.isParachuting()
    };
  }

  // ------------------------------------------------------------------
  // VEHICLE INTERACTION & DIRECT HELPERS (great for VR, Desktop & QA!)
  // ------------------------------------------------------------------
  public handleInteract(target: InteractableTarget, playerState: PlayerState): boolean {
    if (target.kind === 'plane') {
      const planeId = (target.payload?.planeId as string) ?? target.id;
      return this.boardPlane(planeId, playerState);
    }
    if (target.kind === 'turret') {
      const turretId = (target.payload?.turretId as string) ?? target.id;
      return this.enterTurret(turretId, playerState);
    }
    return false;
  }

  public boardRedPlane(playerState: PlayerState): boolean {
    // Ensure Red Plane is alive and ready if invoked via quick-board hook
    if (!this.planes.redPlane.alive) {
      this.planes.redPlane.resetToRunway();
    }
    return this.boardPlane(this.planes.redPlane.id, playerState);
  }

  public boardPlane(planeId: string, playerState: PlayerState): boolean {
    if (this.getVehicleMode() !== 'none') {
      this.exitVehicle(playerState);
    }
    const plane = this.planes.boardPlane(planeId, 'player');
    if (!plane) return false;

    playerState.inPlane = true;
    playerState.inTurret = false;
    const mat = plane.getSeatMatrix(this.seatMatrixCache);
    this.callbacks.onVehicleModeChange?.('plane', mat);
    this.callbacks.onPlaySound?.('plane_board', plane.position);
    this.callbacks.onBanner?.(
      'RED BIPLANE COCKPIT!',
      'Hold W / Shift (or Stick Up) to Take Off! Click = Twin Cannons | G/A = Sky Bomb | E = Bail Out',
      '#ff7043'
    );
    return true;
  }

  public enterNearestTurret(playerState: PlayerState, playerPos?: THREE.Vector3): boolean {
    let chosen = this.turrets.getById('turret_red') ?? this.turrets.turrets[0];
    if (playerPos) {
      let bestDist = Infinity;
      for (const t of this.turrets.turrets) {
        // Allow player to take over Red ally turret or any empty turret
        if (t.occupant !== null && t.occupantTeam === 'blue') continue;
        const d = t.root.position.distanceTo(playerPos);
        if (d < bestDist) {
          bestDist = d;
          chosen = t;
        }
      }
    }
    if (!chosen) return false;
    return this.enterTurret(chosen.id, playerState);
  }

  public enterTurret(turretId: string, playerState: PlayerState): boolean {
    const turret = this.turrets.getById(turretId);
    if (!turret) return false;

    // If a friendly Red bot is sitting in the turret, politely vacate it for the player!
    if (turret.occupant && turret.occupant !== 'player' && turret.occupantTeam === 'red') {
      this.teamAI.releaseTurretIfBot(turret);
    }
    if (turret.occupant !== null && turret.occupant !== 'player') return false;

    if (this.getVehicleMode() !== 'none') {
      this.exitVehicle(playerState);
    }

    if (!this.turrets.enterTurret(turretId, 'player', 'red')) return false;

    playerState.inTurret = true;
    playerState.inPlane = false;
    const mat = turret.getSeatMatrix(this.seatMatrixCache);
    this.callbacks.onVehicleModeChange?.('turret', mat);
    this.callbacks.onPlaySound?.('turret_swivel', turret.root.position);
    this.callbacks.onBanner?.(
      '6-BARREL GATLING TURRET!',
      'Aim & Hold Fire to unleash tracers! Press E / Grip to exit.',
      '#ffd54f'
    );
    return true;
  }

  public exitVehicle(playerState: PlayerState): THREE.Vector3 | null {
    if (this.planes.getPlayerPlane()) {
      const res = this.planes.ejectPlayer();
      playerState.inPlane = false;
      playerState.inTurret = false;
      if (res) {
        this.callbacks.onVehicleModeChange?.('none', null, res.ejectPos);
        if (res.parachuting) {
          this.callbacks.onBanner?.('PARACHUTE DEPLOYED!', 'Gliding safely back to the canyon!', '#00e5ff');
        }
        return res.ejectPos;
      }
    }

    if (this.turrets.getPlayerTurret()) {
      const exitPos = this.turrets.ejectPlayer();
      playerState.inTurret = false;
      playerState.inPlane = false;
      if (exitPos) {
        this.callbacks.onVehicleModeChange?.('none', null, exitPos);
        return exitPos;
      }
    }
    return null;
  }

  public update(
    dt: number,
    time: number,
    input: InputState,
    playerState: PlayerState,
    playerPos: THREE.Vector3,
    playerAimRay: AimRay | null
  ): void {
    if (!this.active) return;
    this.lastPlayerState = playerState;

    const clampedDt = Math.min(dt, 0.05);

    // Handle exiting Plane or Turret!
    if (input.exitVehicleJustPressed && this.getVehicleMode() !== 'none') {
      this.exitVehicle(playerState);
    }

    // Animate Twin-Island Canyon Arena (runway chase lights, flags, windsocks, clouds, sky rings)
    this.map.update(clampedDt, time);

    const allTargets = this.getDamageTargets();
    const redTargets = allTargets.filter((t) => t.team === 'red');
    const blueTargets = allTargets.filter((t) => t.team === 'blue');

    // Update Biplanes (Player takeoff/flight + Blue Ace Pilot dogfighting!)
    this.planes.update(
      clampedDt,
      time,
      input,
      playerPos,
      this.map.data.skyRings,
      redTargets,
      blueTargets,
      {
        onFireProjectile: (ev) => this.spawnTracer(ev),
        onBombExplode: (pos, radius, damage, team) =>
          this.handleExplosion(pos, radius, damage, team === 'red' ? 'player' : 'blue'),
        onPlaneDestroyed: (plane, killer) => this.handlePlaneDestroyed(plane, killer, playerState),
        onLiftoff: () => {
          this.callbacks.onBanner?.(
            'LIFTOFF! FLY THROUGH SKY RINGS!',
            'Boost speed & score bonus points through the glowing rings!',
            '#ffd54f'
          );
        },
        onSkyRingPass: (_plane, ring) => {
          playerState.crystals += 15;
          this.addScore('red', 1, playerState);
          this.spawnBurst(ring.position, ring.baseColor, 14);
          this.callbacks.onVFXBurst?.(ring.position, ring.baseColor, 'ring');
          this.callbacks.onPlaySound?.('crystal_pickup', ring.position);
          this.callbacks.onBanner?.('SKY RING BOOST!', '+15 CRYSTALS & +1 TEAM POINT!', '#00e5ff');
        },
        onAfterburner: (active) => this.callbacks.onAfterburnerChange?.(active),
        onSound: (name, pos) => this.callbacks.onPlaySound?.(name, pos),
        onHaptic: (i, d) => this.callbacks.onHaptic?.(i, d)
      }
    );

    // Update Sittable 6-Barrel Gatling Turrets!
    this.turrets.update(clampedDt, time, input, playerAimRay, {
      onFireProjectile: (ev) => this.spawnTracer(ev),
      onSound: (name, pos) => this.callbacks.onPlaySound?.(name, pos),
      onHaptic: (i, d) => this.callbacks.onHaptic?.(i, d)
    });

    // Update Red & Blue Legless Monk Plush Bots!
    this.teamAI.update(
      clampedDt,
      time,
      playerPos,
      playerState.hp > 0,
      this.planes,
      this.turrets,
      {
        onFireProjectile: (ev) => this.spawnTracer(ev),
        onBotKilled: (bot, killer, wasInTurret, turretId) =>
          this.handleBotKilled(bot, killer, wasInTurret, turretId, playerState),
        onBotPop: (pos, team) => {
          // Colorful plushie stuffing puffs + confetti stars at end of spin-launch KO!
          this.spawnBurst(pos, 0xfff8e1, 10);
          this.spawnBurst(pos, team === 'blue' ? 0x40c4ff : 0xff5252, 8);
          this.callbacks.onVFXBurst?.(pos, 0xffd54f, 'ko');
        },
        onSmokeThrow: (pos) => this.callbacks.onSmokeThrow?.(pos),
        onSound: (name, pos) => this.callbacks.onPlaySound?.(name, pos),
        isObscuredBySmoke: this.callbacks.isObscuredBySmoke
      }
    );

    // Update active glowing tracers & cartoon explosion bursts
    this.updateTracers(clampedDt, allTargets, playerPos, playerState);
    this.updateBursts(clampedDt);

    // Sync HUD score fields
    playerState.redScore = this.redScore;
    playerState.blueScore = this.blueScore;
    playerState.inPlane = this.planes.getPlayerPlane() !== null;
    playerState.inTurret = this.turrets.getPlayerTurret() !== null;

    // Victory fireworks celebration over the canyon!
    if (this.winner !== null) {
      this.fireworkTimer -= clampedDt;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 0.55;
        const fwPos = new THREE.Vector3(
          (Math.random() - 0.5) * 60,
          24 + Math.random() * 22,
          (Math.random() - 0.5) * 60
        );
        const colors = [0xff5252, 0xffd54f, 0x00e5ff, 0x76ff03, 0xe040fb];
        const col = colors[Math.floor(Math.random() * colors.length)];
        this.spawnBurst(fwPos, col, 16);
        this.callbacks.onVFXBurst?.(fwPos, col, 'ko');
      }
    }
  }

  private spawnTracer(ev: ProjectileEvent): void {
    if (this.tracers.length > 90) {
      const old = this.tracers.shift()!;
      this.root.remove(old.mesh);
      (old.mesh.material as THREE.Material).dispose();
    }

    const mat = new THREE.MeshBasicMaterial({ color: ev.color });
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    mesh.position.copy(ev.origin);
    mesh.lookAt(ev.origin.clone().add(ev.direction));
    this.root.add(mesh);

    this.tracers.push({
      mesh,
      pos: ev.origin.clone(),
      vel: ev.direction.clone().multiplyScalar(ev.speed),
      damage: ev.damage,
      owner: ev.owner,
      radius: ev.radius ?? 0.35,
      life: 2.2
    });
  }

  private updateTracers(
    dt: number,
    targets: DamageTarget[],
    playerPos: THREE.Vector3,
    playerState: PlayerState
  ): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      tr.pos.addScaledVector(tr.vel, dt);
      tr.mesh.position.copy(tr.pos);

      let hit = tr.life <= 0 || tr.pos.y <= 0.2;

      // Check hits against Bots & Planes
      if (!hit) {
        for (const tgt of targets) {
          if (!tgt.alive) continue;
          // Skip friendly targets
          if ((tr.owner === 'player' || tr.owner === 'red') && tgt.team === 'red') continue;
          if (tr.owner === 'blue' && tgt.team === 'blue') continue;

          if (tr.pos.distanceTo(tgt.position) <= tgt.radius + tr.radius) {
            tgt.onHit(tr.damage, tr.pos.clone(), tr.owner);
            this.spawnBurst(tr.pos, tr.owner === 'blue' ? 0x40c4ff : 0xffd54f, 4);
            this.callbacks.onVFXBurst?.(tr.pos, 0xffd54f, 'hit');
            hit = true;
            break;
          }
        }
      }

      // Check Blue tracer hits against Player (when not invincible)
      if (!hit && tr.owner === 'blue' && playerState.hp > 0) {
        const hitRad = playerState.inPlane ? 2.4 : 1.1;
        if (tr.pos.distanceTo(playerPos) <= hitRad + tr.radius) {
          this.callbacks.onPlayerDamage?.(tr.damage, tr.pos);
          hit = true;
        }
      }

      if (hit) {
        this.root.remove(tr.mesh);
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  private handleExplosion(
    pos: THREE.Vector3,
    radius: number,
    damage: number,
    source: ProjectileOwner | 'explosion'
  ): void {
    this.spawnBurst(pos, 0xff6d00, 18);
    this.spawnBurst(pos, 0xffeb3b, 12);
    this.callbacks.onVFXBurst?.(pos, 0xff6d00, 'explosion');

    const targets = this.getDamageTargets();
    for (const tgt of targets) {
      if (!tgt.alive) continue;
      if (source === 'player' && tgt.team === 'red') continue;
      const dist = tgt.position.distanceTo(pos);
      if (dist <= radius + tgt.radius) {
        const falloff = 1 - Math.min(0.65, dist / (radius + tgt.radius));
        tgt.onHit(Math.round(damage * falloff), pos, source);
      }
    }
  }

  private handlePlaneDestroyed(
    plane: FighterPlane,
    killer: ProjectileOwner | 'explosion',
    playerState: PlayerState
  ): void {
    this.spawnBurst(plane.position, 0xff5252, 22);
    this.spawnBurst(plane.position, 0xffd54f, 16);
    this.callbacks.onVFXBurst?.(plane.position, 0xff6d00, 'explosion');
    this.callbacks.onPlaySound?.('explosion', plane.position);

    // If player was inside the Red plane, eject them safely!
    if (playerState.inPlane && plane.team === 'red') {
      playerState.inPlane = false;
      this.callbacks.onVehicleModeChange?.('none', null, this.map.data.redSpawnPos.clone());
    }

    // Also KO any AI pilot inside the plane
    this.teamAI.handlePlaneDestroyed(plane, killer);

    if (plane.team === 'blue') {
      this.addScore('red', 2, playerState);
      if (killer === 'player') {
        playerState.crystals += 35;
        this.callbacks.onPlayerKill?.(plane.position, 35);
        this.callbacks.onBanner?.(
          'SHOT DOWN BLUE ACE PLANE!',
          '+2 TEAM POINTS & +35 CRYSTALS! Respawns on Blue Runway in 8s.',
          '#ffd54f'
        );
      }
    } else {
      this.addScore('blue', 1, playerState);
    }
  }

  private handleBotKilled(
    bot: SkyWarBot,
    killer: ProjectileOwner | 'explosion',
    wasInTurret: boolean,
    turretId: string | null,
    playerState: PlayerState
  ): void {
    const burstColor = bot.team === 'blue' ? 0x40c4ff : 0xff5252;
    this.spawnBurst(bot.position.clone().add(new THREE.Vector3(0, 1.2, 0)), burstColor, 12);
    this.callbacks.onVFXBurst?.(bot.position, burstColor, 'ko');
    this.callbacks.onPlaySound?.('zombie_ko', bot.position);

    if (bot.team === 'blue') {
      this.addScore('red', 1, playerState);

      if (killer === 'player' || killer === 'explosion') {
        this.callbacks.onPlayerKill?.(bot.position, 15);

        // NOLAN'S SIGNATURE AUTO-STEAL GATLING RULE!
        // Killing a Blue Turret Gunner seated in a Gatling Turret (or crowned turret specialist)
        // AUTOMATICALLY grants the Portable Monk Brass Gatling Gun straight into the player's hands!
        if (wasInTurret || bot.role === 'turret') {
          this.grantStolenGatling(playerState, turretId ?? 'turret_blue', bot.position);
        } else if (bot.carryingWeapon) {
          this.callbacks.onLootDrop?.(
            bot.position.clone().add(new THREE.Vector3(0, 0.7, 0)),
            bot.carryingWeapon
          );
        }
      }
    } else {
      this.addScore('blue', 1, playerState);
    }
  }

  public grantStolenGatling(
    playerState: PlayerState,
    turretId: string,
    pos: THREE.Vector3
  ): void {
    playerState.hasGatlingBonus = true;
    playerState.activeWeapon = 'monk_gatling';
    playerState.weaponTier = Math.max(playerState.weaponTier, 5);
    playerState.upgradedGunCopies = 3;
    playerState.killsWithCurrentCopy = 0;
    playerState.shells = Math.max(playerState.shells, 60);

    this.callbacks.onEnemyGatlingKilled?.(turretId, pos);
    this.callbacks.onPlaySound?.('upgrade_fanfare', pos);
    this.callbacks.onHaptic?.(0.95, 220);
    this.callbacks.onBanner?.(
      'STOLE THE GATLING GUN!',
      'Nolan Rule Activated: Portable 6-Barrel Monk Gatling Equipped!',
      '#ffd54f'
    );
  }

  private addScore(team: 'red' | 'blue', points: number, playerState: PlayerState): void {
    if (this.winner !== null) return;
    if (team === 'red') {
      this.redScore = Math.min(this.scoreLimit, this.redScore + points);
    } else {
      this.blueScore = Math.min(this.scoreLimit, this.blueScore + points);
    }
    playerState.redScore = this.redScore;
    playerState.blueScore = this.blueScore;

    if (this.redScore >= this.scoreLimit) {
      this.winner = 'red';
      playerState.crystals += 100;
      this.callbacks.onPlaySound?.('victory');
      this.callbacks.onBanner?.(
        'RED TEAM WINS SKY WAR!',
        `Final Score ${this.redScore} - ${this.blueScore} | +100 BONUS CRYSTALS!`,
        '#ffd54f'
      );
      this.callbacks.onMatchEnd?.('red', this.redScore, this.blueScore);
    } else if (this.blueScore >= this.scoreLimit) {
      this.winner = 'blue';
      playerState.crystals += 40;
      this.callbacks.onBanner?.(
        'BLUE TEAM WINS THIS ROUND!',
        `Final Score ${this.redScore} - ${this.blueScore} | +40 Crystals — Rematch Ready!`,
        '#40c4ff'
      );
      this.callbacks.onMatchEnd?.('blue', this.redScore, this.blueScore);
    }
  }

  private spawnBurst(pos: THREE.Vector3, color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.bursts.length > 80) {
        const old = this.bursts.shift()!;
        this.root.remove(old.mesh);
        (old.mesh.material as THREE.Material).dispose();
      }
      const mat = new THREE.MeshBasicMaterial({ color });
      const mesh = new THREE.Mesh(this.burstGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(0.6 + Math.random() * 0.8);
      this.root.add(mesh);

      this.tmpDir
        .set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(6 + Math.random() * 14);

      this.bursts.push({
        mesh,
        vel: this.tmpDir.clone(),
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9
      });
    }
  }

  private updateBursts(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.root.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
      } else {
        b.vel.y -= 16 * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.rotation.x += dt * 7;
        b.mesh.rotation.y += dt * 5;
        b.mesh.scale.setScalar(Math.max(0.05, (b.life / b.maxLife) * 1.1));
      }
    }
  }

  private clearTracersAndBursts(): void {
    for (const tr of this.tracers) {
      this.root.remove(tr.mesh);
      (tr.mesh.material as THREE.Material).dispose();
    }
    this.tracers.length = 0;

    for (const b of this.bursts) {
      this.root.remove(b.mesh);
      (b.mesh.material as THREE.Material).dispose();
    }
    this.bursts.length = 0;
  }
}
