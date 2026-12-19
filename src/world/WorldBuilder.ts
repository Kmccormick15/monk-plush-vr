import * as THREE from 'three';
import type {
  ColliderBox,
  DamageTarget,
  GameMode,
  InteractableTarget,
  PlayerState
} from '../types';
import { AdventureZones } from './AdventureZones';
import { BossArena } from './BossArena';
import { CollisionWorld } from './CollisionWorld';
import {
  MountainHub,
  type BeachBallState,
  type CrystalNode,
  type MirrorPose
} from './MountainHub';

export type { BeachBallState, MirrorPose };

export interface SpawnPose {
  position: THREE.Vector3;
  yaw: number;
}

/**
 * Top-level World facade for MONK PLUSH VR (V2 Epiphany Overhaul).
 * Manages switching active worlds (Mountain Hub Playground + Seamless Adventure,
 * Crystal Volcano Zombie Arena, Level 100 Void Crown Boss Arena, and SkyWar backdrop),
 * sky dome & clouds, lighting, CollisionWorld, collectible crystals, TNT spawn points,
 * interactive Hub Beach Ball & Crystal Hoop, Slap-Launch Cannon, Live Mirror,
 * checkpoints, tutorial targets, and Safe Zone queries.
 */
export class WorldBuilder {
  public readonly root = new THREE.Group();
  public readonly hub: MountainHub;
  public readonly adventure: AdventureZones;
  public readonly bossArena: BossArena;
  public readonly collisionWorld: CollisionWorld;

  private readonly scene: THREE.Scene;
  private activeMode: GameMode = 'hub';
  private externalColliders: ColliderBox[] = [];

  // Lighting & Sky
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private skyGeo: THREE.SphereGeometry;
  private cloudGroup = new THREE.Group();
  private clouds: { mesh: THREE.Group; speed: number; baseY: number; phase: number }[] = [];

  private triggeredCheckpoints = new Set<number>();
  private onCheckpointReached?: (level: 33 | 50 | 90, pos: THREE.Vector3) => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'MonkPlushWorldRoot';
    this.scene.add(this.root);

    this.collisionWorld = new CollisionWorld();

