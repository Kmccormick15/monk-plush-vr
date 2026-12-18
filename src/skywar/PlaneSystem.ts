import * as THREE from 'three';
import type {
  DamageTarget,
  InputState,
  InteractableTarget,
  ProjectileEvent,
  ProjectileOwner,
  TeamId
} from '../types';
import type { RunwayConfig, SkyRing } from './SkyWarMap';

export interface PlaneCallbacks {
  onFireProjectile?: (ev: ProjectileEvent) => void;
  onBombExplode?: (pos: THREE.Vector3, radius: number, damage: number, team: TeamId) => void;
  onPlaneDestroyed?: (plane: FighterPlane, killerSource: ProjectileOwner | 'explosion') => void;
  onLiftoff?: (plane: FighterPlane) => void;
  onSkyRingPass?: (plane: FighterPlane, ring: SkyRing) => void;
  onAfterburner?: (active: boolean) => void;
  onSound?: (name: string, pos?: THREE.Vector3) => void;
  onHaptic?: (intensity: number, duration: number) => void;
}

interface ExhaustPuff {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface SkyBomb {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  team: TeamId;
  life: number;
}

function makePropellerBlurTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Soft spinning translucent disc ring
  const rad = ctx.createRadialGradient(128, 128, 14, 128, 128, 122);
  rad.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
  rad.addColorStop(0.55, 'rgba(255, 255, 255, 0.16)');
  rad.addColorStop(0.84, 'rgba(255, 235, 130, 0.34)');
  rad.addColorStop(0.95, 'rgba(255, 213, 79, 0.55)');
  rad.addColorStop(1, 'rgba(255, 213, 79, 0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  // 3 swept semi-transparent motion-blur blade wedges
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, -18, 0, -118);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.38)');
    g.addColorStop(0.7, 'rgba(230, 240, 255, 0.25)');
    g.addColorStop(1, 'rgba(255, 213, 79, 0.45)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-6, -18);
    ctx.lineTo(-24, -112);
    ctx.lineTo(14, -116);
    ctx.lineTo(8, -18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHoloSightTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(118, 255, 3, 0.88)';
  ctx.shadowColor = '#76ff03';
  ctx.shadowBlur = 12;
  ctx.lineWidth = 6;

  // Outer broken tactical ring
  for (let i = 0; i < 4; i++) {
    const start = i * (Math.PI / 2) + 0.18;
    const end = (i + 1) * (Math.PI / 2) - 0.18;
    ctx.beginPath();
    ctx.arc(128, 128, 92, start, end);
    ctx.stroke();
  }

  // Inner subtle ring
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 235, 59, 0.78)';
  ctx.beginPath();
  ctx.arc(128, 128, 42, 0, Math.PI * 2);
  ctx.stroke();

  // Crosshair ticks
  ctx.strokeStyle = 'rgba(118, 255, 3, 0.92)';
  ctx.lineWidth = 5;
  for (const [x1, y1, x2, y2] of [
    [128, 18, 128, 56],
    [128, 200, 128, 238],
    [18, 128, 56, 128],
    [200, 128, 238, 128]
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Crisp center pip
  ctx.fillStyle = '#ffeb3b';
  ctx.beginPath();
  ctx.arc(128, 128, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTargetDiamondTexture(label: string, accentHex: string): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  drawTargetDiamond(ctx, label, accentHex, 1.0);
  tex.needsUpdate = true;
  return { canvas, ctx, tex };
}

function drawTargetDiamond(
  ctx: CanvasRenderingContext2D,
  label: string,
  accentHex: string,
  hpRatio: number
): void {
  ctx.clearRect(0, 0, 256, 128);

  // Glowing target diamond icon on left
  ctx.save();
  ctx.translate(46, 62);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(-18, -18, 36, 36);
  ctx.fillStyle = '#ff5252';
  ctx.fillRect(-7, -7, 14, 14);
  ctx.restore();

  // Pill plate
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(78, 22, 166, 80, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, 92, 54);

  // HP Bar inside badge
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(92, 68, 138, 18);
  ctx.fillStyle = hpRatio > 0.4 ? accentHex : '#ff5252';
  ctx.fillRect(92, 68, Math.max(4, Math.round(138 * hpRatio)), 18);
}

export class FighterPlane {
  public readonly id: string;
  public readonly team: TeamId;
  public readonly runway: RunwayConfig;
  public readonly root: THREE.Group;

  public position = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  public roll = 0;
  public speed = 0;
  public onGround = true;
  public alive = true;
  public hp = 180;
  public maxHp = 180;
  public respawnTimer = 0;
  public pilot: 'player' | string | null = null;
  public boostTimer = 0;
  public afterburnerCharge = 1.0; // 0..1 fuel
  public afterburnerActive = false;

  private propGroup: THREE.Group;
  private propBlurDisc: THREE.Mesh;
  private afterburnerFlame: THREE.Group;
  private muzzleLeft: THREE.Mesh;
  private muzzleRight: THREE.Mesh;
  private muzzleTimer = 0;
  private fireCooldown = 0;
  private bombCooldown = 0;
  private fireSide = 1;
  private exhaustTimer = 0;
  private beaconArrow: THREE.Mesh;
  private dyingTimer = 0;
  private lastKiller: ProjectileOwner | 'explosion' = 'player';
  private tookOffOnce = false;
  private climbAssistTimer = 0;
  private wasAfterburning = false;

  // Live 3D Cockpit Dashboard canvas
  private dashCanvas: HTMLCanvasElement;
  private dashCtx: CanvasRenderingContext2D;
  private dashTex: THREE.CanvasTexture;
  private dashUpdateTimer = 0;
  private holoSightMesh: THREE.Mesh;

  // Enemy 3D Target Diamond Sprite
  private targetSprite: THREE.Sprite | null = null;
  private targetBadge: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } | null = null;

  // AI Ace Pilot state
  private aiPhase = 0;
  private aiState: 'parked' | 'takeoff' | 'patrol' = 'parked';
  private aiStrafeTimer = 0;

  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly seatOffset = new THREE.Vector3(0, 0.72, 0.35);

  constructor(team: 'red' | 'blue', runway: RunwayConfig) {
    this.team = team;
    this.id = team === 'red' ? 'plane_red' : 'plane_blue';
    this.runway = runway;
    this.root = new THREE.Group();
    this.root.name = `FighterPlane_${team}`;

    const isRed = team === 'red';
    const bodyColor = isRed ? 0xf43f3f : 0x2979ff;
    const accentColor = isRed ? 0xffd54f : 0x00e5ff;
    const darkColor = isRed ? 0xb71c1c : 0x0d47a1;

    const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor });
    const darkMat = new THREE.MeshLambertMaterial({ color: darkColor });
    const accentMat = new THREE.MeshLambertMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 0.15
    });
    const whiteMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc });
    const chromeMat = new THREE.MeshLambertMaterial({
      color: 0xe2e8f0,
      emissive: 0x334155
    });
    const brassMat = new THREE.MeshLambertMaterial({
      color: 0xffca28,
      emissive: 0x4a3100
    });
    const tireMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const seatMat = new THREE.MeshLambertMaterial({ color: 0x4e342e });
    const glassMat = new THREE.MeshLambertMaterial({
      color: 0x80d8ff,
      transparent: true,
      opacity: 0.32
    });

    // ------------------------------------------------------------------
    // 1. SLEEK STAR-FOX / CRIMSON SKIES LOW-WING FIGHTER FUSELAGE (Nose along -Z!)
    // ------------------------------------------------------------------
    // Sculpted Red/Blue Nose Cowling clearly visible in lower-center of pilot's view!
    const noseCowling = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.74, 2.5, 12), bodyMat);
    noseCowling.rotation.x = Math.PI / 2;
    noseCowling.position.set(0, 0.42, -2.05);
    noseCowling.castShadow = true;
    this.root.add(noseCowling);

    // Bold Golden Racing Stripe down top of the nose cowling!
    const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 2.3), accentMat);
    noseStripe.position.set(0, 0.96, -1.95);
    noseStripe.rotation.x = 0.09;
    this.root.add(noseStripe);

    // Chrome Engine Air Scoop on top of nose
    const airScoop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.75), chromeMat);
    airScoop.position.set(0, 0.99, -2.2);
    this.root.add(airScoop);

    // Twin Chrome Side Exhaust Pipes (3 stubby pipes per side!)
    const pipeGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.48, 8);
    for (const side of [-1, 1]) {
      for (let p = 0; p < 3; p++) {
        const pipe = new THREE.Mesh(pipeGeo, chromeMat);
        pipe.rotation.z = side * 0.95;
        pipe.rotation.y = side * -0.35;
        pipe.position.set(side * 0.68, 0.52, -1.55 - p * 0.36);
        this.root.add(pipe);
      }
    }

    // Main Cockpit Tub Fuselage
    const midBody = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.05, 2.4), bodyMat);
    midBody.position.set(0, 0.12, 0.15);
    midBody.castShadow = true;
    this.root.add(midBody);

    // Sculpted Tapered Tail Cone + Jet Afterburner Nozzle
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.72, 2.9, 10), darkMat);
    tail.rotation.x = Math.PI / 2;
    tail.position.set(0, 0.2, 2.65);
    this.root.add(tail);

    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.45, 10), tireMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0.2, 4.18);
    this.root.add(nozzle);

    // Roaring Twin-Layer Afterburner Flame Cone!
    this.afterburnerFlame = new THREE.Group();
    this.afterburnerFlame.position.set(0, 0.2, 4.35);
    const outerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 2.6, 10),
      new THREE.MeshBasicMaterial({ color: 0xff6d00, transparent: true, opacity: 0.85 })
    );
    outerFlame.rotation.x = Math.PI / 2;
    outerFlame.position.z = 1.3;
    this.afterburnerFlame.add(outerFlame);

    const innerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 1.9, 10),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.92 })
    );
    innerFlame.rotation.x = Math.PI / 2;
    innerFlame.position.z = 0.95;
    this.afterburnerFlame.add(innerFlame);
    this.afterburnerFlame.visible = false;
    this.root.add(this.afterburnerFlame);

    // ------------------------------------------------------------------
    // 2. OPEN COCKPIT, LIVE 3D DASHBOARD & HOLOGRAPHIC SIGHT RING!
    // ------------------------------------------------------------------
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.22), seatMat);
    seatBack.position.set(0, 0.62, 1.05);
    this.root.add(seatBack);

    // Live 3D Cockpit Instrument Console (single angled group so housing NEVER clips the gauges!)
    const dashGroup = new THREE.Group();
    dashGroup.position.set(0, 1.02, -0.56);
    dashGroup.rotation.x = -0.34;
    this.root.add(dashGroup);

    const dashHousing = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.44, 0.08), tireMat);
    dashHousing.position.set(0, 0, -0.05);
    dashGroup.add(dashHousing);

    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.1), accentMat);
    dashTrim.position.set(0, 0.23, -0.04);
    dashGroup.add(dashTrim);

    // Live 3D Cockpit Instrument Canvas!
    this.dashCanvas = document.createElement('canvas');
    this.dashCanvas.width = 512;
    this.dashCanvas.height = 192;
    this.dashCtx = this.dashCanvas.getContext('2d')!;
    this.dashTex = new THREE.CanvasTexture(this.dashCanvas);
    this.dashTex.colorSpace = THREE.SRGBColorSpace;
    this.redrawDashboard();

    const dashScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.39),
      new THREE.MeshBasicMaterial({ map: this.dashTex })
    );
    dashScreen.position.set(0, 0, 0.005);
    dashGroup.add(dashScreen);

    // Sleek Low-Profile Curved Glass Windscreen Frame cleanly above the console!
    const windscreen = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 0.04), glassMat);
    windscreen.position.set(0, 1.24, -0.74);
    windscreen.rotation.x = -0.58;
    this.root.add(windscreen);

    // Glowing Translucent Holographic Crosshair Sight Ring centered in front of pilot eyes!
    this.holoSightMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.46),
      new THREE.MeshBasicMaterial({
        map: makeHoloSightTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.holoSightMesh.position.set(0, 1.42, -0.95);
    this.root.add(this.holoSightMesh);

    // Flight Stick / Yoke
    const yokeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 6), tireMat);
    yokeStem.position.set(0, 0.56, -0.18);
    this.root.add(yokeStem);
    const yokeBar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.08), accentMat);
    yokeBar.position.set(0, 0.74, -0.18);
    this.root.add(yokeBar);

    // ------------------------------------------------------------------
    // 3. VISIBLE SWEPT LOW-MID FIGHTER WINGS + WINGTIP CANNONS!
    // (Positioned cleanly at y = 0.45 with upward dihedral so pilot clearly sees BOTH Red wings!)
    // ------------------------------------------------------------------
    const cannonGeo = new THREE.CylinderGeometry(0.12, 0.15, 1.65, 8);
    const cannonTipGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.24, 8);
    const muzzleGeo = new THREE.OctahedronGeometry(0.42, 0);
    const muzzleMat = new THREE.MeshBasicMaterial({ color: 0xfff176 });

    for (const side of [-1, 1]) {
      const wingGroup = new THREE.Group();
      wingGroup.position.set(side * 0.7, 0.42, -1.22);
      wingGroup.rotation.z = side * 0.11; // Subtle iconic gull-up dihedral!
      wingGroup.rotation.y = side * -0.16; // Swept-back fighter silhouette!

      const mainWing = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.22, 1.72), bodyMat);
      mainWing.position.set(side * 1.85, 0, 0);
      mainWing.castShadow = true;
      wingGroup.add(mainWing);

      // Bright Golden Racing Stripe clearly visible from cockpit!
      const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.25, 1.76), accentMat);
      wingStripe.position.set(side * 1.85, 0.01, 0);
      wingGroup.add(wingStripe);

      // White Star Roundel near wingtip
      const roundel = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.25, 12), whiteMat);
      roundel.position.set(side * 2.85, 0.01, 0);
      wingGroup.add(roundel);

      const roundelCore = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.27, 8), accentMat);
      roundelCore.position.set(side * 2.85, 0.01, 0);
      wingGroup.add(roundelCore);

      // Upturned Fighter Wingtip Fin
      const tipFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.65, 1.35), darkMat);
      tipFin.position.set(side * 3.76, 0.28, 0.05);
      tipFin.rotation.z = side * -0.22;
      wingGroup.add(tipFin);

      // Chunky Wingtip Brass Cannon!
      const barrel = new THREE.Mesh(cannonGeo, brassMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 2.9, 0.12, -1.15);
      wingGroup.add(barrel);

      const muzzleRing = new THREE.Mesh(cannonTipGeo, chromeMat);
      muzzleRing.rotation.x = Math.PI / 2;
      muzzleRing.position.set(side * 2.9, 0.12, -1.92);
      wingGroup.add(muzzleRing);

      this.root.add(wingGroup);
    }

    this.muzzleLeft = new THREE.Mesh(muzzleGeo, muzzleMat);
    this.muzzleLeft.position.set(-3.45, 0.82, -2.95);
    this.muzzleLeft.visible = false;
    this.root.add(this.muzzleLeft);

    this.muzzleRight = new THREE.Mesh(muzzleGeo, muzzleMat);
    this.muzzleRight.position.set(3.45, 0.82, -2.95);
    this.muzzleRight.visible = false;
    this.root.add(this.muzzleRight);

    // Swept Tail Stabilizers & Vertical Fin
    const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 1.05), accentMat);
    hTail.position.set(0, 0.34, 3.65);
    this.root.add(hTail);

    const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.6, 1.25), bodyMat);
    vTail.position.set(0, 1.08, 3.62);
    this.root.add(vTail);

    // Cartoon Landing Gear Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.24, 10);
    for (const sx of [-1.15, 1.15]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), tireMat);
      leg.position.set(sx * 0.85, -0.68, -0.9);
      leg.rotation.z = sx * 0.28;
      this.root.add(leg);

      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx, -1.04, -0.9);
      this.root.add(wheel);
    }

    // ------------------------------------------------------------------
    // 4. SPINNING TRANSLUCENT PROPELLER BLUR DISC + GOLDEN SPINNER CONE!
    // (ZERO dark brown stick blocking the crosshair!)
    // ------------------------------------------------------------------
    this.propGroup = new THREE.Group();
    this.propGroup.position.set(0, 0.42, -3.38);

    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.68, 12), accentMat);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.z = -0.22;
    this.propGroup.add(spinner);

    this.propBlurDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(2.55, 2.55),
      new THREE.MeshBasicMaterial({
        map: makePropellerBlurTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.propBlurDisc.position.z = -0.04;
    this.propGroup.add(this.propBlurDisc);
    this.root.add(this.propGroup);

    // Floating Boarding Beacon Arrow (when Red plane is parked & empty)
    this.beaconArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.65, 1.35, 6),
      new THREE.MeshBasicMaterial({ color: accentColor })
    );
    this.beaconArrow.rotation.x = Math.PI;
    this.beaconArrow.position.set(0, 3.6, 0);
    this.beaconArrow.visible = isRed;
    this.root.add(this.beaconArrow);

    // 3D Target Diamond Badge on Enemy Blue Ace Plane!
    if (!isRed) {
      this.targetBadge = makeTargetDiamondTexture('BLUE ACE', '#00e5ff');
      const spMat = new THREE.SpriteMaterial({
        map: this.targetBadge.tex,
        transparent: true,
        depthTest: false
      });
      this.targetSprite = new THREE.Sprite(spMat);
      this.targetSprite.scale.set(6.4, 3.2, 1);
      this.targetSprite.position.set(0, 3.6, 0);
      this.root.add(this.targetSprite);
    }

    this.resetToRunway();
  }

  private redrawDashboard(): void {
    const ctx = this.dashCtx;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 192);

    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 504, 184);

    // Speed panel
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(18, 22, 146, 148);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SPEED', 91, 52);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(`${Math.round(this.speed)}`, 91, 114);
    const spdFrac = Math.min(1, this.speed / 62);
    ctx.fillStyle = '#334155';
    ctx.fillRect(30, 134, 122, 20);
    ctx.fillStyle = this.afterburnerActive ? '#ff6d00' : '#00e5ff';
    ctx.fillRect(30, 134, Math.round(122 * spdFrac), 20);

    // Altitude panel
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(183, 22, 146, 148);
    ctx.fillStyle = '#a3e635';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.fillText('ALT (M)', 256, 52);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(`${Math.max(0, Math.round(this.position.y))}`, 256, 114);
    const altFrac = Math.min(1, Math.max(0, this.position.y / 65));
    ctx.fillStyle = '#334155';
    ctx.fillRect(195, 134, 122, 20);
    ctx.fillStyle = '#76ff03';
    ctx.fillRect(195, 134, Math.round(122 * altFrac), 20);

    // Boost / Afterburner panel
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(348, 22, 146, 148);
    ctx.fillStyle = this.afterburnerActive ? '#ff6d00' : '#ffd54f';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.fillText(this.afterburnerActive ? 'BOOST!' : 'TURBO', 421, 52);
    ctx.fillStyle = this.afterburnerActive ? '#ffab40' : '#e2e8f0';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.fillText(`${Math.round(this.afterburnerCharge * 100)}%`, 421, 108);
    ctx.fillStyle = '#334155';
    ctx.fillRect(360, 134, 122, 20);
    ctx.fillStyle = this.afterburnerActive ? '#ff5252' : '#ffd54f';
    ctx.fillRect(360, 134, Math.round(122 * this.afterburnerCharge), 20);

    this.dashTex.needsUpdate = true;
  }

  public triggerAfterburner(duration = 2.6): void {
    this.boostTimer = Math.max(this.boostTimer, duration);
    this.afterburnerCharge = Math.max(this.afterburnerCharge, 0.75);
    this.afterburnerActive = true;
  }

  public resetToRunway(): void {
    this.position.copy(this.runway.spawnPos);
    this.yaw = this.runway.spawnYaw;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.onGround = true;
    this.alive = true;
    this.hp = this.maxHp;
    this.respawnTimer = 0;
    this.dyingTimer = 0;
    this.boostTimer = 0;
    this.afterburnerCharge = 1.0;
    this.afterburnerActive = false;
    this.wasAfterburning = false;
    this.tookOffOnce = false;
    this.climbAssistTimer = 0;
    this.pilot = null;
    this.aiState = 'parked';
    this.aiPhase = 0;
    this.root.visible = true;
    this.afterburnerFlame.visible = false;
    if (this.targetBadge) {
      drawTargetDiamond(this.targetBadge.ctx, 'BLUE ACE', '#00e5ff', 1.0);
      this.targetBadge.tex.needsUpdate = true;
    }
    this.syncTransform();
  }

  public getForward(out = new THREE.Vector3()): THREE.Vector3 {
    this.tmpEuler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    return out.set(0, 0, -1).applyQuaternion(this.tmpQuat).normalize();
  }

  public getSeatMatrix(out = new THREE.Matrix4()): THREE.Matrix4 {
    this.tmpEuler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    const seatWorld = this.seatOffset.clone().applyQuaternion(this.tmpQuat).add(this.position);
    return out.compose(seatWorld, this.tmpQuat, new THREE.Vector3(1, 1, 1));
  }

  public getDamageTarget(): DamageTarget {
    return {
      id: this.id,
      kind: 'plane',
      team: this.team,
      position: this.position,
      radius: 4.5,
      hp: this.hp,
      maxHp: this.maxHp,
      alive: this.alive && this.dyingTimer <= 0,
      onHit: (damage, _hitPos, source) => {
        this.applyDamage(damage, source);
      }
    };
  }

  public applyDamage(damage: number, source: ProjectileOwner | 'explosion'): void {
    if (!this.alive || this.dyingTimer > 0) return;
    if (this.team === 'red' && (source === 'player' || source === 'red')) return;
    if (this.team === 'blue' && source === 'blue') return;

    this.hp = Math.max(0, this.hp - damage);
    this.lastKiller = source;
    if (this.targetBadge) {
      drawTargetDiamond(this.targetBadge.ctx, 'BLUE ACE', '#00e5ff', this.hp / this.maxHp);
      this.targetBadge.tex.needsUpdate = true;
    }
    if (this.hp <= 0) {
      this.dyingTimer = 1.15; // Dramatic smoking spiral-down crash!
    }
  }

  public update(
    dt: number,
    time: number,
    input: InputState | null,
    skyRings: SkyRing[],
    enemyTargets: DamageTarget[],
    spawnExhaust: (pos: THREE.Vector3, color: number, size?: number) => void,
    spawnBomb: (pos: THREE.Vector3, vel: THREE.Vector3, team: TeamId) => void,
    callbacks: PlaneCallbacks
  ): void {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.resetToRunway();
      }
      return;
    }

    // DRAMATIC SMOKING SPIRAL-DOWN CRASH & FIREBALL EXPLOSION!
    if (this.dyingTimer > 0) {
      this.dyingTimer -= dt;
      this.roll += dt * 5.8;
      this.pitch = THREE.MathUtils.lerp(this.pitch, -0.75, dt * 3.0);
      this.yaw += dt * 1.4;
      this.getForward(this.tmpForward);
      this.position.addScaledVector(this.tmpForward, 26 * dt);
      this.position.y = Math.max(1.5, this.position.y - 8 * dt);

      this.exhaustTimer -= dt;
      if (this.exhaustTimer <= 0) {
        this.exhaustTimer = 0.04;
        spawnExhaust(this.position.clone(), 0x263238, 1.35);
        spawnExhaust(this.position.clone(), 0xff6d00, 0.95);
        spawnExhaust(this.position.clone(), 0xffeb3b, 0.65);
      }
      this.syncTransform();

      if (this.dyingTimer <= 0 || this.position.y <= 2.2) {
        this.alive = false;
        this.root.visible = false;
        this.respawnTimer = 8.0;
        const killer = this.lastKiller;
        this.pilot = null;
        callbacks.onPlaneDestroyed?.(this, killer);
      }
      return;
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.bombCooldown = Math.max(0, this.bombCooldown - dt);
    this.boostTimer = Math.max(0, this.boostTimer - dt);

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleLeft.visible = false;
        this.muzzleRight.visible = false;
      }
    }

    // Spin translucent propeller blur disc smoothly!
    const propRpm = this.pilot ? 24 + this.speed * 1.15 : 8.0;
    this.propGroup.rotation.z += propRpm * dt;

    // Subtle shimmer on holographic sight
    this.holoSightMesh.visible = this.pilot === 'player';

    // Bobbing boarding arrow when Red plane is empty
    this.beaconArrow.visible = this.team === 'red' && this.pilot === null;
    if (this.beaconArrow.visible) {
      this.beaconArrow.position.y = 3.4 + Math.sin(time * 4.5) * 0.45;
      this.beaconArrow.rotation.y = time * 2.2;
    }

    if (this.pilot === 'player' && input) {
      this.updatePlayerFlight(dt, time, input, spawnBomb, callbacks);
      // Update live 3D cockpit dashboard canvas (~12Hz)
      this.dashUpdateTimer -= dt;
      if (this.dashUpdateTimer <= 0) {
        this.dashUpdateTimer = 0.08;
        this.redrawDashboard();
      }
    } else if (this.pilot && this.pilot !== 'player') {
      this.afterburnerActive = false;
      this.updateAIFlight(dt, time, enemyTargets, callbacks);
    } else {
      this.afterburnerActive = false;
      if (this.onGround) {
        this.speed = Math.max(0, this.speed - 14 * dt);
      } else {
        this.pitch = THREE.MathUtils.lerp(this.pitch, -0.35, dt * 1.5);
        this.roll = THREE.MathUtils.lerp(this.roll, 0.35, dt * 1.2);
        this.speed = THREE.MathUtils.lerp(this.speed, 22, dt * 0.8);
        this.getForward(this.tmpForward);
        this.position.addScaledVector(this.tmpForward, this.speed * dt);
        if (this.position.y <= 3.5) {
          this.applyDamage(999, 'explosion');
        }
      }
    }

    // Afterburner flame visual & callback
    const burning = this.afterburnerActive || this.boostTimer > 0;
    this.afterburnerFlame.visible = burning && this.speed > 12;
    if (this.afterburnerFlame.visible) {
      const flicker = 0.85 + Math.sin(time * 48) * 0.25;
      this.afterburnerFlame.scale.set(1, 1, flicker);
    }
    if (this.pilot === 'player' && burning !== this.wasAfterburning) {
      this.wasAfterburning = burning;
      callbacks.onAfterburner?.(burning);
    }

    // Sky Ring pass-throughs (chain boost!)
    if (!this.onGround && this.pilot === 'player') {
      for (const ring of skyRings) {
        if (ring.cooldown > 0) continue;
        if (this.position.distanceTo(ring.position) < ring.radius) {
          ring.cooldown = 5.0;
          this.boostTimer = 3.5;
          this.afterburnerCharge = 1.0;
          this.speed = Math.max(this.speed, 58);
          callbacks.onSkyRingPass?.(this, ring);
          callbacks.onHaptic?.(0.75, 130);
        }
      }
    }

    // Cartoon exhaust / afterburner / damage smoke trails!
    if (this.speed > 5 || this.pilot !== null) {
      this.exhaustTimer -= dt;
      if (this.exhaustTimer <= 0) {
        const damaged = this.hp < this.maxHp * 0.65;
        this.exhaustTimer = burning ? 0.032 : damaged ? 0.055 : 0.085;
        this.getForward(this.tmpForward);
        const exhaustPos = this.position.clone().addScaledVector(this.tmpForward, -4.1);
        const puffColor = burning
          ? 0xffab40
          : damaged
            ? 0x455a64
            : 0xffffff;
        spawnExhaust(exhaustPos, puffColor, burning ? 0.72 : damaged ? 0.78 : 0.42);
      }
    }

    this.syncTransform();
  }

  private updatePlayerFlight(
    dt: number,
    _time: number,
    input: InputState,
    spawnBomb: (pos: THREE.Vector3, vel: THREE.Vector3, team: TeamId) => void,
    callbacks: PlaneCallbacks
  ): void {
    let throttleInput = input.throttle;
    if (input.moveZ < -0.1) throttleInput = Math.max(throttleInput, -input.moveZ);
    if (input.dash) throttleInput = 1;
    if (input.isVR && input.leftHand.connected) {
      throttleInput = Math.max(throttleInput, Math.max(0, -input.leftHand.thumbstickY));
      if (input.leftHand.triggerPressed) throttleInput = 1;
    }

    // Afterburner Boost (Shift / VR Left Trigger / Sky Ring Boost!)
    const wantsBoost =
      input.dash || (input.isVR && input.leftHand.connected && input.leftHand.triggerPressed);
    if ((wantsBoost && this.afterburnerCharge > 0.06) || this.boostTimer > 0) {
      this.afterburnerActive = true;
      if (this.boostTimer <= 0) {
        this.afterburnerCharge = Math.max(0, this.afterburnerCharge - dt * 0.28);
      }
    } else {
      this.afterburnerActive = false;
      this.afterburnerCharge = Math.min(1.0, this.afterburnerCharge + dt * 0.18);
    }

    const brakeInput = input.moveZ > 0.2 ? input.moveZ : 0;

    let turnInput = input.yawInput;
    let pitchCmd = input.pitchInput;

    if (input.isVR) {
      if (input.rightHand.connected) {
        turnInput -= input.rightHand.thumbstickX * 1.15;
        pitchCmd -= input.rightHand.thumbstickY * 0.9;
      }
      if (input.leftHand.connected) {
        turnInput -= input.leftHand.thumbstickX * 0.85;
      }
    } else {
      turnInput -= input.moveX * 0.95;
      if (input.pointerLocked) {
        turnInput -= THREE.MathUtils.clamp(input.lookDeltaX * 0.14, -1.3, 1.3);
        pitchCmd -= THREE.MathUtils.clamp(input.lookDeltaY * 0.12, -1.1, 1.1);
      }
      if (input.jump) pitchCmd += 0.72;
    }

    turnInput = THREE.MathUtils.clamp(turnInput, -1.4, 1.4);
    pitchCmd = THREE.MathUtils.clamp(pitchCmd, -1.1, 1.1);

    if (this.onGround) {
      const accel = throttleInput > 0.05 ? (this.afterburnerActive ? 42 : 32) * throttleInput : -10;
      this.speed = THREE.MathUtils.clamp(this.speed + accel * dt - brakeInput * 14 * dt, 0, 48);

      this.yaw += turnInput * 0.55 * dt;
      this.roll = THREE.MathUtils.lerp(this.roll, 0, dt * 6);

      this.getForward(this.tmpForward);
      this.tmpForward.y = 0;
      this.tmpForward.normalize();
      this.position.addScaledVector(this.tmpForward, this.speed * dt);
      this.position.y = this.runway.spawnPos.y;

      if (this.speed > 10) {
        const liftFactor = THREE.MathUtils.clamp((this.speed - 10) / 7, 0, 1);
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0.2 * liftFactor, dt * 5);
      } else {
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0, dt * 5);
      }

      const reachedEndOfRunway =
        this.team === 'red'
          ? this.position.z < this.runway.endZ + 6
          : this.position.z > this.runway.endZ - 6;

      if (this.speed >= 16 || (this.speed >= 10 && (pitchCmd > 0.2 || reachedEndOfRunway))) {
        this.onGround = false;
        this.pitch = Math.max(this.pitch, 0.26);
        this.speed = Math.max(this.speed, 34);
        this.climbAssistTimer = 1.25;
        if (!this.tookOffOnce) {
          this.tookOffOnce = true;
          callbacks.onLiftoff?.(this);
          callbacks.onSound?.('plane_liftoff', this.position);
          callbacks.onHaptic?.(0.65, 160);
        }
      }
    } else {
      const maxSpd = this.afterburnerActive || this.boostTimer > 0 ? 62 : 45;
      const minSpd = 22;
      const cruiseSpd = this.afterburnerActive || this.boostTimer > 0 ? 58 : 34;
      const targetSpd =
        throttleInput > 0.1
          ? THREE.MathUtils.lerp(cruiseSpd, maxSpd, throttleInput)
          : brakeInput > 0.1
            ? minSpd
            : cruiseSpd;

      this.speed = THREE.MathUtils.lerp(this.speed, targetSpd, dt * 3.0);

      this.yaw += turnInput * 1.45 * dt;
      const targetRoll = THREE.MathUtils.clamp(turnInput * 0.56, -0.65, 0.65);
      this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, dt * 4.5);

      if (this.climbAssistTimer > 0) {
        this.climbAssistTimer = Math.max(0, this.climbAssistTimer - dt);
      }

      // Smooth panoramic cruise pitch: climb to scenic canyon altitude (~24m) then level gently so canyon + sky rings stay in view!
      if (Math.abs(pitchCmd) > 0.06) {
        this.pitch = THREE.MathUtils.clamp(this.pitch + pitchCmd * 1.25 * dt, -0.58, 0.58);
      } else if (this.climbAssistTimer > 0 && this.position.y < 23) {
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0.24, dt * 4.0);
      } else {
        this.pitch = THREE.MathUtils.lerp(this.pitch, -0.02, dt * 2.4);
      }

      if (this.position.y < 14 && this.pitch < 0.05) {
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0.24, dt * 5.0);
      }
      if (this.position.y > 68 && this.pitch > 0) {
        this.pitch = THREE.MathUtils.lerp(this.pitch, -0.18, dt * 3.5);
      }

      const maxX = 112;
      const maxZ = 118;
      if (Math.abs(this.position.x) > maxX || Math.abs(this.position.z) > maxZ) {
        const desiredYaw = Math.atan2(-this.position.x, -this.position.z);
        let diff = desiredYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += THREE.MathUtils.clamp(diff, -1, 1) * 1.9 * dt;
      }

      this.getForward(this.tmpForward);
      this.position.addScaledVector(this.tmpForward, this.speed * dt);
      this.position.y = Math.max(9.5, Math.min(78, this.position.y));
    }

    // Converging Twin Wingtip Cannons!
    if (input.fireHeld && this.fireCooldown <= 0) {
      this.fireWingCannon('player', callbacks);
    }

    // Drop Cartoon Sky Bomb!
    const dropBomb =
      input.grenadeJustPressed || (input.isVR && input.rightHand.buttonAJustPressed);
    if (dropBomb && !this.onGround && this.bombCooldown <= 0) {
      this.bombCooldown = 2.0;
      this.getForward(this.tmpForward);
      const bombPos = this.position.clone().add(new THREE.Vector3(0, -1.1, 0));
      const bombVel = this.tmpForward.clone().multiplyScalar(this.speed * 0.72);
      bombVel.y -= 5;
      spawnBomb(bombPos, bombVel, this.team);
      callbacks.onSound?.('grenade_throw', bombPos);
      callbacks.onHaptic?.(0.5, 90);
    }
  }

  private updateAIFlight(
    dt: number,
    time: number,
    enemyTargets: DamageTarget[],
    callbacks: PlaneCallbacks
  ): void {
    if (this.aiState === 'parked') {
      this.aiState = 'takeoff';
    }

    if (this.aiState === 'takeoff') {
      this.speed = Math.min(32, this.speed + 16 * dt);
      this.getForward(this.tmpForward);
      this.tmpForward.y = 0;
      this.tmpForward.normalize();
      this.position.addScaledVector(this.tmpForward, this.speed * dt);

      if (this.speed > 18) {
        this.onGround = false;
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0.28, dt * 3);
        this.position.y += 9 * dt;
      }
      if (this.position.y > 24) {
        this.aiState = 'patrol';
      }
      return;
    }

    this.onGround = false;
    this.aiPhase += dt * 0.36;
    const targetX = Math.sin(this.aiPhase) * 44;
    const targetZ = Math.sin(this.aiPhase * 0.5) * 62;
    const targetY = 27 + Math.sin(this.aiPhase * 1.4) * 9;

    const toTarget = this.tmpVec.set(
      targetX - this.position.x,
      targetY - this.position.y,
      targetZ - this.position.z
    );
    const desiredYaw = Math.atan2(-toTarget.x, -toTarget.z);
    let yawDiff = desiredYaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const turnRate = THREE.MathUtils.clamp(yawDiff * 1.4, -1.25, 1.25);
    this.yaw += turnRate * dt;
    this.roll = THREE.MathUtils.lerp(this.roll, THREE.MathUtils.clamp(turnRate * 0.55, -0.65, 0.65), dt * 3.5);

    const horizDist = Math.max(1, Math.hypot(toTarget.x, toTarget.z));
    const desiredPitch = THREE.MathUtils.clamp(Math.atan2(toTarget.y, horizDist), -0.42, 0.42);
    this.pitch = THREE.MathUtils.lerp(this.pitch, desiredPitch, dt * 2.5);

    this.speed = THREE.MathUtils.lerp(this.speed, 28, dt * 2);
    this.getForward(this.tmpForward);
    this.position.addScaledVector(this.tmpForward, this.speed * dt);

    this.aiStrafeTimer -= dt;
    if (this.aiStrafeTimer <= 0 && this.fireCooldown <= 0) {
      for (const tgt of enemyTargets) {
        if (!tgt.alive) continue;
        const dirToTgt = tgt.position.clone().sub(this.position);
        const dist = dirToTgt.length();
        if (dist < 78 && dist > 12) {
          dirToTgt.normalize();
          if (dirToTgt.dot(this.tmpForward) > 0.78) {
            this.fireWingCannon(this.team === 'blue' ? 'blue' : 'red', callbacks, dirToTgt);
            if (Math.sin(time * 3) > 0.7) {
              this.aiStrafeTimer = 0.9;
            }
            break;
          }
        }
      }
    }
  }

  private fireWingCannon(
    owner: ProjectileOwner,
    callbacks: PlaneCallbacks,
    overrideDir?: THREE.Vector3
  ): void {
    this.fireCooldown = owner === 'player' ? 0.088 : 0.26;
    this.fireSide *= -1;
    this.muzzleTimer = 0.045;
    this.muzzleLeft.visible = this.fireSide < 0;
    this.muzzleRight.visible = this.fireSide > 0;

    this.tmpEuler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpRight.set(1, 0, 0).applyQuaternion(this.tmpQuat);
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.tmpQuat);
    this.tmpForward.set(0, 0, -1).applyQuaternion(this.tmpQuat);

    const origin = this.position
      .clone()
      .addScaledVector(this.tmpRight, this.fireSide * 3.45)
      .addScaledVector(this.tmpUp, 0.82)
      .addScaledVector(this.tmpForward, 2.95);

    // Converge wingtip cannons cleanly toward the pilot's Holographic Sight line 65m ahead!
    let direction: THREE.Vector3;
    if (overrideDir) {
      direction = overrideDir.clone().normalize();
    } else {
      const aimConvergence = this.position
        .clone()
        .addScaledVector(this.tmpUp, 1.38)
        .addScaledVector(this.tmpForward, 68);
      direction = aimConvergence.sub(origin).normalize();
    }

    direction.x += (Math.random() - 0.5) * 0.015;
    direction.y += (Math.random() - 0.5) * 0.015;
    direction.z += (Math.random() - 0.5) * 0.015;
    direction.normalize();

    callbacks.onFireProjectile?.({
      id: `plane_shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      origin,
      direction,
      speed: owner === 'player' ? 132 : 88,
      damage: owner === 'player' ? 28 : 9,
      color: this.team === 'red' ? 0xffd54f : 0x40c4ff,
      owner,
      radius: 0.48
    });

    if (owner === 'player') {
      callbacks.onSound?.('gatling_shot', origin);
      callbacks.onHaptic?.(0.28, 35);
    }
  }

  private syncTransform(): void {
    this.root.position.copy(this.position);
    this.tmpEuler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.root.quaternion.setFromEuler(this.tmpEuler);
  }
}

export class PlaneSystem {
  public readonly root: THREE.Group;
  public readonly redPlane: FighterPlane;
  public readonly bluePlane: FighterPlane;
  public readonly planes: FighterPlane[];

  private parachuteGroup: THREE.Group;
  private parachuteActive = false;
  private parachuteTimer = 0;

  private exhaustPool: ExhaustPuff[] = [];
  private skyBombs: SkyBomb[] = [];
  private readonly puffGeo = new THREE.SphereGeometry(0.45, 6, 6);

  constructor(redRunway: RunwayConfig, blueRunway: RunwayConfig) {
    this.root = new THREE.Group();
    this.root.name = 'PlaneSystem';

    this.redPlane = new FighterPlane('red', redRunway);
    this.bluePlane = new FighterPlane('blue', blueRunway);
    this.planes = [this.redPlane, this.bluePlane];

    this.root.add(this.redPlane.root);
    this.root.add(this.bluePlane.root);

    // Cute colorful striped cartoon parachute canopy
    this.parachuteGroup = new THREE.Group();
    this.parachuteGroup.visible = false;
    const canopyMat1 = new THREE.MeshLambertMaterial({ color: 0xff5252, side: THREE.DoubleSide });
    const canopyMat2 = new THREE.MeshLambertMaterial({ color: 0xffd54f, side: THREE.DoubleSide });
    for (let i = 0; i < 6; i++) {
      const wedge = new THREE.Mesh(
        new THREE.SphereGeometry(2.8, 8, 6, (i / 6) * Math.PI * 2, Math.PI / 3, 0, Math.PI * 0.48),
        i % 2 === 0 ? canopyMat1 : canopyMat2
      );
      wedge.position.y = 3.2;
      this.parachuteGroup.add(wedge);
    }
    const cordMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const cordGeo = new THREE.CylinderGeometry(0.025, 0.025, 3.2, 4);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.set(Math.cos(a) * 1.1, 1.9, Math.sin(a) * 1.1);
      cord.rotation.z = Math.cos(a) * 0.36;
      cord.rotation.x = -Math.sin(a) * 0.36;
      this.parachuteGroup.add(cord);
    }
    this.root.add(this.parachuteGroup);
  }

  public reset(): void {
    this.redPlane.resetToRunway();
    this.bluePlane.resetToRunway();
    this.deactivateParachute();
    for (const bomb of this.skyBombs) {
      this.root.remove(bomb.mesh);
    }
    this.skyBombs.length = 0;
  }

  public getInteractables(): InteractableTarget[] {
    const list: InteractableTarget[] = [];
    if (this.redPlane.alive && this.redPlane.pilot === null && this.redPlane.onGround) {
      list.push({
        id: this.redPlane.id,
        kind: 'plane',
        position: this.redPlane.position.clone().add(new THREE.Vector3(0, 0.8, 0)),
        radius: 6.2,
        label: 'BOARD RED FIGHTER PLANE — TAKEOFF! [E / Grip]',
        payload: { planeId: this.redPlane.id }
      });
    }
    return list;
  }

  public getDamageTargets(): DamageTarget[] {
    return this.planes.filter((p) => p.alive).map((p) => p.getDamageTarget());
  }

  public boardPlane(planeId: string, pilotId: 'player' | string): FighterPlane | null {
    const plane = this.planes.find((p) => p.id === planeId);
    if (!plane || !plane.alive) return null;
    if (plane.pilot !== null && plane.pilot !== pilotId) return null;
    plane.pilot = pilotId;
    if (pilotId === 'player') {
      this.deactivateParachute();
    }
    return plane;
  }

  public ejectPlayer(): { ejectPos: THREE.Vector3; parachuting: boolean } | null {
    const plane = this.getPlayerPlane();
    if (!plane) return null;
    plane.pilot = null;
    const ejectPos = plane.position.clone().add(new THREE.Vector3(0, 3.0, 0));
    const airborne = !plane.onGround && plane.position.y > 12;
    if (airborne) {
      this.parachuteActive = true;
      this.parachuteTimer = 12.0;
      this.parachuteGroup.visible = true;
      this.parachuteGroup.position.copy(ejectPos);
    }
    return { ejectPos, parachuting: airborne };
  }

  public getPlayerPlane(): FighterPlane | null {
    return this.planes.find((p) => p.pilot === 'player' && p.alive) ?? null;
  }

  public triggerPlayerAfterburner(duration = 2.6): boolean {
    const plane = this.getPlayerPlane();
    if (!plane) return false;
    plane.triggerAfterburner(duration);
    return true;
  }

  public isParachuting(): boolean {
    return this.parachuteActive;
  }

  public deactivateParachute(): void {
    this.parachuteActive = false;
    this.parachuteTimer = 0;
    this.parachuteGroup.visible = false;
  }

  public update(
    dt: number,
    time: number,
    input: InputState,
    playerPos: THREE.Vector3,
    skyRings: SkyRing[],
    redTargets: DamageTarget[],
    blueTargets: DamageTarget[],
    callbacks: PlaneCallbacks
  ): void {
    const spawnExhaust = (pos: THREE.Vector3, color: number, size = 0.45) => {
      if (this.exhaustPool.length > 56) {
        const old = this.exhaustPool.shift()!;
        this.root.remove(old.mesh);
        (old.mesh.material as THREE.Material).dispose();
      }
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72
      });
      const mesh = new THREE.Mesh(this.puffGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(size);
      this.root.add(mesh);
      this.exhaustPool.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 1.6,
          0.9 + Math.random() * 1.1,
          (Math.random() - 0.5) * 1.6
        ),
        life: 0.65,
        maxLife: 0.65
      });
    };

    const spawnBomb = (pos: THREE.Vector3, vel: THREE.Vector3, team: TeamId) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.48, 8, 8),
        new THREE.MeshLambertMaterial({ color: 0x263238 })
      );
      body.scale.set(0.85, 0.85, 1.4);
      g.add(body);
      const stripe = new THREE.Mesh(
        new THREE.TorusGeometry(0.41, 0.09, 6, 10),
        new THREE.MeshBasicMaterial({ color: team === 'red' ? 0xff5252 : 0x40c4ff })
      );
      g.add(stripe);
      g.position.copy(pos);
      this.root.add(g);
      this.skyBombs.push({ mesh: g, pos: pos.clone(), vel: vel.clone(), team, life: 6.0 });
    };

    this.redPlane.update(
      dt,
      time,
      this.redPlane.pilot === 'player' ? input : null,
      skyRings,
      blueTargets,
      spawnExhaust,
      spawnBomb,
      callbacks
    );

    this.bluePlane.update(
      dt,
      time,
      this.bluePlane.pilot === 'player' ? input : null,
      skyRings,
      redTargets,
      spawnExhaust,
      spawnBomb,
      callbacks
    );

    for (let i = this.exhaustPool.length - 1; i >= 0; i--) {
      const p = this.exhaustPool[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.root.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.exhaustPool.splice(i, 1);
      } else {
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.addScalar(dt * 1.45);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = (p.life / p.maxLife) * 0.68;
      }
    }

    for (let i = this.skyBombs.length - 1; i >= 0; i--) {
      const b = this.skyBombs[i];
      b.life -= dt;
      b.vel.y -= 20 * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.x += dt * 4;

      // Explode on island/radar/bridge height or canyon floor!
      const hitIsland =
        (Math.abs(b.pos.x) < 38 && Math.abs(b.pos.z) > 43 && Math.abs(b.pos.z) < 94 && b.pos.y <= 9.5) ||
        (Math.abs(b.pos.x) < 21 && Math.abs(b.pos.z) < 21 && b.pos.y <= 7.8) ||
        (Math.abs(b.pos.x) < 5 && Math.abs(b.pos.z) <= 44 && b.pos.y <= 8.2) ||
        b.pos.y <= 0.6 ||
        b.life <= 0;

      if (hitIsland) {
        this.root.remove(b.mesh);
        this.skyBombs.splice(i, 1);
        callbacks.onBombExplode?.(b.pos.clone(), 14.0, 130, b.team);
        callbacks.onSound?.('explosion', b.pos);
      }
    }

    if (this.parachuteActive) {
      this.parachuteTimer -= dt;
      this.parachuteGroup.position.set(playerPos.x, playerPos.y + 0.5, playerPos.z);
      this.parachuteGroup.rotation.z = Math.sin(time * 3.0) * 0.14;
      if (playerPos.y <= 9.2 || this.parachuteTimer <= 0) {
        this.deactivateParachute();
      }
    }
  }
}
