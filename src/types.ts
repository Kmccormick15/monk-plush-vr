import * as THREE from 'three';

export type GameMode = 'hub' | 'adventure' | 'boss' | 'skywar' | 'zombies';

export type ColliderTag =
  | 'ground'
  | 'wall'
  | 'climb'
  | 'bounce'
  | 'safezone'
  | 'runway'
  | 'portal';

export interface ColliderBox {
  min: THREE.Vector3;
  max: THREE.Vector3;
  tag?: ColliderTag;
  bouncePower?: number;
  id?: string;
}

export type WeaponId =
  | 'acorn_pistol'
  | 'banana_shotgun'
  | 'crystal_rifle'
  | 'plasma_launcher'
  | 'monk_gatling';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  tier: number;
  killsRequired: number;
  damage: number;
  fireRate: number;
  pellets: number;
  spread: number;
  projectileSpeed: number;
  ammoCost: number;
  magSize: number;
  color: number;
  description: string;
  isAuto: boolean;
}

export const WEAPON_ORDER: WeaponId[] = [
  'acorn_pistol',
  'banana_shotgun',
  'crystal_rifle',
  'plasma_launcher',
  'monk_gatling'
];

export const WEAPON_DEFS: Record<WeaponId, WeaponDef> = {
  acorn_pistol: {
    id: 'acorn_pistol',
    name: 'Acorn Pop Pistol',
    tier: 1,
    killsRequired: 0,
    damage: 24,
    fireRate: 4.5,
    pellets: 1,
    spread: 0.015,
    projectileSpeed: 58,
    ammoCost: 0,
    magSize: 16,
    color: 0xffb74d,
    description: 'Reliable starter plush-blaster with crisp acorn pops.',
    isAuto: false
  },
  banana_shotgun: {
    id: 'banana_shotgun',
    name: 'Banana Boom Shotgun',
    tier: 2,
    killsRequired: 3,
    damage: 16,
    fireRate: 1.4,
    pellets: 6,
    spread: 0.085,
    projectileSpeed: 50,
    ammoCost: 1,
    magSize: 8,
    color: 0xffeb3b,
    description: 'Fires 6 punchy banana shells in a wide cartoon spread!',
    isAuto: false
  },
  crystal_rifle: {
    id: 'crystal_rifle',
    name: 'Crystal Pulse Rifle',
    tier: 3,
    killsRequired: 7,
    damage: 22,
    fireRate: 8.5,
    pellets: 1,
    spread: 0.025,
    projectileSpeed: 74,
    ammoCost: 1,
    magSize: 28,
    color: 0x00e5ff,
    description: 'Rapid-fire cyan crystal-bolt assault rifle!',
    isAuto: true
  },
  plasma_launcher: {
    id: 'plasma_launcher',
    name: 'Plasma Orb Launcher',
    tier: 4,
    killsRequired: 12,
    damage: 68,
    fireRate: 1.25,
    pellets: 1,
    spread: 0.012,
    projectileSpeed: 34,
    ammoCost: 2,
    magSize: 6,
    color: 0xe040fb,
    description: 'Launches glowing bouncy plasma orbs with huge splash boom!',
    isAuto: false
  },
  monk_gatling: {
    id: 'monk_gatling',
    name: 'Monk Brass Gatling',
    tier: 5,
    killsRequired: 20,
    damage: 18,
    fireRate: 15,
    pellets: 1,
    spread: 0.045,
    projectileSpeed: 82,
    ammoCost: 1,
    magSize: 60,
    color: 0xffd54f,
    description: 'Spinning 6-barrel handheld minigun! Steal from turret gunners!',
    isAuto: true
  }
};

export interface SkinDef {
  id: string;
  name: string;
  cost: number;
  furColor: number;
  bellyColor: number;
  sashColor: number;
  accentColor: number;
  emissive?: number;
  hasCrown?: boolean;
  description: string;
  unlockOnly?: boolean;
}