    // 1. Crisp, cheerful Quest-3-friendly lighting (only 2 lights total!)
    this.hemiLight = new THREE.HemisphereLight(0xc8f0ff, 0x628c52, 1.05);
    this.hemiLight.position.set(0, 60, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff8e7, 1.35);
    this.sunLight.position.set(45, 75, 35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 55;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // 2. Soft vertex-colored cartoon Sky Dome + Fluffy Drifting Clouds
    this.skyGeo = new THREE.SphereGeometry(280, 20, 14);
    this.skyDome = new THREE.Mesh(
      this.skyGeo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      })
    );
    this.scene.add(this.skyDome);
    this.applySkyPalette(0x38a6ff, 0xa8ecff, 0xfff3d6);
    this.buildCartoonClouds();

    // 3. Build all world spaces
    this.hub = new MountainHub();
    this.adventure = new AdventureZones();
    this.bossArena = new BossArena();

    this.root.add(this.hub.group);
    this.root.add(this.adventure.adventureGroup);
    this.root.add(this.adventure.zombieArenaGroup);
    this.root.add(this.bossArena.group);

    this.setActiveMode('hub');
  }

  private applySkyPalette(
    zenithHex: number,
    horizonHex: number,
    groundHex: number
  ): void {
    const pos = this.skyGeo.attributes.position;
    let colorAttr = this.skyGeo.attributes.color as THREE.BufferAttribute | undefined;
    if (!colorAttr) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      this.skyGeo.setAttribute('color', colorAttr);
    }

    const cZenith = new THREE.Color(zenithHex);
    const cHorizon = new THREE.Color(horizonHex);
    const cGround = new THREE.Color(groundHex);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 280;
      if (y >= 0) {
        const t = Math.pow(y, 0.65);
        tmp.copy(cHorizon).lerp(cZenith, t);
      } else {
        const t = Math.min(1, -y * 2.2);
        tmp.copy(cHorizon).lerp(cGround, t);
      }
      colorAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    colorAttr.needsUpdate = true;
  }

  private buildCartoonClouds(): void {
    this.cloudGroup.name = 'CartoonClouds';
    this.scene.add(this.cloudGroup);

    const cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0xdff6ff,
      emissiveIntensity: 0.25
    });
    const puffGeo = new THREE.SphereGeometry(1, 9, 7);

    const cloudConfigs = [
      { x: -65, y: 58, z: -40, s: 7.5, speed: 1.4 },
      { x: 55, y: 62, z: -85, s: 9.0, speed: 1.1 },
      { x: -35, y: 72, z: -150, s: 10.0, speed: 1.5 },
      { x: 75, y: 66, z: -195, s: 8.5, speed: 1.2 },
      { x: -80, y: 55, z: 35, s: 7.0, speed: 1.3 },
      { x: 60, y: 52, z: 45, s: 8.0, speed: 1.0 },
      { x: 10, y: 78, z: -260, s: 11.0, speed: 1.6 },
      { x: -10, y: 64, z: -10, s: 6.5, speed: 1.25 }
    ];

    cloudConfigs.forEach((cfg, idx) => {
      const cg = new THREE.Group();
      const offsets: [number, number, number, number][] = [
        [0, 0, 0, 1.0],
        [-0.95, -0.15, 0.1, 0.72],
        [0.95, -0.12, -0.1, 0.78],
        [0.3, 0.38, 0.15, 0.65]
      ];
      for (const [ox, oy, oz, r] of offsets) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set(ox * cfg.s, oy * cfg.s, oz * cfg.s);
        puff.scale.set(r * cfg.s, r * cfg.s * 0.62, r * cfg.s * 0.8);
        cg.add(puff);
      }
      cg.position.set(cfg.x, cfg.y, cfg.z);
      this.cloudGroup.add(cg);
      this.clouds.push({
        mesh: cg,
        speed: cfg.speed,
        baseY: cfg.y,
        phase: idx * 1.3
      });
    });
  }

  public setActiveMode(mode: GameMode): void {
    this.activeMode = mode;

    const showMountain = mode === 'hub' || mode === 'adventure';
    this.hub.group.visible = showMountain;
    this.adventure.adventureGroup.visible = showMountain;
    this.adventure.zombieArenaGroup.visible = mode === 'zombies';
    this.bossArena.group.visible = mode === 'boss';
    this.cloudGroup.visible = mode !== 'boss';

    if (mode === 'boss') {
      this.applySkyPalette(0x140630, 0x45167d, 0x0b031a);
      this.scene.background = new THREE.Color(0x1a0838);
      this.scene.fog = new THREE.Fog(0x2e0f59, 80, 235);
      this.hemiLight.color.setHex(0xe2c4ff);
      this.hemiLight.groundColor.setHex(0x47266e);
      this.hemiLight.intensity = 1.18;
      this.sunLight.color.setHex(0xffe082);
      this.sunLight.intensity = 1.38;
    } else if (mode === 'zombies') {
      // Vibrant Crystal Volcano twilight sky (warm sunset magma glow + glowing twilight sky!)
      this.applySkyPalette(0x3a205c, 0xd96b38, 0x3b1f2b);
      this.scene.background = new THREE.Color(0x5c2c46);
      this.scene.fog = new THREE.Fog(0x823e3e, 95, 250);
      this.hemiLight.color.setHex(0xffe0b2);
      this.hemiLight.groundColor.setHex(0x6e4234);
      this.hemiLight.intensity = 1.35;
      this.sunLight.color.setHex(0xfff3d6);
      this.sunLight.intensity = 1.55;
    } else {
      // Bright, joyful Pixar-vibrant sunny sky for Hub, Adventure, and Red vs Blue Sky War!
      this.applySkyPalette(0x2294ff, 0x9cecff, 0xebfbff);
      this.scene.background = new THREE.Color(0x66c7ff);
      this.scene.fog = new THREE.Fog(0xb5ebff, 120, 360);
      this.hemiLight.color.setHex(0xdcf6ff);
      this.hemiLight.groundColor.setHex(0x6d9959);
      this.hemiLight.intensity = 1.15;
      this.sunLight.color.setHex(0xfff9e6);
      this.sunLight.intensity = 1.42;
    }

    this.rebuildActiveColliders();
  }

  public getActiveMode(): GameMode {
    return this.activeMode;
  }

  public setExternalColliders(boxes: ColliderBox[]): void {
    this.externalColliders = boxes.slice();
    this.rebuildActiveColliders();
  }

  private rebuildActiveColliders(): void {
    const active = this.getColliders();
    this.collisionWorld.setColliders(active);
  }

  public getCollisionWorld(): CollisionWorld {
    return this.collisionWorld;
  }

  public getColliders(): ColliderBox[] {
    if (this.activeMode === 'hub' || this.activeMode === 'adventure') {
      return [
        ...this.hub.colliders,
        ...this.adventure.getActiveAdventureColliders(),
        ...this.externalColliders
      ];
    }
    if (this.activeMode === 'zombies') {
      return [...this.adventure.zombieArenaColliders, ...this.externalColliders];
    }
    if (this.activeMode === 'boss') {
      return [...this.bossArena.colliders, ...this.externalColliders];
    }
    return this.externalColliders.slice();
  }

  /**
   * Updates Zone 1, 2, or 3 Laser Barrier Gate counter & lock state.
   * Immediately refreshes CollisionWorld whenever a gate unlocks or relocks!
   */
  public setZoneGateState(
    zoneIndex: 1 | 2 | 3,
    remainingZombies: number,
    unlocked: boolean
  ): void {
    const lockChanged = this.adventure.setZoneGateState(
      zoneIndex,
      remainingZombies,
      unlocked
    );
    if (lockChanged && (this.activeMode === 'hub' || this.activeMode === 'adventure')) {
      this.rebuildActiveColliders();
    }
  }

  public getGateStates(): {
    zone1Open: boolean;
    zone2Open: boolean;
    zone3Open: boolean;
    zone1Remaining: number;
    zone2Remaining: number;
    zone3Remaining: number;
  } {
    const g1 = this.adventure.zoneGates[0];
    const g2 = this.adventure.zoneGates[1];
    const g3 = this.adventure.zoneGates[2];
    return {
      zone1Open: g1 ? g1.unlocked : true,
      zone2Open: g2 ? g2.unlocked : true,
      zone3Open: g3 ? g3.unlocked : true,
      zone1Remaining: g1 ? g1.remaining : 0,
      zone2Remaining: g2 ? g2.remaining : 0,
      zone3Remaining: g3 ? g3.remaining : 0
    };
  }

  /**
   * Returns spawn points strictly inside Zone 1, Zone 2, or Zone 3 (in front of that zone's Gate).
   */
  public getZoneZombieSpawnPoints(zoneIndex: 1 | 2 | 3): THREE.Vector3[] {
    const all = this.adventure.adventureZombieSpawns;
    if (zoneIndex === 1) return all.slice(0, 8).map((v) => v.clone());
    if (zoneIndex === 2) return all.slice(8, 16).map((v) => v.clone());
    return all.slice(16).map((v) => v.clone());
  }

  public setOnPhysicalPadHit(
    cb: (padId: string, pos: THREE.Vector3) => void
  ): void {
    this.hub.setOnPhysicalPadHit(cb);
    this.adventure.setOnPhysicalPadHit(cb);
  }

  public pressPhysicalButton(padId: string): void {
    this.hub.pressButton(padId);
    this.adventure.pressButton(padId);
  }

  public setMusicVisualState(enabled: boolean): void {
    this.hub.setMusicVisualState(enabled);
  }

  private getActiveCrystalNodes(): CrystalNode[] {
    if (this.activeMode === 'hub' || this.activeMode === 'adventure') {
      return [...this.hub.crystalNodes, ...this.adventure.adventureCrystals];
    }
    if (this.activeMode === 'zombies') {
      return this.adventure.zombieArenaCrystals;
    }
    if (this.activeMode === 'boss') {
      return this.bossArena.crystalNodes;
    }
    return [];
  }

  public getInteractables(): InteractableTarget[] {
    let raw: InteractableTarget[] = [];
    if (this.activeMode === 'hub' || this.activeMode === 'adventure') {
      raw = [...this.hub.interactables, ...this.adventure.adventureInteractables];
    } else if (this.activeMode === 'zombies') {
      raw = this.adventure.zombieArenaInteractables;
    } else if (this.activeMode === 'boss') {
      raw = this.bossArena.interactables;
    }

    const crystals = this.getActiveCrystalNodes();
    const collectedIds = new Set<string>();
    for (const c of crystals) {
      if (c.collected) collectedIds.add(c.id);
    }

    const warpActive = this.hub.isWarpCheckpointActive();
    return raw.filter((item) => {
      if (item.kind === 'crystal' && collectedIds.has(item.id)) return false;
      if (item.id === 'hub_warp_checkpoint' && !warpActive) return false;
      return true;
    });
  }

  public getDamageTargets(): DamageTarget[] {
    if (this.activeMode === 'hub' || this.activeMode === 'adventure') {
      return [
        ...this.hub.getDamageTargets(),
        ...this.adventure.getAdventureDamageTargets()
      ];
    }
    return [];
  }

  public getSpawnPoints(): Record<GameMode, SpawnPose> {
    return {
      hub: { position: new THREE.Vector3(0, 1.5, 9), yaw: 0 },
      adventure: { position: new THREE.Vector3(0, 1.5, -26), yaw: 0 },
      zombies: { position: new THREE.Vector3(0, 5.4, 21), yaw: 0 },
      boss: { position: this.bossArena.playerSpawn.clone(), yaw: 0 },
      skywar: { position: new THREE.Vector3(0, 2.0, 75), yaw: 0 }
    };
  }

  public getSpawnPoint(
    mode: GameMode = this.activeMode,
    checkpointLevel: 0 | 33 | 50 | 90 = 0
  ): SpawnPose {
    if (mode === 'adventure' && checkpointLevel > 0) {
      return this.getCheckpointSpawn(checkpointLevel);
    }
    const all = this.getSpawnPoints();
    const p = all[mode];
    return { position: p.position.clone(), yaw: p.yaw };
  }

  public getCheckpointSpawn(checkpointLevel: 0 | 33 | 50 | 90): SpawnPose {
    return this.adventure.getCheckpointSpawn(checkpointLevel);
  }

  public getZombieSpawnPoints(mode: GameMode = this.activeMode): THREE.Vector3[] {
    if (mode === 'zombies') {
      return this.adventure.zombieArenaSpawns.map((v) => v.clone());
    }
    if (mode === 'boss') {
      return this.bossArena.minionSpawnPoints.map((v) => v.clone());
    }
    return this.adventure.adventureZombieSpawns.map((v) => v.clone());
  }

  /**
   * Returns explosive red TNT barrel spawn coordinates for the specified mode.
   */
  public getTntSpawnPoints(mode: GameMode = this.activeMode): THREE.Vector3[] {
    if (mode === 'zombies') {
      return this.adventure.zombieArenaTntSpawns.map((v) => v.clone());
    }
    if (mode === 'boss') {
      return this.bossArena.tntSpawnPoints.map((v) => v.clone());
    }
    if (mode === 'hub' || mode === 'adventure') {
      return this.adventure.adventureTntSpawns.map((v) => v.clone());
    }
    return [];
  }

  public getBossSpawnPoint(): THREE.Vector3 {
    return this.bossArena.bossSpawn.clone();
  }

  public isPointInSafeZone(pos: THREE.Vector3): boolean {
    if (this.activeMode === 'hub' || this.activeMode === 'adventure') {
      return this.hub.isPointInSafeZone(pos);
    }
    if (this.activeMode === 'zombies') {
      return this.adventure.isPointInZombieSafeZone(pos);
    }
    return false;
  }

  // --- V2 Interactive Hub Playground APIs ---

  public setMirrorPose(pose: MirrorPose | null): void {
    this.hub.setMirrorPose(pose);
  }

  public slapBeachBall(impulse: THREE.Vector3): void {
    this.hub.slapBeachBall(impulse);
  }

  public tryGrabBeachBall(
    handWorldPos: THREE.Vector3,
    radius = 1.35
  ): boolean {
    return this.hub.tryGrabBeachBall(handWorldPos, radius);
  }

  public holdBeachBallAt(handWorldPos: THREE.Vector3): void {
    this.hub.holdBeachBallAt(handWorldPos);
  }

  public releaseBeachBall(throwVelocity: THREE.Vector3): void {
    this.hub.releaseBeachBall(throwVelocity);
  }

  public isBeachBallHeld(): boolean {
    return this.hub.isBeachBallHeld();
  }

  public getBeachBallPos(): THREE.Vector3 {
    return this.hub.getBeachBallPos();
  }

  public getBeachBallState(): BeachBallState {
    return this.hub.getBeachBallState();
  }

  public setOnHoopScore(cb: (pos: THREE.Vector3) => void): void {
    this.hub.setOnHoopScore(cb);
  }

  public triggerCannonFireAnim(): void {
    this.hub.triggerCannonFireAnim();
  }

  // --- Crystals, Tutorial, Checkpoints ---

  public collectCrystal(
    id: string
  ): { value: number; tier: 'cyan' | 'purple' | 'gold'; position: THREE.Vector3 } | null {
    const all = [
      ...this.hub.crystalNodes,
      ...this.adventure.adventureCrystals,
      ...this.adventure.zombieArenaCrystals,
      ...this.bossArena.crystalNodes
    ];
    const node = all.find((c) => c.id === id);
    if (!node || node.collected) return null;

    node.collected = true;
    node.popAnim = 0.28;
    node.respawnTimer = 40;
    return {
      value: node.value,
      tier: node.tier,
      position: node.position.clone()
    };
  }

  public checkCrystalPickup(
    pos: THREE.Vector3,
    radius = 1.6
  ): {
    id: string;
    value: number;
    tier: 'cyan' | 'purple' | 'gold';
    position: THREE.Vector3;
  } | null {
    const activeNodes = this.getActiveCrystalNodes();
    const rSq = radius * radius;
    for (const node of activeNodes) {
      if (node.collected) continue;
      if (node.position.distanceToSquared(pos) <= rSq) {
        const res = this.collectCrystal(node.id);
        if (res) return { id: node.id, ...res };
      }
    }
    return null;
  }

  public resetCrystals(): void {
    const all = [
      ...this.hub.crystalNodes,
      ...this.adventure.adventureCrystals,
      ...this.adventure.zombieArenaCrystals,
      ...this.bossArena.crystalNodes
    ];
    for (const c of all) {
      c.collected = false;
      c.respawnTimer = 0;
      c.popAnim = 0;
      c.mesh.visible = true;
      c.mesh.scale.setScalar(1);
    }
    this.triggeredCheckpoints.clear();
  }

  public getTutorialTargetsHitCount(): number {
    return this.hub.getTutorialTargetsHitCount();
  }

  public resetTutorialTargets(): void {
    this.hub.resetTutorialTargets();
  }

  public setOnTutorialTargetHit(
    cb: (hitCount: number, pos: THREE.Vector3) => void
  ): void {
    this.hub.setOnTutorialTargetHit(cb);
  }

  public setOnCheckpointReached(
    cb: (level: 33 | 50 | 90, pos: THREE.Vector3) => void
  ): void {
    this.onCheckpointReached = cb;
  }

  public update(
    dt: number,
    time: number,
    playerState: PlayerState,
    playerPos?: THREE.Vector3
  ): void {
    if (playerPos) {
      this.skyDome.position.copy(playerPos);
    }

    if (this.cloudGroup.visible) {
      for (const c of this.clouds) {
        c.mesh.position.x += c.speed * dt;
        if (c.mesh.position.x > 160) c.mesh.position.x = -160;
        c.mesh.position.y = c.baseY + Math.sin(time * 0.55 + c.phase) * 1.2;
      }
    }

    if (this.activeMode === 'hub' || this.activeMode === 'adventure') {
      this.hub.update(dt, time, playerState, playerPos);
      this.adventure.update(dt, time, playerState);

      if (playerPos) {
        // Reaching Checkpoint 3 or Summit Altar automatically unlocks Level 100 & Boss Portal!
        if (playerPos.z < -218) {
          playerState.bossUnlocked = true;
        }
        if (playerPos.z < -238 && playerState.level < 100) {
          playerState.level = 100;
          playerState.bossUnlocked = true;
        }

        if (!playerState.hardcoreNoCheckpoints) {
          for (const cp of this.adventure.checkpoints) {
            if (
              !this.triggeredCheckpoints.has(cp.level) &&
              playerPos.distanceTo(cp.position) < 5.5
            ) {
              this.triggeredCheckpoints.add(cp.level);
              if (playerState.checkpointLevel < cp.level) {
                playerState.checkpointLevel = cp.level;
              }
              if (playerState.level < cp.level) {
                playerState.level = cp.level;
              }
              this.onCheckpointReached?.(cp.level, cp.position.clone());
            }
          }
        }
      }
    } else if (this.activeMode === 'zombies') {
      this.adventure.update(dt, time, playerState);
    } else if (this.activeMode === 'boss') {
      this.bossArena.update(dt, time);
    }

    if (playerPos) {
      playerState.inSafeZone = this.isPointInSafeZone(playerPos);
    }

    const crystals = this.getActiveCrystalNodes();
    for (const c of crystals) {
      if (c.collected) {
        if (c.popAnim > 0) {
          c.popAnim -= dt;
          const t = Math.max(0, c.popAnim / 0.28);
          c.mesh.scale.setScalar(t * 1.35);
          c.mesh.rotation.y += dt * 14;
          if (c.popAnim <= 0) {
            c.mesh.visible = false;
          }
        } else {
          c.respawnTimer -= dt;
          if (c.respawnTimer <= 0) {
            c.collected = false;
            c.mesh.visible = true;
            c.mesh.scale.setScalar(1);
          }
        }
      } else {
        c.mesh.rotation.y = time * 1.65 + c.phase;
        c.mesh.position.y = c.baseY + Math.sin(time * 2.6 + c.phase) * 0.16;
      }
    }
  }
}
