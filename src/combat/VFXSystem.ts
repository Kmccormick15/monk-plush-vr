import * as THREE from 'three';

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  age: number;
  maxAge: number;
  gravity: number;
  color: THREE.Color;
}

interface CasingSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  age: number;
  maxAge: number;
  color: THREE.Color;
  bounces: number;
}

interface PuffSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  age: number;
  maxAge: number;
  color: THREE.Color;
}

interface RingSlot {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  startRadius: number;
  maxRadius: number;
}

interface BlastSlot {
  active: boolean;
  group: THREE.Group;
  outerMesh: THREE.Mesh;
  midMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  midMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  maxRadius: number;
}

interface FlashSlot {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  baseScale: number;
}

interface PopupSlot {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  age: number;
  duration: number;
  velY: number;
  baseScaleX: number;
  baseScaleY: number;
}

interface HeartSlot {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  basePos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  duration: number;
  baseScale: number;
  wobblePhase: number;
  wobbleAmp: number;
}

const MAX_CUBE_PARTICLES = 220;
const MAX_SHARD_PARTICLES = 110;
const MAX_SHELL_CASINGS = 96;
const MAX_STUFFING_PUFFS = 120;
const MAX_RINGS = 22;
const MAX_BLASTS = 14;
const MAX_FLASHES = 16;
const MAX_POPUPS = 22;
const MAX_HEARTS = 28;

function createCartoonHeartTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Plump glossy cartoon heart shape
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(64, 108);
  ctx.bezierCurveTo(16, 78, 8, 42, 32, 24);
  ctx.bezierCurveTo(48, 12, 60, 22, 64, 34);
  ctx.bezierCurveTo(68, 22, 80, 12, 96, 24);
  ctx.bezierCurveTo(120, 42, 112, 78, 64, 108);
  ctx.closePath();

  const grad = ctx.createRadialGradient(50, 44, 8, 64, 62, 56);
  grad.addColorStop(0, '#ff80ab');
  grad.addColorStop(0.55, '#ff4081');
  grad.addColorStop(1, '#e91e63');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 8;
  ctx.strokeStyle = '#3a0a24';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Cute glossy white shine
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.beginPath();
  ctx.ellipse(42, 42, 10, 6, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

const CONFETTI_COLORS = [
  0xffeb3b,
  0x00e5ff,
  0xff4081,
  0x76ff03,
  0xff9100,
  0xe040fb,
  0xffffff
];

const COMIC_WORDS = ['BONK!', 'POW!', 'BAM!', 'ZAP!', 'POP!'];

export class VFXSystem {
  private scene: THREE.Scene;
  private root: THREE.Group;

  private cubeInstanced: THREE.InstancedMesh;
  private shardInstanced: THREE.InstancedMesh;
  private casingInstanced: THREE.InstancedMesh;
  private puffInstanced: THREE.InstancedMesh;

  private cubeSlots: ParticleSlot[] = [];
  private shardSlots: ParticleSlot[] = [];
  private casingSlots: CasingSlot[] = [];
  private puffSlots: PuffSlot[] = [];

  private cubeCursor = 0;
  private shardCursor = 0;
  private casingCursor = 0;
  private puffCursor = 0;

  private rings: RingSlot[] = [];
  private ringCursor = 0;

  private blasts: BlastSlot[] = [];
  private blastCursor = 0;

  private flashes: FlashSlot[] = [];
  private flashCursor = 0;

  private popups: PopupSlot[] = [];
  private popupCursor = 0;

  private hearts: HeartSlot[] = [];
  private heartCursor = 0;
  private heartTex: THREE.CanvasTexture;

  // Reusable scratch objects (zero per-frame GC on Quest 3)
  private dummy = new THREE.Object3D();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'VFXSystemRoot';
    this.scene.add(this.root);

    // 1. Pooled Cube / Confetti InstancedMesh (1 draw call)
    const cubeGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    const cubeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.cubeInstanced = new THREE.InstancedMesh(cubeGeo, cubeMat, MAX_CUBE_PARTICLES);
    this.cubeInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cubeInstanced.frustumCulled = false;
    this.root.add(this.cubeInstanced);

    for (let i = 0; i < MAX_CUBE_PARTICLES; i++) {
      this.cubeSlots.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        age: 0,
        maxAge: 0.5,
        gravity: 12,
        color: new THREE.Color(0xffffff)
      });
      this.cubeInstanced.setMatrixAt(i, this.zeroMatrix);
      this.cubeInstanced.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }

    // 2. Pooled Crystal Shard InstancedMesh (1 draw call)
    const shardGeo = new THREE.OctahedronGeometry(0.19, 0);
    const shardMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.shardInstanced = new THREE.InstancedMesh(shardGeo, shardMat, MAX_SHARD_PARTICLES);
    this.shardInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardInstanced.frustumCulled = false;
    this.root.add(this.shardInstanced);

    for (let i = 0; i < MAX_SHARD_PARTICLES; i++) {
      this.shardSlots.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        age: 0,
        maxAge: 0.7,
        gravity: 14,
        color: new THREE.Color(0x00e5ff)
      });
      this.shardInstanced.setMatrixAt(i, this.zeroMatrix);
      this.shardInstanced.setColorAt(i, this.tmpColor.setHex(0x00e5ff));
    }

    // 3. Pooled Spinning Brass Shell Casings InstancedMesh (1 draw call!)
    const casingGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.095, 7);
    const casingMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x4a3400,
      emissiveIntensity: 0.35
    });
    this.casingInstanced = new THREE.InstancedMesh(casingGeo, casingMat, MAX_SHELL_CASINGS);
    this.casingInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingInstanced.frustumCulled = false;
    this.root.add(this.casingInstanced);

    for (let i = 0; i < MAX_SHELL_CASINGS; i++) {
      this.casingSlots.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        age: 0,
        maxAge: 1.4,
        color: new THREE.Color(0xffd54f),
        bounces: 0
      });
      this.casingInstanced.setMatrixAt(i, this.zeroMatrix);
      this.casingInstanced.setColorAt(i, this.tmpColor.setHex(0xffd54f));
    }

    // 4. Pooled Fluffy Plushie Stuffing Puffs InstancedMesh (1 draw call!)
    const puffGeo = new THREE.IcosahedronGeometry(0.24, 1);
    const puffMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x333333,
      emissiveIntensity: 0.25
    });
    this.puffInstanced = new THREE.InstancedMesh(puffGeo, puffMat, MAX_STUFFING_PUFFS);
    this.puffInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffInstanced.frustumCulled = false;
    this.root.add(this.puffInstanced);

    for (let i = 0; i < MAX_STUFFING_PUFFS; i++) {
      this.puffSlots.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
        age: 0,
        maxAge: 0.75,
        color: new THREE.Color(0xfffde7)
      });
      this.puffInstanced.setMatrixAt(i, this.zeroMatrix);
      this.puffInstanced.setColorAt(i, this.tmpColor.setHex(0xfffde7));
    }

    // 5. Pooled Shockwave Rings
    const ringGeo = new THREE.TorusGeometry(1, 0.095, 8, 32);
    ringGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.92,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({
        active: false,
        mesh,
        mat,
        age: 0,
        duration: 0.6,
        startRadius: 0.4,
        maxRadius: 6
      });
    }

    // 6. Pooled Multi-Layer Cartoon Explosion Fireballs
    const blastGeo = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < MAX_BLASTS; i++) {
      const group = new THREE.Group();
      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xff3d00,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      });
      const midMat = new THREE.MeshBasicMaterial({
        color: 0xffab00,
        transparent: true,
        opacity: 0.92,
        depthWrite: false
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xffffe0,
        transparent: true,
        opacity: 1,
        depthWrite: false
      });
      const outerMesh = new THREE.Mesh(blastGeo, outerMat);
      const midMesh = new THREE.Mesh(blastGeo, midMat);
      const innerMesh = new THREE.Mesh(blastGeo, innerMat);
      midMesh.scale.setScalar(0.75);
      innerMesh.scale.setScalar(0.46);
      group.add(outerMesh, midMesh, innerMesh);
      group.visible = false;
      this.root.add(group);
      this.blasts.push({
        active: false,
        group,
        outerMesh,
        midMesh,
        innerMesh,
        outerMat,
        midMat,
        innerMat,
        age: 0,
        duration: 0.52,
        maxRadius: 3.5
      });
    }

    // 7. Pooled Star Muzzle Flashes
    const flashGeo = new THREE.OctahedronGeometry(0.26, 0);
    for (let i = 0; i < MAX_FLASHES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfff59d,
        transparent: true,
        opacity: 0.96,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(flashGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.flashes.push({
        active: false,
        mesh,
        mat,
        age: 0,
        duration: 0.085,
        baseScale: 1
      });
    }

    // 8. Pooled 3D Floating Text & Comic Popups
    for (let i = 0; i < MAX_POPUPS; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 160;
      const ctx = canvas.getContext('2d')!;
      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      const mat = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 100;
      this.root.add(sprite);
      this.popups.push({
        active: false,
        sprite,
        mat,
        canvas,
        ctx,
        texture,
        age: 0,
        duration: 1.35,
        velY: 1.4,
        baseScaleX: 2.6,
        baseScaleY: 0.82
      });
    }

    // 9. Pooled Floating Pink/Red Cartoon Hearts (for petting/healing Boxer Buddy!)
    this.heartTex = createCartoonHeartTexture();
    for (let i = 0; i < MAX_HEARTS; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.heartTex,
        transparent: true,
        depthTest: false,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 105;
      this.root.add(sprite);
      this.hearts.push({
        active: false,
        sprite,
        mat,
        basePos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        duration: 1.35,
        baseScale: 0.55,
        wobblePhase: 0,
        wobbleAmp: 0.22
      });
    }
  }

  private allocCube(): ParticleSlot {
    const slot = this.cubeSlots[this.cubeCursor];
    this.cubeCursor = (this.cubeCursor + 1) % MAX_CUBE_PARTICLES;
    return slot;
  }

  private allocShard(): ParticleSlot {
    const slot = this.shardSlots[this.shardCursor];
    this.shardCursor = (this.shardCursor + 1) % MAX_SHARD_PARTICLES;
    return slot;
  }

  private allocCasing(): CasingSlot {
    const slot = this.casingSlots[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % MAX_SHELL_CASINGS;
    return slot;
  }

  private allocPuff(): PuffSlot {
    const slot = this.puffSlots[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % MAX_STUFFING_PUFFS;
    return slot;
  }

  /**
   * Ejects a spinning cartoon brass shell casing (or red shotgun shell!) from the weapon.
   */
  public spawnShellCasing(
    pos: THREE.Vector3,
    rightDir: THREE.Vector3,
    upDir?: THREE.Vector3,
    color = 0xffd54f,
    scale = 1.15
  ): void {
    const c = this.allocCasing();
    c.active = true;
    c.pos.copy(pos);
    const up = upDir ?? new THREE.Vector3(0, 1, 0);
    const rightSpeed = 2.1 + Math.random() * 1.4;
    const upSpeed = 2.0 + Math.random() * 1.5;
    c.vel
      .copy(rightDir)
      .multiplyScalar(rightSpeed)
      .addScaledVector(up, upSpeed);
    c.vel.x += (Math.random() - 0.5) * 0.8;
    c.vel.z += (Math.random() - 0.5) * 0.8;
    c.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    c.rotVel.set(
      (Math.random() - 0.5) * 24,
      14 + Math.random() * 12,
      (Math.random() - 0.5) * 24
    );
    c.scale = scale;
    c.age = 0;
    c.maxAge = 1.2 + Math.random() * 0.45;
    c.color.setHex(color);
    c.bounces = 0;
  }

  /**
   * Bursts fluffy white/tinted cartoon plushie stuffing puffs! Zero gore, 100% tactile fun!
   */
  public spawnStuffingPuffs(
    pos: THREE.Vector3,
    count = 8,
    tintColor = 0xfffde7
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.allocPuff();
      p.active = true;
      p.pos.copy(pos).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.45,
          (Math.random() - 0.5) * 0.45,
          (Math.random() - 0.5) * 0.45
        )
      );
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.8;
      p.vel.set(Math.cos(angle) * spd, 1.5 + Math.random() * 3.4, Math.sin(angle) * spd);
      p.scale = 0.65 + Math.random() * 0.95;
      p.age = 0;
      p.maxAge = 0.45 + Math.random() * 0.42;
      p.color.setHex(i % 3 === 0 ? tintColor : 0xfffdf5);
    }
  }

  public spawnHitSparks(pos: THREE.Vector3, color = 0xffeb3b, count = 8): void {
    for (let i = 0; i < count; i++) {
      const p = this.allocCube();
      p.active = true;
      p.pos.copy(pos);
      const theta = Math.random() * Math.PI * 2;
      const speed = 2.5 + Math.random() * 5.8;
      p.vel.set(
        Math.cos(theta) * speed,
        1.8 + Math.random() * 4.5,
        Math.sin(theta) * speed
      );
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.rotVel.set(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16
      );
      p.scale = 0.55 + Math.random() * 0.7;
      p.age = 0;
      p.maxAge = 0.26 + Math.random() * 0.28;
      p.gravity = 13;
      p.color.setHex(color);
    }
  }

  public spawnMuzzleFlash(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    color = 0xfff176,
    scale = 1
  ): void {
    const slot = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % MAX_FLASHES;
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.085;
    slot.baseScale = scale;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 1;
    slot.mesh.position.copy(pos).addScaledVector(dir, 0.14);
    slot.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    slot.mesh.scale.set(scale * 1.15, scale * 1.15, scale * 1.65);
    slot.mesh.visible = true;
  }

  public spawnKOBurst(pos: THREE.Vector3, primaryColor = 0x76ff03): void {
    // Fluffy cartoon plushie stuffing burst + bright confetti + starburst shards (zero gore!)
    this.spawnStuffingPuffs(pos, 14, primaryColor);

    for (let i = 0; i < 24; i++) {
      const p = this.allocCube();
      p.active = true;
      p.pos.copy(pos).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.6,
          Math.random() * 0.75,
          (Math.random() - 0.5) * 0.6
        )
      );
      const theta = Math.random() * Math.PI * 2;
      const speed = 3.2 + Math.random() * 7.2;
      p.vel.set(
        Math.cos(theta) * speed,
        3.8 + Math.random() * 6.0,
        Math.sin(theta) * speed
      );
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.rotVel.set(
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18
      );
      p.scale = 0.8 + Math.random() * 0.95;
      p.age = 0;
      p.maxAge = 0.58 + Math.random() * 0.45;
      p.gravity = 11;
      const hex =
        i % 3 === 0
          ? primaryColor
          : CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      p.color.setHex(hex);
    }

    for (let i = 0; i < 10; i++) {
      const s = this.allocShard();
      s.active = true;
      s.pos.copy(pos);
      const angle = (i / 10) * Math.PI * 2;
      s.vel.set(Math.cos(angle) * 6.0, 4.4 + Math.random() * 2.8, Math.sin(angle) * 6.0);
      s.rot.set(Math.random() * 6, Math.random() * 6, 0);
      s.rotVel.set(9, 11, 7);
      s.scale = 1.05 + Math.random() * 0.55;
      s.age = 0;
      s.maxAge = 0.6;
      s.gravity = 10;
      s.color.setHex(i % 2 === 0 ? 0xffeb3b : 0xffffff);
    }

    this.spawnShockwave(pos, primaryColor, 3.6, 0.42);
  }

  public spawnCrystalShatter(pos: THREE.Vector3, color = 0x00e5ff): void {
    for (let i = 0; i < 18; i++) {
      const s = this.allocShard();
      s.active = true;
      s.pos.copy(pos);
      const theta = Math.random() * Math.PI * 2;
      const speed = 3.2 + Math.random() * 6.8;
      s.vel.set(
        Math.cos(theta) * speed,
        2.8 + Math.random() * 6.0,
        Math.sin(theta) * speed
      );
      s.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      s.rotVel.set(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16
      );
      s.scale = 0.85 + Math.random() * 1.0;
      s.age = 0;
      s.maxAge = 0.55 + Math.random() * 0.45;
      s.gravity = 12;
      s.color.setHex(i % 3 === 0 ? 0xffffff : color);
    }
    this.spawnShockwave(pos, color, 3.2, 0.38);
  }

  public spawnShockwave(
    pos: THREE.Vector3,
    color = 0xffd54f,
    maxRadius = 6,
    duration = 0.55
  ): void {
    const slot = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.startRadius = 0.38;
    slot.maxRadius = maxRadius;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.96;
    slot.mesh.position.copy(pos);
    slot.mesh.position.y = Math.max(pos.y, 0.14);
    slot.mesh.scale.setScalar(slot.startRadius);
    slot.mesh.visible = true;
  }

  public spawnExplosion(pos: THREE.Vector3, radius = 4.5, color = 0xff5722): void {
    const slot = this.blasts[this.blastCursor];
    this.blastCursor = (this.blastCursor + 1) % MAX_BLASTS;
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.54;
    slot.maxRadius = radius * 0.72;
    slot.outerMat.color.setHex(color);
    slot.outerMat.opacity = 0.92;
    slot.midMat.color.setHex(0xffca28);
    slot.midMat.opacity = 0.96;
    slot.innerMat.color.setHex(0xffffe0);
    slot.innerMat.opacity = 1;
    slot.group.position.copy(pos);
    slot.group.scale.setScalar(0.32);
    slot.group.visible = true;

    this.spawnShockwave(pos, color, radius * 1.32, 0.56);
    this.spawnHitSparks(pos, color, 18);
    this.spawnHitSparks(pos, 0xfff176, 12);
    this.spawnStuffingPuffs(pos, 10, 0xffe0b2);
  }

  public spawnPopup(
    pos: THREE.Vector3,
    text: string,
    color = '#ffeb3b',
    scale = 1
  ): void {
    const slot = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % MAX_POPUPS;

    const { ctx, canvas } = slot;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.font = '900 44px "Fredoka", "Nunito", "Arial Rounded MT Bold", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.lineWidth = 12;
    ctx.strokeStyle = '#1b1429';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2);

    ctx.fillStyle = color;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    slot.texture.needsUpdate = true;
    slot.active = true;
    slot.age = 0;
    slot.duration = 1.4;
    slot.velY = 1.38;
    slot.baseScaleX = 2.85 * scale;
    slot.baseScaleY = 0.88 * scale;
    slot.mat.opacity = 1;
    slot.sprite.position.copy(pos);
    slot.sprite.scale.set(slot.baseScaleX * 0.4, slot.baseScaleY * 0.4, 1);
    slot.sprite.visible = true;
  }

  /**
   * Bold comic-book starburst pop-text ("BONK!", "BOOM!", "CRIT x2.5!", "MEGA STREAK!")
   */
  public spawnComicPop(
    pos: THREE.Vector3,
    text?: string,
    fillColor = '#ffeb3b',
    scale = 1.15
  ): void {
    const label = text ?? COMIC_WORDS[Math.floor(Math.random() * COMIC_WORDS.length)];
    const slot = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % MAX_POPUPS;

    const { ctx, canvas } = slot;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    // Comic starburst polygon behind the word!
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((Math.random() - 0.5) * 0.14);
    ctx.beginPath();
    const spikes = 14;
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i / (spikes * 2)) * Math.PI * 2;
      const rx = i % 2 === 0 ? 228 : 168;
      const ry = i % 2 === 0 ? 70 : 44;
      const x = Math.cos(angle) * rx;
      const y = Math.sin(angle) * ry;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#ff3d00';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#1b1429';
    ctx.stroke();

    // Bold comic lettering
    ctx.font = '900 50px "Fredoka", "Impact", "Arial Rounded MT Bold", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 13;
    ctx.strokeStyle = '#1b1429';
    ctx.lineJoin = 'round';
    ctx.strokeText(label, 0, 2);
    ctx.fillStyle = fillColor;
    ctx.fillText(label, 0, 2);
    ctx.restore();

    slot.texture.needsUpdate = true;
    slot.active = true;
    slot.age = 0;
    slot.duration = 1.05;
    slot.velY = 1.75;
    slot.baseScaleX = 2.9 * scale;
    slot.baseScaleY = 0.92 * scale;
    slot.mat.opacity = 1;
    slot.sprite.position.copy(pos);
    slot.sprite.scale.set(slot.baseScaleX * 0.35, slot.baseScaleY * 0.35, 1);
    slot.sprite.visible = true;
  }

  public spawnFireworks(center: THREE.Vector3, count = 6): void {
    const goldPalette = [0xffd54f, 0xffeb3b, 0x00e5ff, 0xff4081, 0x76ff03, 0xe040fb, 0xffffff];
    for (let i = 0; i < count; i++) {
      const offset = new THREE.Vector3(
        (Math.random() - 0.5) * 18,
        4.5 + Math.random() * 9,
        (Math.random() - 0.5) * 18
      );
      const burstPos = center.clone().add(offset);
      const hex = goldPalette[i % goldPalette.length];
      this.spawnKOBurst(burstPos, hex);
      this.spawnCrystalShatter(burstPos, 0xffd54f);
    }
  }

  /**
   * Spawns adorable floating pink/red cartoon hearts drifting upward with gentle wobble!
   */
  public spawnHearts(pos: THREE.Vector3, count = 9): void {
    for (let i = 0; i < count; i++) {
      const h = this.hearts[this.heartCursor];
      this.heartCursor = (this.heartCursor + 1) % MAX_HEARTS;

      const angle = (i / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const spreadR = 0.2 + Math.random() * 0.55;
      h.basePos.set(
        pos.x + Math.cos(angle) * spreadR,
        pos.y + Math.random() * 0.35,
        pos.z + Math.sin(angle) * spreadR
      );
      h.vel.set(
        Math.cos(angle) * (0.35 + Math.random() * 0.45),
        1.15 + Math.random() * 0.85,
        Math.sin(angle) * (0.35 + Math.random() * 0.45)
      );
      h.active = true;
      h.age = 0;
      h.duration = 1.15 + Math.random() * 0.45;
      h.baseScale = 0.42 + Math.random() * 0.28;
      h.wobblePhase = Math.random() * Math.PI * 2;
      h.wobbleAmp = 0.14 + Math.random() * 0.14;
      h.mat.opacity = 1;
      h.mat.color.setHex(i % 3 === 0 ? 0xff80ab : i % 3 === 1 ? 0xff4081 : 0xff5252);
      h.sprite.position.copy(h.basePos);
      h.sprite.scale.setScalar(h.baseScale * 0.3);
      h.sprite.visible = true;
    }
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);

    // 1. Cube / Confetti particles
    let cubesDirty = false;
    for (let i = 0; i < MAX_CUBE_PARTICLES; i++) {
      const p = this.cubeSlots[i];
      if (!p.active) continue;
      cubesDirty = true;
      p.age += clampedDt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.cubeInstanced.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      p.vel.y -= p.gravity * clampedDt;
      p.pos.addScaledVector(p.vel, clampedDt);
      if (p.pos.y < 0.08) {
        p.pos.y = 0.08;
        p.vel.y = Math.abs(p.vel.y) * 0.42;
        p.vel.x *= 0.8;
        p.vel.z *= 0.8;
      }
      p.rot.x += p.rotVel.x * clampedDt;
      p.rot.y += p.rotVel.y * clampedDt;
      p.rot.z += p.rotVel.z * clampedDt;

      const t = 1 - p.age / p.maxAge;
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.copy(p.rot);
      this.dummy.scale.setScalar(p.scale * Math.max(0.01, t));
      this.dummy.updateMatrix();
      this.cubeInstanced.setMatrixAt(i, this.dummy.matrix);
      this.cubeInstanced.setColorAt(i, p.color);
    }
    if (cubesDirty) {
      this.cubeInstanced.instanceMatrix.needsUpdate = true;
      if (this.cubeInstanced.instanceColor) {
        this.cubeInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 2. Crystal shard particles
    let shardsDirty = false;
    for (let i = 0; i < MAX_SHARD_PARTICLES; i++) {
      const s = this.shardSlots[i];
      if (!s.active) continue;
      shardsDirty = true;
      s.age += clampedDt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.shardInstanced.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      s.vel.y -= s.gravity * clampedDt;
      s.pos.addScaledVector(s.vel, clampedDt);
      s.rot.x += s.rotVel.x * clampedDt;
      s.rot.y += s.rotVel.y * clampedDt;
      s.rot.z += s.rotVel.z * clampedDt;

      const t = 1 - s.age / s.maxAge;
      this.dummy.position.copy(s.pos);
      this.dummy.rotation.copy(s.rot);
      this.dummy.scale.setScalar(s.scale * Math.max(0.01, t));
      this.dummy.updateMatrix();
      this.shardInstanced.setMatrixAt(i, this.dummy.matrix);
      this.shardInstanced.setColorAt(i, s.color);
    }
    if (shardsDirty) {
      this.shardInstanced.instanceMatrix.needsUpdate = true;
      if (this.shardInstanced.instanceColor) {
        this.shardInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 3. Spinning Brass Shell Casings
    let casingsDirty = false;
    for (let i = 0; i < MAX_SHELL_CASINGS; i++) {
      const c = this.casingSlots[i];
      if (!c.active) continue;
      casingsDirty = true;
      c.age += clampedDt;
      if (c.age >= c.maxAge) {
        c.active = false;
        this.casingInstanced.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      c.vel.y -= 16.5 * clampedDt;
      c.pos.addScaledVector(c.vel, clampedDt);
      if (c.pos.y < 0.05) {
        c.pos.y = 0.05;
        if (c.vel.y < -0.5) {
          c.vel.y = -c.vel.y * 0.48;
          c.vel.x *= 0.72;
          c.vel.z *= 0.72;
          c.rotVel.multiplyScalar(0.65);
          c.bounces++;
        } else {
          c.vel.y = 0;
          c.vel.x *= 0.86;
          c.vel.z *= 0.86;
        }
      }
      c.rot.x += c.rotVel.x * clampedDt;
      c.rot.y += c.rotVel.y * clampedDt;
      c.rot.z += c.rotVel.z * clampedDt;

      const fade = c.age > c.maxAge * 0.75 ? 1 - (c.age - c.maxAge * 0.75) / (c.maxAge * 0.25) : 1;
      this.dummy.position.copy(c.pos);
      this.dummy.rotation.copy(c.rot);
      this.dummy.scale.setScalar(c.scale * Math.max(0.01, fade));
      this.dummy.updateMatrix();
      this.casingInstanced.setMatrixAt(i, this.dummy.matrix);
      this.casingInstanced.setColorAt(i, c.color);
    }
    if (casingsDirty) {
      this.casingInstanced.instanceMatrix.needsUpdate = true;
      if (this.casingInstanced.instanceColor) {
        this.casingInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 4. Fluffy Plushie Stuffing Puffs
    let puffsDirty = false;
    for (let i = 0; i < MAX_STUFFING_PUFFS; i++) {
      const p = this.puffSlots[i];
      if (!p.active) continue;
      puffsDirty = true;
      p.age += clampedDt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.puffInstanced.setMatrixAt(i, this.zeroMatrix);
        continue;
      }
      // Air drag + gentle floaty lift then soft fall
      p.vel.multiplyScalar(Math.max(0, 1 - clampedDt * 3.8));
      p.vel.y -= 2.2 * clampedDt;
      p.pos.addScaledVector(p.vel, clampedDt);

      const life = p.age / p.maxAge;
      const puffScale =
        life < 0.25
          ? p.scale * (0.4 + (life / 0.25) * 0.8)
          : p.scale * 1.2 * Math.max(0.01, 1 - (life - 0.25) / 0.75);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(life * 2, life * 3, 0);
      this.dummy.scale.setScalar(puffScale);
      this.dummy.updateMatrix();
      this.puffInstanced.setMatrixAt(i, this.dummy.matrix);
      this.puffInstanced.setColorAt(i, p.color);
    }
    if (puffsDirty) {
      this.puffInstanced.instanceMatrix.needsUpdate = true;
      if (this.puffInstanced.instanceColor) {
        this.puffInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 5. Shockwave rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += clampedDt;
      if (r.age >= r.duration) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = r.age / r.duration;
      const eased = 1 - Math.pow(1 - p, 2.2);
      const radius = r.startRadius + (r.maxRadius - r.startRadius) * eased;
      r.mesh.scale.set(radius, 1, radius);
      r.mat.opacity = Math.max(0, 1 - p);
    }

    // 6. Multi-layer cartoon fireballs
    for (const b of this.blasts) {
      if (!b.active) continue;
      b.age += clampedDt;
      if (b.age >= b.duration) {
        b.active = false;
        b.group.visible = false;
        continue;
      }
      const p = b.age / b.duration;
      const easeOut = 1 - Math.pow(1 - p, 3);
      const s = 0.28 + b.maxRadius * easeOut;
      b.group.scale.setScalar(s);
      b.group.rotation.y += clampedDt * 4.0;
      b.group.rotation.x += clampedDt * 2.5;
      b.outerMat.opacity = Math.max(0, (1 - p) * 0.9);
      b.midMat.opacity = Math.max(0, (1 - p * 1.15) * 0.95);
      b.innerMat.opacity = Math.max(0, 1 - p * 1.45);
    }

    // 7. Muzzle flashes
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.age += clampedDt;
      if (f.age >= f.duration) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      const t = 1 - f.age / f.duration;
      f.mat.opacity = t;
      f.mesh.scale.setScalar(f.baseScale * (0.65 + t * 0.85));
    }

    // 8. Floating 3D popups & comic bursts
    for (const pop of this.popups) {
      if (!pop.active) continue;
      pop.age += clampedDt;
      if (pop.age >= pop.duration) {
        pop.active = false;
        pop.sprite.visible = false;
        continue;
      }
      const p = pop.age / pop.duration;
      pop.sprite.position.y += pop.velY * clampedDt * (1 - p * 0.5);
      const popIn =
        p < 0.14
          ? 0.45 + (p / 0.14) * 0.78
          : p < 0.28
          ? 1.23 - ((p - 0.14) / 0.14) * 0.23
          : 1.0;
      pop.sprite.scale.set(pop.baseScaleX * popIn, pop.baseScaleY * popIn, 1);
      pop.mat.opacity = p > 0.68 ? Math.max(0, 1 - (p - 0.68) / 0.32) : 1;
    }

    // 9. Floating cartoon hearts
    for (const h of this.hearts) {
      if (!h.active) continue;
      h.age += clampedDt;
      if (h.age >= h.duration) {
        h.active = false;
        h.sprite.visible = false;
        continue;
      }
      const p = h.age / h.duration;
      h.basePos.addScaledVector(h.vel, clampedDt);
      h.vel.x *= Math.max(0, 1 - clampedDt * 1.4);
      h.vel.z *= Math.max(0, 1 - clampedDt * 1.4);
      const wobble = Math.sin(h.age * 6.5 + h.wobblePhase) * h.wobbleAmp;
      h.sprite.position.set(h.basePos.x + wobble, h.basePos.y, h.basePos.z);
      const popIn =
        p < 0.16
          ? 0.35 + (p / 0.16) * 0.85
          : p < 0.3
          ? 1.2 - ((p - 0.16) / 0.14) * 0.2
          : 1.0 + Math.sin(h.age * 8 + h.wobblePhase) * 0.08;
      h.sprite.scale.setScalar(h.baseScale * popIn);
      h.mat.opacity = p > 0.65 ? Math.max(0, 1 - (p - 0.65) / 0.35) : 1;
    }
  }

  public clear(): void {
    for (let i = 0; i < MAX_CUBE_PARTICLES; i++) {
      this.cubeSlots[i].active = false;
      this.cubeInstanced.setMatrixAt(i, this.zeroMatrix);
    }
    this.cubeInstanced.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SHARD_PARTICLES; i++) {
      this.shardSlots[i].active = false;
      this.shardInstanced.setMatrixAt(i, this.zeroMatrix);
    }
    this.shardInstanced.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SHELL_CASINGS; i++) {
      this.casingSlots[i].active = false;
      this.casingInstanced.setMatrixAt(i, this.zeroMatrix);
    }
    this.casingInstanced.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_STUFFING_PUFFS; i++) {
      this.puffSlots[i].active = false;
      this.puffInstanced.setMatrixAt(i, this.zeroMatrix);
    }
    this.puffInstanced.instanceMatrix.needsUpdate = true;

    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const b of this.blasts) {
      b.active = false;
      b.group.visible = false;
    }
    for (const f of this.flashes) {
      f.active = false;
      f.mesh.visible = false;
    }
    for (const p of this.popups) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const h of this.hearts) {
      h.active = false;
      h.sprite.visible = false;
    }
  }

  public dispose(): void {
    this.clear();
    this.scene.remove(this.root);
    this.cubeInstanced.geometry.dispose();
    (this.cubeInstanced.material as THREE.Material).dispose();
    this.shardInstanced.geometry.dispose();
    (this.shardInstanced.material as THREE.Material).dispose();
    this.casingInstanced.geometry.dispose();
    (this.casingInstanced.material as THREE.Material).dispose();
    this.puffInstanced.geometry.dispose();
    (this.puffInstanced.material as THREE.Material).dispose();
    for (const p of this.popups) {
      p.texture.dispose();
      p.mat.dispose();
    }
    this.heartTex.dispose();
    for (const h of this.hearts) {
      h.mat.dispose();
    }
  }
}