export const MONK_SKINS: SkinDef[] = [
  {
    id: 'classic',
    name: 'Classic Monk Plush',
    cost: 0,
    furColor: 0x8d5524,
    bellyColor: 0xf1c27d,
    sashColor: 0xff7043,
    accentColor: 0xffd54f,
    description: 'Original warm stitched plush monkey with monk beads.'
  },
  {
    id: 'cyber_neon',
    name: 'Cyber Neon Plush',
    cost: 40,
    furColor: 0x1a237e,
    bellyColor: 0x00e5ff,
    sashColor: 0xff00e5,
    accentColor: 0x76ff03,
    emissive: 0x004d66,
    description: 'Glowing electric arcade neon fleece!'
  },
  {
    id: 'ice_crystal',
    name: 'Ice Crystal Plush',
    cost: 60,
    furColor: 0x4fc3f7,
    bellyColor: 0xe1f5fe,
    sashColor: 0x0288d1,
    accentColor: 0x80deea,
    emissive: 0x013a54,
    description: 'Frosted Crystal Mountain explorer fleece.'
  },
  {
    id: 'crimson_pilot',
    name: 'Crimson Ace Pilot',
    cost: 80,
    furColor: 0xc62828,
    bellyColor: 0xffccbc,
    sashColor: 0xffd600,
    accentColor: 0xffffff,
    description: 'Red Airfield aviator jacket & golden goggles!'
  },
  {
    id: 'royal_gold',
    name: 'Royal Gold Monk',
    cost: 120,
    furColor: 0xffb300,
    bellyColor: 0xfff8e1,
    sashColor: 0x7b1fa2,
    accentColor: 0xffe082,
    emissive: 0x3d2800,
    description: 'Shimmering golden plush champion.'
  },
  {
    id: 'golden_crown',
    name: 'Titan Crown Champion',
    cost: 0,
    furColor: 0xffca28,
    bellyColor: 0xfffde7,
    sashColor: 0x6a1b9a,
    accentColor: 0x00e5ff,
    emissive: 0x4a3100,
    hasCrown: true,
    unlockOnly: true,
    description: 'Defeat the Level 100 Crystal Titan Boss to unlock!'
  }
];

export interface PlayerState {
  hp: number;
  maxHp: number;
  crystals: number;
  kills: number;
  totalKills: number;
  level: number; // 1..100
  checkpointLevel: 0 | 33 | 50 | 90;
  hardcoreNoCheckpoints: boolean;
  weaponTier: number; // 1..5
  activeWeapon: WeaponId;
  upgradedGunCopies: number; // 0..3
  killsWithCurrentCopy: number;
  shells: number;
  grenades: number;
  smokeBombs: number;
  unlockedSkins: string[];
  activeSkin: string;
  inSafeZone: boolean;
  inPlane: boolean;
  inTurret: boolean;
  tutorialStep: number;
  hasGatlingBonus: boolean;
  redScore: number;
  blueScore: number;
  bossUnlocked?: boolean;
  ammoInMag?: number;
}

export function createDefaultPlayerState(): PlayerState {
  return {
    hp: 100,
    maxHp: 100,
    crystals: 20,
    kills: 0,
    totalKills: 0,
    level: 1,
    checkpointLevel: 0,
    hardcoreNoCheckpoints: false,
    weaponTier: 1,
    activeWeapon: 'acorn_pistol',
    upgradedGunCopies: 0,
    killsWithCurrentCopy: 0,
    shells: 48,
    grenades: 3,
    smokeBombs: 3,
    unlockedSkins: ['classic'],
    activeSkin: 'classic',
    inSafeZone: true,
    inPlane: false,
    inTurret: false,
    tutorialStep: 0,
    hasGatlingBonus: false,
    redScore: 0,
    blueScore: 0,
    bossUnlocked: false,
    ammoInMag: WEAPON_DEFS.acorn_pistol.magSize
  };
}

export type InteractableKind =
  | 'shop'
  | 'upgrade'
  | 'portal'
  | 'crystal'
  | 'loot'
  | 'plane'
  | 'turret'
  | 'tutorial_sell'
  | 'skin_mirror'
  | 'hardcore_toggle';

export interface InteractableTarget {
  id: string;
  kind: InteractableKind;
  position: THREE.Vector3;
  radius: number;
  label: string;
  payload?: any;
}

export type TeamId = 'red' | 'blue' | 'neutral' | 'zombie' | 'boss';

export type ProjectileOwner = 'player' | 'enemy' | 'red' | 'blue' | 'boss';

export interface ProjectileEvent {
  id: string;
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  damage: number;
  color: number;
  owner: ProjectileOwner;
  weaponId?: WeaponId;
  splashRadius?: number;
  bouncy?: boolean;
  radius?: number;
}

export type DamageTargetKind =
  | 'enemy'
  | 'boss'
  | 'boss_weakspot'
  | 'target_dummy'
  | 'plane'
  | 'bot'
  | 'player';

