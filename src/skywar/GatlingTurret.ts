import * as THREE from 'three';
import type {
  AimRay,
  InputState,
  InteractableTarget,
  ProjectileEvent,
  ProjectileOwner,
  TeamId
} from '../types';
import type { TurretPadConfig } from './SkyWarMap';

export interface TurretCallbacks {
  onFireProjectile?: (ev: ProjectileEvent) => void;
  onSound?: (name: string, pos?: THREE.Vector3) => void;
  onHaptic?: (intensity: number, duration: number) => void;
}

interface EjectedShell {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

function makeTurretHoloSightTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(0, 255, 136, 0.92)';
  ctx.shadowColor = '#00ff88';
  ctx.shadowBlur = 14;
  ctx.lineWidth = 7;

  // Outer glowing green ring
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.stroke();

  // Inner subtle ring
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(118, 255, 3, 0.72)';
  ctx.beginPath();
  ctx.arc(128, 128, 48, 0, Math.PI * 2);
  ctx.stroke();

  // 4 aiming notches
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0, 255, 136, 0.95)';
  for (const [x1, y1, x2, y2] of [
    [128, 20, 128, 62],
    [128, 194, 128, 236],
    [20, 128, 62, 128],
    [194, 128, 236, 128]
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Center neon dot
  ctx.fillStyle = '#ffff00';
  ctx.beginPath();
  ctx.arc(128, 128, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class GatlingTurret {
  public readonly id: string;
  public readonly team: TeamId;
  public readonly config: TurretPadConfig;
  public readonly root: THREE.Group;

  public yaw: number;
  public pitch = 0;
  public occupant: 'player' | string | null = null;
  public occupantTeam: TeamId | null = null;
  public barrelSpinSpeed = 0;
  public barrelHeat = 0; // 0..1 -> makes barrel tips glow blazing orange-red!
  public isFiring = false;

  private swivelGroup: THREE.Group;
  private gunPitchGroup: THREE.Group;
  private barrelCluster: THREE.Group;
  private ammoBeltGroup: THREE.Group;
  private holoSightMesh: THREE.Mesh;
  private barrelTipMat: THREE.MeshLambertMaterial;
  private muzzleFlash: THREE.Group;
  private muzzleFlashTimer = 0;
  private burstHoldTimer = 0;
  private fireCooldown = 0;
  private recoilOffset = 0;
  private indicatorRing: THREE.Mesh;

  private shells: EjectedShell[] = [];
  private readonly shellGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.14, 6);
  private readonly shellMat = new THREE.MeshBasicMaterial({ color: 0xffd54f });

  // Eye in Desktop turret mode is seat + (0, 0.88, 0.15) => (0, 2.06, 0.87) inside swivelGroup.
  // gunPitchGroup is at (0, 1.56, -0.14) and barrelCluster at y = +0.14 (swivel y = 1.70),
  // so eye looks down at a heroic FPS minigun angle across ALL 6 gleaming brass barrels right
  // beneath the glowing green Holographic Ring Sight centered at eye level (y = 2.06)!
  private readonly seatLocalOffset = new THREE.Vector3(0, 1.18, 0.72);
  private readonly muzzleLocalOffset = new THREE.Vector3(0, 0.14, -2.92);
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpDir = new THREE.Vector3();

  constructor(config: TurretPadConfig) {
    this.id = config.id;
    this.team = config.team;
    this.config = config;
    this.yaw = config.defaultYaw;

    this.root = new THREE.Group();
    this.root.name = `GatlingTurret_${config.id}`;
    this.root.position.copy(config.position);

    const primaryColor =
      config.team === 'red' ? 0xef3b3b : config.team === 'blue' ? 0x2979ff : 0xffb300;
    const darkColor =
      config.team === 'red' ? 0x9a1c1c : config.team === 'blue' ? 0x0d47a1 : 0x7c4a00;

    const armorMat = new THREE.MeshLambertMaterial({ color: primaryColor });
    const darkArmorMat = new THREE.MeshLambertMaterial({ color: darkColor });
    const metalMat = new THREE.MeshLambertMaterial({ color: 0x37474f });
    const steelMat = new THREE.MeshLambertMaterial({ color: 0x90a4ae });
    const brassMat = new THREE.MeshLambertMaterial({
      color: 0xffd54f,
      emissive: 0x6b4500,
      emissiveIntensity: 0.45
    });
    this.barrelTipMat = new THREE.MeshLambertMaterial({
      color: 0xffca28,
      emissive: 0xff3d00,
      emissiveIntensity: 0.08
    });
    const seatMat = new THREE.MeshLambertMaterial({ color: 0x3e2723 });
    const gripMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const ammoGlowMat = new THREE.MeshLambertMaterial({
      color: 0xffeb3b,
      emissive: 0xffab00,
      emissiveIntensity: 0.65
    });

    // Armored Stationary Pedestal Ring
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.75, 0.55, 12), darkArmorMat);
    pedestal.position.y = 0.275;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    this.root.add(pedestal);

    this.indicatorRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.1, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xffd54f })
    );
    this.indicatorRing.rotation.x = Math.PI / 2;
    this.indicatorRing.position.y = 0.14;
    this.root.add(this.indicatorRing);

    // ------------------------------------------------------------------
    // SWIVEL CARRIAGE (Rotates with Yaw)
    // ------------------------------------------------------------------
    this.swivelGroup = new THREE.Group();
    this.swivelGroup.position.y = 0.55;
    this.root.add(this.swivelGroup);

    const turntable = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.3, 12), metalMat);
    turntable.position.y = 0.15;
    this.swivelGroup.add(turntable);

    // Chunky Cushioned Armored Seat (behind gun at +Z so gun faces -Z)
    const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.24, 0.88), seatMat);
    seatCushion.position.set(0, 0.52, 0.92);
    this.swivelGroup.add(seatCushion);

    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.05, 0.22), armorMat);
    seatBack.position.set(0, 1.1, 1.32);
    this.swivelGroup.add(seatBack);

    const seatHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.32, 0.2), brassMat);
    seatHeadrest.position.set(0, 1.75, 1.32);
    this.swivelGroup.add(seatHeadrest);

    // Sleek Low Armored Front Waist Shield (sits cleanly BELOW the gun so barrels shine!)
    const shieldLower = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.68, 0.18), armorMat);
    shieldLower.position.set(0, 0.72, -0.58);
    this.swivelGroup.add(shieldLower);

    // Low-Profile Gun Pivot Yoke Columns cleanly below barrel sightline!
    for (const side of [-1, 1]) {
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.28), darkArmorMat);
      yoke.position.set(side * 0.52, 0.88, -0.16);
      this.swivelGroup.add(yoke);
    }

    // Side Chunky Ammo Drum + Curving Glowing Gold Bullet Feed Belt!
    const ammoDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.56, 10), darkArmorMat);
    ammoDrum.rotation.z = Math.PI / 2;
    ammoDrum.position.set(-0.88, 1.12, -0.18);
    this.swivelGroup.add(ammoDrum);

    this.ammoBeltGroup = new THREE.Group();
    this.ammoBeltGroup.position.set(-0.58, 1.34, -0.2);
    for (let b = 0; b < 6; b++) {
      const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.26, 6), ammoGlowMat);
      bullet.rotation.x = Math.PI / 2;
      bullet.position.set(b * 0.075 - 0.18, b * 0.048, 0);
      this.ammoBeltGroup.add(bullet);
    }
    this.swivelGroup.add(this.ammoBeltGroup);

    // ------------------------------------------------------------------
    // PITCHING 6-BARREL GATLING GUN ASSEMBLY (THE STAR OF THE SCREEN!)
    // ------------------------------------------------------------------
    this.gunPitchGroup = new THREE.Group();
    this.gunPitchGroup.position.set(0, 1.56, -0.14);
    this.swivelGroup.add(this.gunPitchGroup);

    // Ultra-Low Breech / Receiver Housing (sits cleanly BELOW all 6 spinning brass barrels!)
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.58), metalMat);
    receiver.position.set(0, -0.28, -0.14);
    this.gunPitchGroup.add(receiver);

    // Ultra-Slim Top Sight Struts + Glowing Green Holographic Ring Sight dead-center at eye height (y = 2.06)!
    for (const side of [-1, 1]) {
      const sightPost = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.025), steelMat);
      sightPost.position.set(side * 0.2, 0.4, -0.32);
      this.gunPitchGroup.add(sightPost);
    }

    this.holoSightMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.42),
      new THREE.MeshBasicMaterial({
        map: makeTurretHoloSightTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.holoSightMesh.position.set(0, 0.5, -0.32);
    this.gunPitchGroup.add(this.holoSightMesh);

    // Twin Ergonomic VR Grip Handles cleanly below sightline!
    const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.09), brassMat);
    handleBar.position.set(0, -0.24, 0.28);
    this.gunPitchGroup.add(handleBar);

    for (const side of [-1, 1]) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.34, 8), gripMat);
      grip.position.set(side * 0.4, -0.24, 0.32);
      this.gunPitchGroup.add(grip);

      const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.13, 0.1), armorMat);
      triggerGuard.position.set(side * 0.4, -0.24, 0.24);
      this.gunPitchGroup.add(triggerGuard);
    }

    // ------------------------------------------------------------------
    // 6 GLEAMING SPINNING BRASS BARRELS + HOLLOW TORUS CLAMP RINGS + MUZZLE BRAKE!
    // (Hollow torus clamps let you see ALL 6 full-length gleaming brass barrels!)
    // ------------------------------------------------------------------
    this.barrelCluster = new THREE.Group();
    this.barrelCluster.position.set(0, 0.14, -0.5);
    this.gunPitchGroup.add(this.barrelCluster);

    const barrelGeo = new THREE.CylinderGeometry(0.076, 0.08, 1.9, 8);
    const tipGeo = new THREE.CylinderGeometry(0.084, 0.078, 0.42, 8);
    const barrelRingRadius = 0.25;
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const bx = Math.cos(angle) * barrelRingRadius;
      const by = Math.sin(angle) * barrelRingRadius;

      const barrel = new THREE.Mesh(barrelGeo, brassMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(bx, by, -0.95);
      barrel.castShadow = true;
      this.barrelCluster.add(barrel);

      // Glowing red-hot barrel tips that heat up as you fire!
      const tip = new THREE.Mesh(tipGeo, this.barrelTipMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(bx, by, -2.08);
      this.barrelCluster.add(tip);
    }

    // Central gleaming steel drive axle inside the 6-barrel hex
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 2.2, 8), steelMat);
    axle.rotation.x = Math.PI / 2;
    axle.position.z = -1.1;
    this.barrelCluster.add(axle);

    // Three HOLLOW Torus Barrel Stabilizer Clamp Rings (zero solid disk occlusion!)
    const hollowClampGeo = new THREE.TorusGeometry(0.3, 0.036, 8, 18);
    for (const [cz, mat] of [
      [-0.45, steelMat],
      [-1.18, brassMat],
      [-1.85, steelMat]
    ] as [number, THREE.Material][]) {
      const clamp = new THREE.Mesh(hollowClampGeo, mat);
      clamp.position.z = cz;
      this.barrelCluster.add(clamp);
    }

    // Rotating Slatted Muzzle Brake Crown at the tip!
    const muzzleBrake = new THREE.Mesh(
      new THREE.TorusGeometry(0.31, 0.045, 8, 16),
      brassMat
    );
    muzzleBrake.position.z = -2.26;
    this.barrelCluster.add(muzzleBrake);

    // Crisp Multi-Point Starburst Muzzle Flash!
    this.muzzleFlash = new THREE.Group();
    this.muzzleFlash.position.copy(this.muzzleLocalOffset);
    const coreFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.46, 0),
      new THREE.MeshBasicMaterial({ color: 0xffff8d })
    );
    this.muzzleFlash.add(coreFlash);
    const outerFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.68, 0),
      new THREE.MeshBasicMaterial({ color: 0xff6d00, transparent: true, opacity: 0.78 })
    );
    outerFlash.scale.set(1.2, 1.2, 0.55);
    this.muzzleFlash.add(outerFlash);
    this.muzzleFlash.visible = false;
    this.gunPitchGroup.add(this.muzzleFlash);

    this.syncRotation();
  }

  public reset(): void {
    this.yaw = this.config.defaultYaw;
    this.pitch = 0;
    this.occupant = null;
    this.occupantTeam = null;
    this.barrelSpinSpeed = 0;
    this.barrelHeat = 0;
    this.isFiring = false;
    this.fireCooldown = 0;
    this.recoilOffset = 0;
    this.muzzleFlash.visible = false;
    for (const s of this.shells) {
      this.root.remove(s.mesh);
    }
    this.shells.length = 0;
    this.syncRotation();
  }

  public setOccupant(occupantId: 'player' | string, team: TeamId): boolean {
    if (this.occupant !== null && this.occupant !== occupantId) return false;
    this.occupant = occupantId;
    this.occupantTeam = team;
    if (occupantId === 'player') {
      // Reset any steep downward pitch left over from a previous bot gunner!
      this.pitch = 0.02;
      this.yaw = this.config.defaultYaw;
      this.syncRotation();
    }
    return true;
  }

  public ejectOccupant(): { exitPos: THREE.Vector3; prevOccupant: 'player' | string | null } {
    const prev = this.occupant;
    this.occupant = null;
    this.occupantTeam = null;
    this.isFiring = false;
    const backDir = new THREE.Vector3(0, 0, 2.3).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.yaw
    );
    const exitPos = this.root.position.clone().add(backDir);
    exitPos.y += 0.6;
    return { exitPos, prevOccupant: prev };
  }

  public getSeatMatrix(out = new THREE.Matrix4()): THREE.Matrix4 {
    this.swivelGroup.updateMatrixWorld(true);
    this.tmpPos.copy(this.seatLocalOffset);
    this.swivelGroup.localToWorld(this.tmpPos);
    this.tmpQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    return out.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
  }

  public getBotSeatPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.swivelGroup.updateMatrixWorld(true);
    out.set(0, 1.15, 0.88);
    return this.swivelGroup.localToWorld(out);
  }

  public getMuzzleWorldPos(out = new THREE.Vector3()): THREE.Vector3 {
    this.gunPitchGroup.updateMatrixWorld(true);
    out.copy(this.muzzleLocalOffset);
    return this.gunPitchGroup.localToWorld(out);
  }

  public getAimDirection(out = new THREE.Vector3()): THREE.Vector3 {
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    return out.set(0, 0, -1).applyEuler(euler).normalize();
  }

  public aimAtWorldPoint(worldTarget: THREE.Vector3, dt: number, turnSpeed = 3.2): boolean {
    const muzzleOrigin = this.root.position.clone().add(new THREE.Vector3(0, 2.1, 0));
    const toTarget = worldTarget.clone().sub(muzzleOrigin);
    const horiz = Math.max(0.1, Math.hypot(toTarget.x, toTarget.z));
    const desiredYaw = Math.atan2(-toTarget.x, -toTarget.z);
    const desiredPitch = THREE.MathUtils.clamp(Math.atan2(toTarget.y, horiz), -0.5, 0.72);

    let yawDiff = desiredYaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    this.yaw += THREE.MathUtils.clamp(yawDiff, -turnSpeed * dt, turnSpeed * dt);
    this.pitch = THREE.MathUtils.lerp(this.pitch, desiredPitch, Math.min(1, dt * 4.5));
    this.syncRotation();

    return Math.abs(yawDiff) < 0.25 && Math.abs(desiredPitch - this.pitch) < 0.25;
  }

  public updatePlayerControl(
    dt: number,
    input: InputState,
    aimRay: AimRay | null,
    callbacks: TurretCallbacks
  ): void {
    if (this.occupant !== 'player') return;

    if (input.isVR && aimRay) {
      const dir = aimRay.direction;
      const desiredYaw = Math.atan2(-dir.x, -dir.z);
      const horiz = Math.max(0.05, Math.hypot(dir.x, dir.z));
      const desiredPitch = THREE.MathUtils.clamp(Math.atan2(dir.y, horiz), -0.55, 0.75);

      let yawDiff = desiredYaw - this.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

      this.yaw += yawDiff * Math.min(1, dt * 11);
      this.pitch = THREE.MathUtils.lerp(this.pitch, desiredPitch, Math.min(1, dt * 11));
    } else {
      if (input.pointerLocked) {
        this.yaw -= input.lookDeltaX * 0.0032;
        this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookDeltaY * 0.0032, -0.55, 0.75);
      }
      if (Math.abs(input.moveX) > 0.05) {
        this.yaw -= input.moveX * 1.45 * dt;
      }
      if (Math.abs(input.moveZ) > 0.05) {
        this.pitch = THREE.MathUtils.clamp(this.pitch - input.moveZ * 1.05 * dt, -0.55, 0.75);
      }
    }

    if (this.burstHoldTimer > 0) {
      this.burstHoldTimer = Math.max(0, this.burstHoldTimer - dt);
    }
    this.isFiring = input.fireHeld || this.burstHoldTimer > 0;
    this.syncRotation();

    if (this.isFiring && this.fireCooldown <= 0) {
      this.fireShot('player', callbacks);
    }
  }

  public fireBotShot(owner: ProjectileOwner, callbacks: TurretCallbacks): void {
    this.isFiring = true;
    if (this.fireCooldown <= 0) {
      this.fireShot(owner, callbacks);
    }
  }

  /** Trigger a short rapid-fire burst (spins barrels fast, flashes muzzle & streams golden tracers!) */
  public fireBurstOnce(callbacks: TurretCallbacks): void {
    this.burstHoldTimer = 0.42;
    this.isFiring = true;
    this.barrelSpinSpeed = 30;
    this.barrelHeat = Math.min(1, this.barrelHeat + 0.55);
    this.fireCooldown = 0;
    this.fireShot('player', callbacks);
  }

  private fireShot(owner: ProjectileOwner, callbacks: TurretCallbacks): void {
    const isPlayer = owner === 'player';
    this.fireCooldown = isPlayer ? 0.068 : 0.16;
    this.barrelSpinSpeed = 30;
    this.recoilOffset = 0.14;
    this.muzzleFlashTimer = 0.045;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;

    // Eject spinning brass shell casing to the right of the breech!
    if (isPlayer) {
      this.ejectShellCasing();
    }

    const origin = this.getMuzzleWorldPos();
    const dir = this.getAimDirection(this.tmpDir);
    const spread = isPlayer ? 0.025 : 0.065;
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    callbacks.onFireProjectile?.({
      id: `turret_shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      origin,
      direction: dir.clone(),
      speed: isPlayer ? 122 : 82,
      damage: isPlayer ? 22 : 8,
      color: owner === 'blue' ? 0x40c4ff : 0xffd54f,
      owner,
      weaponId: 'monk_gatling',
      radius: 0.34
    });

    if (isPlayer) {
      callbacks.onSound?.('gatling_shot', origin);
      callbacks.onHaptic?.(0.32, 32);
    }
  }

  private ejectShellCasing(): void {
    if (this.shells.length > 24) {
      const old = this.shells.shift()!;
      this.root.remove(old.mesh);
    }
    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    const localStart = new THREE.Vector3(0.42, 2.05, -0.25).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.yaw
    );
    mesh.position.copy(localStart);
    this.root.add(mesh);

    const rightDir = new THREE.Vector3(1, 0, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.yaw
    );
    const vel = rightDir
      .multiplyScalar(2.8 + Math.random() * 1.4)
      .add(new THREE.Vector3(0, 2.2 + Math.random() * 1.1, 0));

    this.shells.push({
      mesh,
      vel,
      rotVel: new THREE.Vector3(12 + Math.random() * 10, 8, 14),
      life: 0.75
    });
  }

  public updateVisuals(dt: number, time: number): void {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // Barrel spin up / wind down (subtle idle hum spin when player seated so brass glints!)
    const targetSpin = this.isFiring ? 30 : this.occupant === 'player' ? 1.8 : 0;
    this.barrelSpinSpeed = THREE.MathUtils.lerp(
      this.barrelSpinSpeed,
      targetSpin,
      dt * (this.isFiring ? 15 : 3.5)
    );
    this.barrelCluster.rotation.z += this.barrelSpinSpeed * dt;

    // Red-hot barrel tip heat glow!
    this.barrelHeat = THREE.MathUtils.clamp(
      this.barrelHeat + (this.isFiring ? dt * 0.75 : -dt * 0.35),
      0,
      1
    );
    this.barrelTipMat.emissiveIntensity = 0.08 + this.barrelHeat * 1.45;

    // Recoil spring-back
    this.recoilOffset = THREE.MathUtils.lerp(this.recoilOffset, 0, dt * 18);
    this.barrelCluster.position.z = -0.5 + this.recoilOffset;

    // Glowing ammo belt jitter when firing
    this.ammoBeltGroup.position.y = 1.34 + (this.isFiring ? Math.sin(time * 55) * 0.045 : 0);

    // Muzzle flash timer
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlash.visible = false;
      }
    }

    // Update ejected spinning brass shell casings!
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.root.remove(s.mesh);
        this.shells.splice(i, 1);
      } else {
        s.vel.y -= 13.5 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.rotVel.x * dt;
        s.mesh.rotation.y += s.rotVel.y * dt;
        s.mesh.rotation.z += s.rotVel.z * dt;
      }
    }

    // Pulse availability ring when empty
    this.indicatorRing.visible = this.occupant === null;
    if (this.indicatorRing.visible) {
      const s = 1 + Math.sin(time * 4.5) * 0.06;
      this.indicatorRing.scale.set(s, s, 1);
    }

    // Holo-sight visible when player is aiming
    this.holoSightMesh.visible = this.occupant === 'player' || this.occupant === null;

    if (this.occupant !== 'player') {
      this.isFiring = false;
    }
  }

  public getInteractable(): InteractableTarget | null {
    if (this.occupant !== null) return null;
    return {
      id: this.id,
      kind: 'turret',
      position: this.root.position.clone().add(new THREE.Vector3(0, 1.5, 0)),
      radius: 4.5,
      label: this.config.label,
      payload: { turretId: this.id }
    };
  }

  private syncRotation(): void {
    this.swivelGroup.rotation.y = this.yaw;
    this.gunPitchGroup.rotation.x = this.pitch;
  }
}

export class TurretManager {
  public readonly root: THREE.Group;
  public readonly turrets: GatlingTurret[] = [];

  constructor(pads: TurretPadConfig[]) {
    this.root = new THREE.Group();
    this.root.name = 'GatlingTurrets';
    for (const pad of pads) {
      const turret = new GatlingTurret(pad);
      this.turrets.push(turret);
      this.root.add(turret.root);
    }
  }

  public reset(): void {
    for (const t of this.turrets) {
      t.reset();
    }
  }

  public getById(id: string): GatlingTurret | undefined {
    return this.turrets.find((t) => t.id === id);
  }

  public getPlayerTurret(): GatlingTurret | null {
    return this.turrets.find((t) => t.occupant === 'player') ?? null;
  }

  public getInteractables(): InteractableTarget[] {
    const out: InteractableTarget[] = [];
    for (const t of this.turrets) {
      const item = t.getInteractable();
      if (item) out.push(item);
    }
    return out;
  }

  public enterTurret(turretId: string, occupantId: 'player' | string, team: TeamId): GatlingTurret | null {
    const t = this.getById(turretId);
    if (!t) return null;
    if (!t.setOccupant(occupantId, team)) return null;
    return t;
  }

  public ejectPlayer(): THREE.Vector3 | null {
    const t = this.getPlayerTurret();
    if (!t) return null;
    return t.ejectOccupant().exitPos;
  }

  public update(
    dt: number,
    time: number,
    input: InputState,
    aimRay: AimRay | null,
    callbacks: TurretCallbacks
  ): void {
    for (const t of this.turrets) {
      if (t.occupant === 'player') {
        t.updatePlayerControl(dt, input, aimRay, callbacks);
      }
      t.updateVisuals(dt, time);
    }
  }
}