export interface DamageTarget {
  id: string;
  kind: DamageTargetKind;
  team?: TeamId;
  position: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  onHit: (
    damage: number,
    hitPos: THREE.Vector3,
    source: ProjectileOwner | 'explosion',
    weaponId?: WeaponId
  ) => void;
}

export type EnemyKind =
  | 'shambler'
  | 'runner'
  | 'brute'
  | 'bot_assault'
  | 'bot_turret'
  | 'bot_pilot';

export interface EnemyEntity {
  id: string;
  kind: EnemyKind;
  team: TeamId;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  alive: boolean;
  carryingWeapon?: WeaponId;
  inTurretId?: string | null;
  inPlaneId?: string | null;
  confusedTimer?: number;
}

export interface SmokeCloud {
  id: string;
  position: THREE.Vector3;
  radius: number;
  remaining: number;
  maxDuration: number;
}

export type BuddyState =
  | 'following'
  | 'guarding'
  | 'fetching'
  | 'needs_help'
  | 'dizzy'
  | 'super_boost';

export interface BuddySnapshot {
  hp: number;
  maxHp: number;
  state: BuddyState;
  boostTimer: number;
  distanceToPlayer: number;
}

export interface HudSnapshot {
  mode: GameMode;
  hp: number;
  maxHp: number;
  crystals: number;
  kills: number;
  totalKills: number;
  level: number;
  checkpointLevel: 0 | 33 | 50 | 90;
  hardcoreNoCheckpoints: boolean;
  weaponTier: number;
  activeWeapon: WeaponId;
  weaponName: string;
  upgradedGunCopies: number;
  killsWithCurrentCopy: number;
  ammoInMag: number;
  magSize: number;
  shells: number;
  grenades: number;
  smokeBombs: number;
  inSafeZone: boolean;
  inPlane: boolean;
  inTurret: boolean;
  tutorialStep: number;
  hasGatlingBonus: boolean;
  redScore: number;
  blueScore: number;
  scoreLimit: number;
  bossActive: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossPhase: number;
  bossUnlocked: boolean;
  waveNumber: number;
  nearbyInteractable: InteractableTarget | null;
  isVR: boolean;
  planeSpeed?: number;
  planeAltitude?: number;
  buddy?: BuddySnapshot;
  weaponHolstered?: boolean;
}

export type VehicleMode = 'none' | 'plane' | 'turret';

export interface VRHandState {
  connected: boolean;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  velocity: THREE.Vector3;
  trigger: number;
  triggerPressed: boolean;
  triggerJustPressed: boolean;
  grip: number;
  gripPressed: boolean;
  gripJustPressed: boolean;
  gripJustReleased?: boolean;
  thumbstickX: number;
  thumbstickY: number;
  thumbstickClick?: boolean;
  thumbstickClickJustPressed?: boolean;
  buttonA: boolean;
  buttonAJustPressed: boolean;
  buttonB: boolean;
  buttonBJustPressed: boolean;
}

export interface InputState {
  isVR: boolean;
  pointerLocked: boolean;
  moveX: number;
  moveZ: number;
  lookDeltaX: number;
  lookDeltaY: number;
  jump: boolean;
  jumpJustPressed: boolean;
  dash: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  grenadeJustPressed: boolean;
  smokeJustPressed: boolean;
  interactJustPressed: boolean;
  interactHeld?: boolean;
  petPressed?: boolean;
  weaponHolstered?: boolean;
  holsterJustToggled?: boolean;
  exitVehicleJustPressed: boolean;
  weaponSlotJustPressed: number | null;
  throttle: number;
  pitchInput: number;
  yawInput: number;
  leftHand: VRHandState;
  rightHand: VRHandState;
}

export interface PalmContactResult {
  hit: boolean;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  box?: ColliderBox;
}

export interface AimRay {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
}

export interface MirrorPose {
  headYaw: number;
  headPitch: number;
  headRoll?: number;
  leftArmOffset: THREE.Vector3;
  rightArmOffset: THREE.Vector3;
  time?: number;
}

export interface HandGrabState {
  gripping: boolean;
  justPressed: boolean;
  justReleased: boolean;
  worldPos: THREE.Vector3;
  worldVel: THREE.Vector3;
  holdingSurface: boolean;
}

export interface BothHandsGrabState {
  left: HandGrabState;
  right: HandGrabState;
}

