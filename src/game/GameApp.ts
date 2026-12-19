import * as THREE from 'three';
import {
  createDefaultPlayerState,
  MONK_SKINS,
  WEAPON_DEFS,
  type BuddySnapshot,
  type ColliderBox,
  type DamageTarget,
  type GameMode,
  type HudSnapshot,
  type InteractableTarget,
  type PlayerState,
  type WeaponId
} from '../types';
import { SoundEngine } from '../audio/SoundEngine';
import { LocomotionVR } from '../player/LocomotionVR';
import { WorldBuilder } from '../world/WorldBuilder';
import { VFXSystem } from '../combat/VFXSystem';
import { Throwables } from '../combat/Throwables';
import { WeaponSystem, type ComboState } from '../combat/WeaponSystem';
import { EnemyManager } from '../combat/EnemyManager';
import { BossAI } from '../combat/BossAI';
import { BoxerBuddy } from '../combat/BoxerBuddy';
import { SkyWarMode } from '../skywar/SkyWarMode';
import { VRHud } from '../ui/VRHud';
import { ShopUI, type ShopTab } from '../ui/ShopUI';
import { DesktopHud } from '../ui/DesktopHud';
import { MainMenu, type MainMenuRecords } from '../ui/MainMenu';

const SAVE_STORAGE_KEY = 'monk_plush_vr_save_v1';

interface MonkPlushSaveData {
  unlockedSkins: string[];
  activeSkin: string;
  highestLevel: number;
  bestWave: number;
  totalKills: number;
  bossVictories: number;
  crystals: number;
}

export interface MonkPlushDebugAPI {
  enterMode: (mode: GameMode) => void;
  showMainMenu: () => void;
  openShop: (tab?: ShopTab) => void;
  closeShop: () => void;
  getState: () => {
    mode: GameMode;
    player: PlayerState;
    hud: HudSnapshot;
    boss: ReturnType<BossAI['getStatus']>;
    skywar: ReturnType<SkyWarMode['getMatchState']>;
    combo: ComboState;
    records: MainMenuRecords;
    menuVisible: boolean;
    shopOpen: boolean;
  };
  grantResources: (kills?: number, crystals?: number) => void;
  triggerUpgrade: (forceGrantRequirements?: boolean) => { ok: boolean; message: string };
  openBossPortal: () => void;
  boardPlane: (autoTakeoff?: boolean) => boolean;
  enterTurret: () => boolean;
  exitVehicle: () => void;
  stealGatling: () => void;
  setWeapon: (weaponId: WeaponId) => void;
  fireShot: () => boolean;
  fireTurretBurst: () => void;
  throwGrenade: () => boolean;
  throwSmoke: () => boolean;
  launchCannon: () => boolean;
  slapBall: () => boolean;
  detonateTnt: () => boolean;
  getCombo: () => ComboState;
  triggerAfterburner: (duration?: number) => void;
  setPlayerPose: (x: number, y: number, z: number, yaw?: number) => void;
  setLevel: (level: number) => void;
  setShells: (shells: number, ammoInMag?: number) => void;
  clearPortalGrace: () => void;
  getZombieCount: () => number;
  getBuddyState: () => BuddySnapshot;
  petBuddy: (isSuperBone?: boolean) => boolean;
  damageBuddy: (amount: number) => BuddySnapshot;
  focusBuddy: () => void;
  simulateVRStandingPalmReach: (
    standingEyeHeight?: number,
    rawHandY?: number
  ) => ReturnType<LocomotionVR['simulateVRStandingPalmReach']>;
  simulateGorillaArmStroke: () => ReturnType<LocomotionVR['simulateGorillaArmStroke']>;
  simulatePushComparison: () => ReturnType<LocomotionVR['simulatePushComparison']>;
  simulateWallGrabClimb: () => ReturnType<LocomotionVR['simulateWallGrabClimb']>;
  simulateHolsterToggle: () => {
    weaponHolstered: boolean;
    weaponVisible: boolean;
    canFire: boolean;
  };
  grabAndThrowBall: () => {
    grabbed: boolean;
    heldWhileGripping: boolean;
    heldAfterRelease: boolean;
    ballPosAfterHold: { x: number; y: number; z: number };
  };
  getMusicMode: () => ReturnType<SoundEngine['getMusicMode']>;
  triggerHubWarpCheckpoint: () => boolean;
  triggerPlayerRespawn: () => void;
  getGateStates: () => {
    world: ReturnType<WorldBuilder['getGateStates']>;
    combat: ReturnType<EnemyManager['getZoneGateStatus']>;
  };
  killZoneZombies: (zone: 1 | 2 | 3) => number;
  triggerShopPad: (padId: string) => { ok: boolean; message: string };
  getInputHealth: () => ReturnType<LocomotionVR['getInputHealth']> & {
    shopOpen: boolean;
    menuVisible: boolean;
    ammo: ReturnType<WeaponSystem['getAmmoStatus']>;
    canFire: boolean;
  };
  walkTo: (x: number, y: number, z: number, yaw?: number) => void;
}

declare global {
  interface Window {
    __MONK_PLUSH__?: MonkPlushDebugAPI;
  }
}

export class GameApp {
  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly sound: SoundEngine;
  private readonly world: WorldBuilder;
  private readonly locomotion: LocomotionVR;
  private readonly vfx: VFXSystem;
  private readonly throwables: Throwables;
  private readonly weapons: WeaponSystem;
  private readonly enemies: EnemyManager;
  private readonly boss: BossAI;
  private readonly buddy: BoxerBuddy;
  private readonly skywar: SkyWarMode;

  private readonly vrHud: VRHud;
  private readonly shopUI: ShopUI;
  private readonly desktopHud: DesktopHud;
  private readonly mainMenu: MainMenu;

  private readonly playerState: PlayerState;
  private saveData: MonkPlushSaveData;
  private mode: GameMode = 'hub';
  private started = false;
  private attachedWeaponId: WeaponId | null = null;
  private nearbyInteractable: InteractableTarget | null = null;

  private elapsedTime = 0;
  private lastFrameMs = 0;
  private crystalCombo = 0;
  private crystalComboTimer = 0;
  private damageInvulnTimer = 0;
  private regenTimer = 0;
  private forcedPlaneThrottleTimer = 0;
  private suppressNotifyUntil = 0;
  private ballSlapCooldown = 0;
  private portalGraceTimer = 2.5;
  private portalLockedNoticeCooldown = 0;
  private palmInteractCooldown = 0;
  private supplyPadCooldown = 0;
  private summitAnnounced = false;
  private buddyEnemyHitCooldown = 0;
  private physicalPadCooldown = 0;
  private adventureInitialized = false;
  private heldBallHand: 'left' | 'right' | null = null;
  private shopOpenOrigin = new THREE.Vector3();

  private readonly tmpVec = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.playerState = createDefaultPlayerState();
    this.saveData = this.loadSaveData();

    // Restore persistent skins & crystals into initial playerState
    this.playerState.unlockedSkins = Array.from(
      new Set(['classic', ...this.saveData.unlockedSkins])
    );
    if (this.playerState.unlockedSkins.includes(this.saveData.activeSkin)) {
      this.playerState.activeSkin = this.saveData.activeSkin;
    }
    this.playerState.crystals = Math.max(20, this.saveData.crystals);

    // 1. Renderer (WebXR ready + Quest 3 optimized!)
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.xr.enabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    // 2. Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x52b6ff);
    this.scene.fog = new THREE.FogExp2(0x8cd8ff, 0.0022);

    this.camera = new THREE.PerspectiveCamera(
      72,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.08,
      420
    );

    // 3. Core Systems
    this.sound = new SoundEngine();
    this.world = new WorldBuilder(this.scene);
    this.locomotion = new LocomotionVR(
      this.renderer,
      this.scene,
      this.camera,
      this.sound
    );
    this.locomotion.setSkin(this.playerState.activeSkin);
    this.vfx = new VFXSystem(this.scene);

    // 4. Combat & Throwables
    this.throwables = new Throwables(this.scene, this.vfx, {
      onGrenadeThrow: () => this.sound.playGrenadePin(),
      onGrenadeExplode: () => {
        this.sound.playGrenadeExplosion();
        this.locomotion.addScreenShake(0.35, 0.28);
        this.locomotion.triggerHaptic('both', 0.85, 130);
      },
      onTntExplode: () => {
        this.sound.playBarrelExplosion();
        this.locomotion.addScreenShake(0.62, 0.42);
        this.locomotion.triggerHaptic('both', 1.0, 180);
      },
      onSmokeThrow: () => this.sound.playSmokeBombHiss(),
      onSmokeDeploy: () => this.sound.playSmokeBombHiss(),
      onKnockback: (id, impulse) => this.enemies.applyKnockback(id, impulse),
      onNotify: (msg, tone) => this.notifyTone(msg, tone)
    });

    this.weapons = new WeaponSystem(this.scene, this.vfx, {
      onFire: (weaponId) => {
        this.sound.playWeaponFire(weaponId);
        this.locomotion.triggerRecoil(weaponId === 'banana_shotgun' ? 1.45 : 0.85);
        this.locomotion.triggerHaptic('right', 0.45, 45);
        if (weaponId === 'banana_shotgun' || weaponId === 'plasma_launcher') {
          this.locomotion.addScreenShake(0.18, 0.12);
        } else if (weaponId === 'monk_gatling') {
          this.locomotion.addScreenShake(0.08, 0.06);
        }
      },
      onUpgrade: (newWep, copies) => {
        this.sound.playUpgradeFanfare();
        this.syncWeaponMesh();
        this.suppressNotifyUntil = performance.now() + 250;
        this.announce(
          `UPGRADED: ${newWep.name.toUpperCase()}!`,
          `${copies} COPIES READY — SCORE A KILL TO KEEP IT!`,
          '#00e676',
          3.4
        );
        this.persistSaveData();
      },
      onDowngrade: (fallback) => {
        this.sound.playDowngradeWomp();
        this.syncWeaponMesh();
        this.suppressNotifyUntil = performance.now() + 250;
        this.announce(
          'UPGRADE LOST — RETRY!',
          `Back to ${fallback.name} — Visit Upgrade Station to try again!`,
          '#ff5252',
          3.2
        );
      },
      onCopyLost: (remaining, wep) => {
        this.sound.playDowngradeWomp();
        this.suppressNotifyUntil = performance.now() + 250;
        this.announce(
          `UPGRADE COPY LOST! (${remaining}/3 LEFT)`,
          `Score a kill with ${wep.name} to lock it in!`,
          '#ffab40',
          2.8
        );
      },
      onGatlingStolen: () => {
        this.sound.playVictoryFanfare();
        this.syncWeaponMesh();
        this.suppressNotifyUntil = performance.now() + 250;
        this.announce(
          'GATLING GUN STOLEN!',
          'Monk Brass Gatling equipped with 3 Copies!',
          '#ffd54f',
          3.4
        );
      },
      onAutoFallback: (pistolDef) => {
        this.syncWeaponMesh();
        this.suppressNotifyUntil = performance.now() + 250;
        this.announce(
          'OUT OF AMMO → PISTOL (∞)!',
          `${pistolDef.name} Ready!`,
          '#7ef9ff',
          2.2
        );
      },
      onReload: () => {
        this.sound.playButtonClick();
      },
      onLootPickup: (_kind, label, weaponId) => {
        this.sound.playCrystalPickup(2);
        if (weaponId) this.syncWeaponMesh();
        this.desktopHud.showToast('LOOT GRABBED!', label, '#7ef9ff', 2200);
        this.persistSaveData();
      },
      onHitConfirm: (target) => {
        const isCrit = target.kind === 'boss_weakspot';
        this.desktopHud.flashHitmarker(isCrit);
        this.sound.playHitmarker(isCrit);
        this.locomotion.triggerHaptic('right', isCrit ? 0.55 : 0.24, isCrit ? 45 : 24);
      },
      onComboChange: (count, _timer, label) => {
        this.desktopHud.setCombo(count);
        this.vrHud.setCombo(count);
        if (count >= 2) {
          this.sound.playComboChime(count);
          if (count === 3 || count === 5 || count === 8) {
            this.announce(
              label || `x${count} STREAK!`,
              'Bonus Crystals Awarded!',
              count >= 5 ? '#00e5ff' : '#ffca28',
              2.2
            );
          }
        }
      },
      onNotify: (msg, tone) => this.notifyTone(msg, tone),
      onKnockback: (id, impulse) => this.enemies.applyKnockback(id, impulse)
    });

    this.enemies = new EnemyManager(
      this.scene,
      this.vfx,
      this.weapons,
      this.throwables,
      {
        onPlayerDamage: (amount) => this.applyPlayerDamage(amount),
        onZombieKO: () => {
          this.sound.playCartoonKoPop();
          this.saveData.totalKills += 1;
          this.persistSaveData();
        },
        onZombieGroan: () => this.sound.playZombieGroan(),
        onCheckpointReached: (lv) => {
          this.sound.playCheckpointBell();
          this.persistSaveData();
          this.announce(
            lv === 50 ? 'CHECKPOINT 50 — HALFWAY!' : `CHECKPOINT ${lv} REACHED!`,
            'Respawn beacon unlocked!',
            '#ffeb3b',
            3.4
          );
        },
        onBossPortalUnlocked: () => {
          this.playerState.bossUnlocked = true;
          this.sound.playVictoryFanfare();
          this.sound.playPortalHum();
          this.persistSaveData();
          this.announce(
            'SECRET BOSS PORTAL OPENED!',
            'Level 100 Reached! Enter the Void Crown Portal!',
            '#ea80fc',
            4.2
          );
        },
        onWaveCleared: (wave) => {
          this.sound.playUpgradeFanfare();
          if (wave > this.saveData.bestWave) {
            this.saveData.bestWave = wave;
          }
          this.persistSaveData();
          this.announce(`WAVE ${wave} CLEARED!`, '', '#76ff03', 2.4);
        },
        onZoneCleared: (zone) => {
          this.sound.playVictoryFanfare();
          this.syncZoneGates();
          const p = this.locomotion.getPlayerColliderPos();
          this.vfx.spawnFireworks(p.clone().add(new THREE.Vector3(0, 6, -6)), 4);
          this.persistSaveData();
          if (zone === 1) {
            this.announce('GATE 1 OPEN!', '+40 AMMO!', '#00e676', 2.6);
          } else if (zone === 2) {
            this.announce('GATE 2 OPEN!', 'HALFWAY!', '#ffeb3b', 2.6);
          } else {
            this.playerState.bossUnlocked = true;
            this.announce('BOSS PORTAL OPEN!', 'JUMP IN!', '#ea80fc', 3.0);
          }
        },
        onNotify: (msg, tone) => this.notifyTone(msg, tone)
      }
    );

    this.boss = new BossAI(this.scene, this.vfx, this.weapons, {
      onPlayerDamage: (amount, _src, knockback) =>
        this.applyPlayerDamage(amount, knockback),
      onBossRoar: () => {
        this.sound.playBossRoar();
        this.locomotion.addScreenShake(0.32, 0.42);
      },
      onBossSlam: () => {
        this.sound.playBossSlam();
        this.locomotion.addScreenShake(0.48, 0.35);
        this.locomotion.triggerHaptic('both', 0.8, 120);
      },
      onSummonMinions: (positions) => {
        for (const p of positions) {
          this.enemies.spawnMinion(p);
        }
      },
      onBossVictory: () => {
        this.sound.playVictoryFanfare();
        this.saveData.bossVictories += 1;
        this.saveData.highestLevel = 100;
        this.persistSaveData();
        this.announce(
          'MEGA-ZOMBIE CRYSTAL TITAN DEFEATED!',
          '+500 Crystals & Titan Crown Monk Skin Unlocked!',
          '#ffd54f',
          5.0
        );
      },
      onBossDefeat: (_state, respawnLevel) => {
        this.handleBossDefeat(respawnLevel);
      },
      onNotify: (msg, tone) => this.notifyTone(msg, tone)
    });

    // 4b. Three-Legged Boxer Dog Sidekick (Scout!)
    this.buddy = new BoxerBuddy(this.scene, this.vfx, {
      onBark: () => this.sound.playDogBark(),
      onHappyBark: () => this.sound.playDogHappyBark(),
      onWhimper: () => this.sound.playDogWhimper(),
      onNeedsHelp: (st) => {
        this.announce(
          st === 'dizzy' ? '🐾 SCOUT IS DIZZY!' : '❤️ PET SCOUT!',
          'Pet Scout [F] to Heal!',
          '#ff5252',
          2.6
        );
      },
      onPetted: (playerHealed, isSuperBone) => {
        this.locomotion.triggerHaptic('both', 0.6, 120);
        this.announce(
          isSuperBone ? '🦴 SUPER SCOUT! (20s)' : '⚡ SUPER SCOUT!',
          playerHealed ? '+15 HP + 2x Power!' : '2x Guard Power!',
          '#ffd54f',
          2.4
        );
      },
      onKnockback: (id, impulse) => this.enemies.applyKnockback(id, impulse),
      onFetchCrystal: (target) => {
        const res = this.world.collectCrystal(target.id);
        if (res) {
          this.onCrystalCollected(res.value, res.position);
        } else {
          this.playerState.crystals += 10;
          this.sound.playCrystalPickup(2);
          this.persistSaveData();
        }
      },
      onFetchLoot: () => {
        this.playerState.shells += 16;
        this.playerState.crystals += 10;
        this.sound.playCrystalPickup(3);
        this.persistSaveData();
        this.desktopHud.showToast('🦴 SCOUT FETCHED!', '+16 Ammo & +10💎', '#7ef9ff', 1800);
      },
      onBoopBall: (impulse) => {
        this.world.slapBeachBall(impulse);
        this.sound.playBoingBall();
      },
      onNotify: (msg, tone) => this.notifyTone(msg, tone)
    });

    // 5. SkyWar Mode (Red vs Blue Runway Planes, Radar Towers & Gatling Turrets!)
    this.skywar = new SkyWarMode({
      onEnemyGatlingKilled: (_turretId, pos) => {
        this.weapons.grantGatlingBonus(this.playerState, pos);
        this.syncWeaponMesh();
      },
      onLootDrop: (pos, weaponId) => {
        this.weapons.spawnLootDrop(pos, 'weapon', weaponId);
      },
      onSmokeThrow: (pos) => {
        this.throwables.deploySmokeCloud(pos);
      },
      isObscuredBySmoke: (a, b) => this.throwables.isObscuredBySmoke(a, b),
      onPlaySound: (name) => this.handleSkyWarSound(name),
      onHaptic: (intensity, duration) =>
        this.locomotion.triggerHaptic('both', intensity, duration),
      onBanner: (title, subtitle, color) =>
        this.announce(title, subtitle ?? '', color ?? '#ffca28', 3.2),
      onVFXBurst: (pos, color, kind) => {
        if (kind === 'explosion') this.vfx.spawnExplosion(pos, 5.5, color);
        else if (kind === 'ko') this.vfx.spawnKOBurst(pos, color);
        else if (kind === 'ring') this.vfx.spawnCrystalShatter(pos, color);
        else this.vfx.spawnHitSparks(pos, color, 8);
      },
      onVehicleModeChange: (vMode, seatMatrix, exitPos) => {
        this.locomotion.setVehicleMode(vMode, seatMatrix ?? undefined);
        this.syncWeaponVisibility();
        this.sound.setPlaneEngine(vMode === 'plane', 0.45);
        if (vMode !== 'plane') {
          this.locomotion.setFovBoost(0);
        }
        if (vMode === 'none' && exitPos) {
          this.locomotion.teleport(exitPos);
        }
      },
      onAfterburnerChange: (active) => {
        this.locomotion.setFovBoost(active ? 12 : 0);
      },
      onScreenShake: (intensity, duration) => {
        this.locomotion.addScreenShake(intensity, duration);
      },
      onPlayerDamage: (amount) => this.applyPlayerDamage(amount),
      onPlayerKill: (victimPos, bonusCrystals) => {
        this.weapons.registerKill(this.playerState, victimPos, bonusCrystals);
        this.saveData.totalKills += 1;
        this.persistSaveData();
      },
      onMatchEnd: (winner, red, blue) => {
        this.sound.playVictoryFanfare();
        this.vfx.spawnFireworks(new THREE.Vector3(0, 14, 0), 8);
        this.announce(
          `${winner.toUpperCase()} TEAM WINS SKY WAR!`,
          `Final Score: RED ${red} — ${blue} BLUE (+100 Crystals!)`,
          winner === 'red' ? '#ff5252' : '#40c4ff',
          5.0
        );
        if (winner === 'red') {
          this.playerState.crystals += 100;
          this.persistSaveData();
        }
      }
    });

    // 6. WorldBuilder callbacks (Hub Tutorial targets + Hoop + Adventure Checkpoints)
    this.world.setOnTutorialTargetHit((hitCount, pos) => {
      this.sound.playCartoonKoPop();
      this.vfx.spawnKOBurst(pos, 0xffca28);
      if (this.playerState.tutorialStep < 3) {
        if (hitCount >= 3) {
          this.playerState.tutorialStep = 3;
          this.playerState.crystals += 50;
          this.persistSaveData();
          this.sound.playVictoryFanfare();
          this.announce(
            'TUTORIAL COMPLETE! +50 CRYSTALS!',
            'Try the Slap-Launch Cannon, Beach Ball Hoop, or Red vs Blue Sky War!',
            '#00e676',
            4.0
          );
        } else {
          this.desktopHud.showToast(
            `TARGET POPPED! (${hitCount}/3)`,
            'Pop all 3 targets for +50 Bonus Crystals!',
            '#ffca28',
            1800
          );
        }
      }
    });

    this.world.setOnHoopScore((pos) => {
      this.playerState.crystals += 25;
      this.persistSaveData();
      this.sound.playHoopScore();
      this.vfx.spawnFireworks(pos, 4);
      this.vfx.spawnPopup(
        pos.clone().add(new THREE.Vector3(0, 1.2, 0)),
        'SWISH! +25 💎',
        '#ffd54f',
        1.3
      );
      this.announce(
        'CRYSTAL HOOP SCORED! +25 CRYSTALS!',
        'Awesome Beach Ball shot!',
        '#ffd54f',
        3.0
      );
    });

    this.world.setOnCheckpointReached((level, pos) => {
      this.sound.playCheckpointBell();
      this.weapons.refillCheckpointAmmo(this.playerState, 40);
      this.playerState.hp = this.playerState.maxHp;
      this.vfx.spawnCrystalShatter(pos.clone().add(new THREE.Vector3(0, 2, 0)), 0xffeb3b);
      this.persistSaveData();
      this.announce(
        level === 50 ? 'CHECKPOINT 2 (HALFWAY)!' : `CHECKPOINT ${level === 33 ? 1 : 3}!`,
        '+40 AMMO & FULL HP!',
        '#ffeb3b',
        2.5
      );
    });

    // Physical 3D Shootable / Slappable Shop & Upgrade Arcade Buttons (ZERO VR modals!)
    this.world.setOnPhysicalPadHit((padId, pos) => {
      this.handlePhysicalPadAction(padId, pos);
    });

    // 7. UI Systems
    this.vrHud = new VRHud(this.scene);
    this.vrHud.attachToWrist(this.locomotion.getLeftWristAnchor());

    this.shopUI = new ShopUI(this.uiRoot, this.scene, {
      onBuyShells: () => this.buyShells(),
      onBuyGrenades: () => this.buyGrenades(),
      onBuySmokes: () => this.buySmokes(),
      onBuyMedPlush: () => this.buyMedPlush(),
      onBuySuperBone: () => this.buySuperBone(),
      onSelectSkin: (skinId) => this.selectSkin(skinId),
      onUpgradeWeapon: () => {
        const res = this.weapons.upgradeWeapon(
          this.playerState,
          this.locomotion.getPlayerColliderPos()
        );
        return { ok: res.ok, message: res.message };
      },
      onClose: () => {
        this.sound.playButtonClick();
        if (!this.mainMenu.isVisible && !this.locomotion.isVRPresenting()) {
          this.locomotion.setPointerLockEnabled(true);
        }
      }
    });

    this.desktopHud = new DesktopHud(this.uiRoot, {
      onOpenMenu: () => this.openMainMenu(),
      onOpenShop: () => this.openShopOverlay('shop'),
      onOpenUpgrade: () => this.openShopOverlay('upgrade'),
      onToggleMute: () => this.sound.toggleMute(),
      onToggleMusic: () => {
        const enabled = this.sound.toggleMusic();
        this.world.setMusicVisualState(enabled);
        return enabled;
      }
    });
    this.desktopHud.setMusicState(this.sound.isMusicEnabled());
    this.world.setMusicVisualState(this.sound.isMusicEnabled());

    this.mainMenu = new MainMenu(this.uiRoot, {
      onEnterVR: async (chosenMode) => {
        this.sound.unlock();
        this.sound.playButtonClick();
        this.startPlay(chosenMode);
        const ok = await this.locomotion.enterVR();
        if (!ok) {
          this.desktopHud.showToast(
            'VR HEADSET NOT DETECTED HERE',
            'Playing in Desktop Preview! Open on Meta Quest 3 via HTTPS for full VR.',
            '#38bdf8',
            4000
          );
        }
      },
      onPlayDesktop: (chosenMode) => {
        this.sound.unlock();
        this.sound.playButtonClick();
        this.startPlay(chosenMode);
      }
    });
    this.mainMenu.setRecords(this.getRecords());

    // React to entering/exiting VR cleanly
    this.locomotion.onVRStateChange((inVR) => {
      if (inVR) {
        this.shopUI.close(); // NEVER leave desktop Shop modal open when entering VR!
        this.mainMenu.hide();
        this.desktopHud.setVisible(false);
        this.announce('MONK PLUSH VR!', 'Slap Ground to Move!', '#00e5ff', 2.4);
      } else if (this.started && !this.mainMenu.isVisible) {
        this.desktopHud.setVisible(true);
      }
    });

    // Attach initial starter weapon, generous starter ammo & position camera on Mountain Hub
    this.weapons.ensureGenerousStarterAmmo(this.playerState);
    this.syncWeaponMesh();
    this.locomotion.setPointerLockEnabled(false);
    const hubSpawn = this.world.getSpawnPoint('hub');
    this.locomotion.teleport(hubSpawn.position, hubSpawn.yaw);
    this.buddy.teleportNear(hubSpawn.position, hubSpawn.yaw);

    // Listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);

    // Expose deterministic debug/verification API
    this.installDebugAPI();

    // Start WebXR-compatible animation loop
    this.lastFrameMs = performance.now();
    this.renderer.setAnimationLoop(this.tick);
  }

  // --- Persistent Progress (`localStorage`) ---
  private loadSaveData(): MonkPlushSaveData {
    const defaults: MonkPlushSaveData = {
      unlockedSkins: ['classic'],
      activeSkin: 'classic',
      highestLevel: 1,
      bestWave: 0,
      totalKills: 0,
      bossVictories: 0,
      crystals: 20
    };
    try {
      const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<MonkPlushSaveData>;
      return {
        unlockedSkins: Array.isArray(parsed.unlockedSkins)
          ? parsed.unlockedSkins.filter((s): s is string => typeof s === 'string')
          : defaults.unlockedSkins,
        activeSkin:
          typeof parsed.activeSkin === 'string' ? parsed.activeSkin : defaults.activeSkin,
        highestLevel:
          typeof parsed.highestLevel === 'number' && parsed.highestLevel >= 1
            ? Math.min(100, Math.floor(parsed.highestLevel))
            : defaults.highestLevel,
        bestWave:
          typeof parsed.bestWave === 'number' && parsed.bestWave >= 0
            ? Math.floor(parsed.bestWave)
            : defaults.bestWave,
        totalKills:
          typeof parsed.totalKills === 'number' && parsed.totalKills >= 0
            ? Math.floor(parsed.totalKills)
            : defaults.totalKills,
        bossVictories:
          typeof parsed.bossVictories === 'number' && parsed.bossVictories >= 0
            ? Math.floor(parsed.bossVictories)
            : defaults.bossVictories,
        crystals:
          typeof parsed.crystals === 'number' && parsed.crystals >= 0
            ? Math.floor(parsed.crystals)
            : defaults.crystals
      };
    } catch {
      return defaults;
    }
  }

  private getRecords(): MainMenuRecords {
    return {
      highestLevel: Math.max(this.saveData.highestLevel, this.playerState.level),
      bestWave: Math.max(this.saveData.bestWave, this.enemies.getWaveNumber()),
      totalKills: Math.max(this.saveData.totalKills, this.playerState.totalKills),
      bossVictories: this.saveData.bossVictories,
      unlockedSkinsCount: this.playerState.unlockedSkins.length
    };
  }

  private persistSaveData(): void {
    this.saveData.unlockedSkins = Array.from(new Set(this.playerState.unlockedSkins));
    this.saveData.activeSkin = this.playerState.activeSkin;
    this.saveData.highestLevel = Math.max(
      this.saveData.highestLevel,
      this.playerState.level
    );
    this.saveData.bestWave = Math.max(
      this.saveData.bestWave,
      this.enemies.getWaveNumber()
    );
    this.saveData.totalKills = Math.max(
      this.saveData.totalKills,
      this.playerState.totalKills
    );
    this.saveData.crystals = Math.max(0, Math.floor(this.playerState.crystals));

    try {
      window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(this.saveData));
    } catch {
      // ignore private browsing quota errors
    }
    this.mainMenu?.setRecords(this.getRecords());
  }

  private startPlay(chosenMode: GameMode): void {
    this.started = true;
    this.mainMenu.hide();
    this.desktopHud.setVisible(!this.locomotion.isVRPresenting());
    this.locomotion.setPointerLockEnabled(!this.locomotion.isVRPresenting());
    this.enterMode(chosenMode);
  }

  private openMainMenu(): void {
    this.shopUI.close();
    this.persistSaveData();
    this.locomotion.exitPointerLock();
    this.locomotion.setPointerLockEnabled(false);
    this.locomotion.setFovBoost(0);
    this.desktopHud.setVisible(false);
    this.sound.setMusicMode('none');
    this.mainMenu.setRecords(this.getRecords());
    this.mainMenu.show(this.mode);
  }

  private openShopOverlay(tab: ShopTab): void {
    if (this.mainMenu.isVisible) return;
    // STRICT ZERO-LOCKOUT RULE: NEVER open modal overlay in VR!
    // In VR, Nolan slaps or shoots the physical 3D Shop & Upgrade buttons directly.
    if (this.locomotion.isVRPresenting()) {
      this.shopUI.close();
      return;
    }
    this.sound.playButtonClick();
    if (this.shopUI.openState) {
      this.shopUI.close();
      return;
    }
    this.locomotion.setPointerLockEnabled(false);
    this.shopOpenOrigin.copy(this.locomotion.getPlayerColliderPos());
    this.shopUI.open(tab, this.playerState, false, this.camera);
  }

  public enterMode(newMode: GameMode): void {
    this.shopUI.close();
    this.desktopHud.clearToasts();

    const prevMode = this.mode;
    const stayingOnMountain =
      (prevMode === 'hub' || prevMode === 'adventure') &&
      (newMode === 'hub' || newMode === 'adventure');

    // Cleanly leave previous special modes
    if (prevMode === 'skywar' && newMode !== 'skywar') {
      this.skywar.exitVehicle(this.playerState);
      this.locomotion.setVehicleMode('none');
      this.locomotion.setFovBoost(0);
      this.sound.setPlaneEngine(false, 0);
      this.skywar.unmount(this.scene);
      this.world.setExternalColliders([]);
    }
    if (prevMode === 'boss' && newMode !== 'boss') {
      this.boss.stopBossFight();
    }

    this.mode = newMode;
    this.portalGraceTimer = 2.5;
    if (this.heldBallHand) {
      this.locomotion.setHandHoldingExternal(this.heldBallHand, false);
      this.world.releaseBeachBall(new THREE.Vector3(0, 1, 0));
      this.heldBallHand = null;
    }
    this.weapons.clear();
    this.throwables.clear();
    if (!stayingOnMountain) {
      this.throwables.clearTntBarrels();
    }
    this.playerState.hp = this.playerState.maxHp;
    this.playerState.inPlane = false;
    this.playerState.inTurret = false;
    this.syncWeaponVisibility();

    this.world.setActiveMode(newMode);
    this.sound.setMusicMode(newMode);

    // Mode-specific fog, TNT barrels, & spawns
    if (newMode === 'boss') {
      this.adventureInitialized = false;
      this.scene.fog = new THREE.FogExp2(0x1f0b3a, 0.0042);
      this.enemies.setMode('boss', this.playerState);
      this.throwables.spawnTntBarrels(this.world.getTntSpawnPoints('boss'));
      // Enter Boss Arena loaded with generous ammo!
      this.playerState.shells = Math.max(this.playerState.shells + 60, 100);
      const bossSpawn = this.world.getBossSpawnPoint();
      this.boss.startBossFight(bossSpawn, 24);
      const sp = this.world.getSpawnPoint('boss');
      this.locomotion.teleport(sp.position, sp.yaw);
      this.announce(
        'VOID CROWN BOSS ARENA!',
        'Defeat the Mega-Zombie Crystal Titan! (+60 Shells Loaded!)',
        '#ea80fc',
        3.2
      );
    } else if (newMode === 'skywar') {
      this.adventureInitialized = false;
      this.scene.fog = new THREE.FogExp2(0x88d4ff, 0.0014);
      this.enemies.setMode('skywar', this.playerState);
      this.skywar.mount(this.scene, this.playerState);
      this.world.setExternalColliders(this.skywar.getColliders());
      const sp = this.skywar.getRedSpawnPoint();
      this.locomotion.teleport(sp.position, sp.yaw);
    } else if (newMode === 'zombies') {
      this.adventureInitialized = false;
      this.scene.fog = new THREE.FogExp2(0x3a2442, 0.003);
      this.enemies.setMode(
        'zombies',
        this.playerState,
        this.world.getZombieSpawnPoints('zombies')
      );
      this.throwables.spawnTntBarrels(this.world.getTntSpawnPoints('zombies'));
      const sp = this.world.getSpawnPoint('zombies');
      this.locomotion.teleport(sp.position, sp.yaw);
      this.announce(
        'CRYSTAL VOLCANO ZOMBIE ARENA!',
        'Shoot Red TNT Barrels for chain booms & blind zombies with Smoke Bombs!',
        '#76ff03',
        3.6
      );
    } else {
      // 'hub' or 'adventure' — NEVER wipe checkpointLevel or cleared Zone Gates when moving between Hub & Adventure!
      this.scene.fog = new THREE.FogExp2(0x8cd8ff, 0.002);
      if (!this.adventureInitialized || !stayingOnMountain) {
        this.enemies.setMode(
          'adventure',
          this.playerState,
          this.world.getZombieSpawnPoints('adventure')
        );
        this.throwables.spawnTntBarrels(this.world.getTntSpawnPoints('adventure'));
        this.adventureInitialized = true;
      }
      this.syncZoneGates();
      const cp = this.playerState.hardcoreNoCheckpoints
        ? 0
        : this.playerState.checkpointLevel;
      const sp =
        newMode === 'adventure'
          ? this.world.getSpawnPoint('adventure', cp)
          : this.world.getSpawnPoint('hub');
      this.locomotion.teleport(sp.position, sp.yaw);
      if (newMode === 'hub') {
        this.announce(
          cp > 0 ? `MOUNTAIN HUB! (CP LV ${cp} SAVED)` : 'MOUNTAIN HUB!',
          cp > 0 ? 'Use ⚡ WARP TO CP anytime!' : 'Pet Scout & Explore!',
          '#38bdf8',
          2.4
        );
      } else {
        this.announce(
          cp > 0 ? `CHECKPOINT LV ${cp}!` : 'ZONE 1: CLEAR 5 ZOMBIES!',
          cp > 0 ? 'Keep Climbing!' : 'Open Gate 1!',
          '#ffca28',
          2.6
        );
      }
    }

    this.buddy.teleportNear(
      this.locomotion.getPlayerColliderPos(),
      0
    );
    this.syncWeaponMesh();
  }

  private warpToCheckpoint(): boolean {
    if (this.playerState.hardcoreNoCheckpoints || this.playerState.checkpointLevel === 0) {
      this.sound.playDowngradeWomp();
      this.announce('NO CHECKPOINT YET!', 'Clear Zone 1 first!', '#ffab40', 2.2);
      return false;
    }
    const cp = this.playerState.checkpointLevel;
    this.shopUI.close();
    if (this.mode !== 'hub' && this.mode !== 'adventure') {
      this.enterMode('adventure');
      return true;
    }
    this.mode = 'adventure';
    this.portalGraceTimer = 2.5;
    this.world.setActiveMode('adventure');
    this.sound.setMusicMode('adventure');
    this.sound.playPortalHum();
    this.playerState.hp = this.playerState.maxHp;
    this.weapons.refillCheckpointAmmo(this.playerState, 40);
    this.syncZoneGates();
    const sp = this.world.getSpawnPoint('adventure', cp);
    this.locomotion.teleport(sp.position, sp.yaw);
    this.buddy.teleportNear(sp.position, sp.yaw);
    this.announce(`WARPED TO CP LV ${cp}!`, '+40 AMMO!', '#ffeb3b', 2.4);
    return true;
  }

  private syncZoneGates(): void {
    const gs = this.enemies.getZoneGateStatus();
    this.world.setZoneGateState(1, gs.zone1Remaining, gs.zone1Open);
    this.world.setZoneGateState(2, gs.zone2Remaining, gs.zone2Open);
    this.world.setZoneGateState(3, gs.zone3Remaining, gs.zone3Open);
  }

  private handlePhysicalPadAction(
    padId: string,
    pos?: THREE.Vector3,
    bypassDebounce = false
  ): { ok: boolean; message: string } {
    if (!bypassDebounce && this.physicalPadCooldown > 0) {
      return { ok: false, message: '' };
    }
    this.physicalPadCooldown = 0.45;
    const effectPos = pos ?? this.locomotion.getPlayerColliderPos();
    this.world.pressPhysicalButton(padId);

    let res: { ok: boolean; message: string };
    switch (padId) {
      case 'shop_btn_ammo':
        res = this.buyShells();
        break;
      case 'shop_btn_grenade':
        res = this.buyGrenades();
        break;
      case 'shop_btn_smoke':
        res = this.buySmokes();
        break;
      case 'shop_btn_scout':
        res = this.buySuperBone();
        break;
      case 'shop_btn_heal':
        res = this.buyMedPlush();
        break;
      case 'hub_btn_music': {
        const enabled = this.sound.toggleMusic();
        this.world.setMusicVisualState(enabled);
        this.desktopHud.setMusicState(enabled);
        this.sound.playButtonClick();
        res = { ok: true, message: enabled ? '🎵 MUSIC ON!' : '🔇 MUSIC OFF!' };
        break;
      }
      case 'hub_upgrade_station':
      case 'cp_upgrade_lv33':
      case 'cp_upgrade_lv50':
      case 'cp_upgrade_lv90':
      case 'cp_upgrade_summit': {
        const upg = this.weapons.upgradeWeapon(this.playerState, effectPos);
        res = { ok: upg.ok, message: upg.message };
        if (upg.ok) {
          this.syncWeaponMesh();
          this.vfx.spawnFireworks(effectPos.clone().add(new THREE.Vector3(0, 1.8, 0)), 4);
        }
        break;
      }
      default:
        return { ok: false, message: 'Unknown pad' };
    }

    if (res.ok) {
      this.vfx.spawnCrystalShatter(effectPos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x00e676);
      this.locomotion.triggerHaptic('both', 0.55, 90);
      this.announce(res.message, '', '#00e676', 2.0);
    } else {
      this.sound.playDowngradeWomp();
      this.announce(res.message, '', '#ffab40', 2.0);
    }
    return res;
  }

  private fireLaunchCannon(
    launchOrigin?: THREE.Vector3,
    launchVelocity?: THREE.Vector3
  ): boolean {
    if (this.mode !== 'hub' && this.mode !== 'adventure') {
      this.enterMode('hub');
    }
    const cannonTarget = this.world
      .getInteractables()
      .find((i) => i.id === 'hub_launch_cannon');
    const origin =
      launchOrigin?.clone() ??
      (cannonTarget?.payload?.launchOrigin as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0, 4.5, -18);
    const vel =
      launchVelocity?.clone() ??
      (cannonTarget?.payload?.launchVelocity as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0, 18, -32);

    this.world.triggerCannonFireAnim();
    this.sound.playCannonBoom();
    this.vfx.spawnExplosion(origin, 4.5, 0xff7043);
    this.locomotion.addScreenShake(0.55, 0.42);
    this.locomotion.triggerFovKick(16, 1.5);
    this.locomotion.triggerHaptic('both', 1.0, 200);
    this.locomotion.teleport(origin, 0);
    this.locomotion.applyImpulse(vel);
    this.announce(
      'CANNON LAUNCH!!',
      'Soaring over Pinepeak Slopes!',
      '#ff7043',
      3.0
    );
    return true;
  }

  private syncWeaponVisibility(): void {
    this.locomotion.getWeaponMount().visible = !(
      this.playerState.inPlane ||
      this.playerState.inTurret ||
      this.locomotion.isWeaponHolstered()
    );
  }

  private syncWeaponMesh(): void {
    this.syncWeaponVisibility();
    if (this.attachedWeaponId === this.playerState.activeWeapon) return;
    this.attachedWeaponId = this.playerState.activeWeapon;
    this.weapons.attachWeaponToHand(
      this.locomotion.getWeaponMount(),
      this.playerState.activeWeapon
    );
  }

  private announce(
    title: string,
    subtitle = '',
    accentHex = '#ffca28',
    durationSec = 3.2
  ): void {
    this.vrHud.showBanner(title, subtitle, accentHex, durationSec);
    if (!this.locomotion.isVRPresenting() && !this.mainMenu.isVisible) {
      this.desktopHud.showToast(
        title,
        subtitle,
        accentHex,
        Math.round(durationSec * 1000)
      );
    }
  }

  private notifyTone(msg: string, tone: 'info' | 'good' | 'warn' = 'info'): void {
    if (performance.now() < this.suppressNotifyUntil) return;
    const color =
      tone === 'good' ? '#00e676' : tone === 'warn' ? '#ff8a80' : '#38bdf8';
    this.announce(msg, '', color, 2.5);
  }

  private applyPlayerDamage(amount: number, knockback?: THREE.Vector3): void {
    if (this.damageInvulnTimer > 0) return;
    if (this.playerState.inSafeZone && this.mode !== 'boss' && this.mode !== 'skywar') {
      return;
    }

    this.playerState.hp = Math.max(0, this.playerState.hp - amount);
    this.damageInvulnTimer = 0.35;
    this.regenTimer = 4.0;
    this.sound.playPlayerHurt();
    this.desktopHud.flashDamage();
    this.locomotion.addScreenShake(0.28, 0.2);
    this.locomotion.triggerHaptic('both', 0.65, 90);
    if (knockback) {
      this.locomotion.applyImpulse(knockback);
    }

    if (this.playerState.hp <= 0) {
      this.handlePlayerKO();
    }
  }

  private handlePlayerKO(): void {
    const pos = this.locomotion.getPlayerColliderPos();
    this.weapons.onPlayerKnockedOut(this.playerState, pos);
    this.syncWeaponMesh();

    if (this.mode === 'boss') {
      const respawnLv = this.boss.handlePlayerDefeat(this.playerState);
      this.handleBossDefeat(respawnLv);
      return;
    }

    this.playerState.hp = this.playerState.maxHp;
    if (this.mode === 'skywar') {
      this.skywar.exitVehicle(this.playerState);
      this.locomotion.setVehicleMode('none');
      this.locomotion.setFovBoost(0);
      this.sound.setPlaneEngine(false, 0);
      const sp = this.skywar.getRedSpawnPoint();
      this.locomotion.teleport(sp.position, sp.yaw);
      this.announce('RESPAWNED AT RED BASE!', 'Get back in the sky fight!', '#ff5252', 2.6);
    } else if (this.mode === 'zombies') {
      const sp = this.world.getSpawnPoint('zombies');
      this.locomotion.teleport(sp.position, sp.yaw);
      this.announce('KNOCKED OUT!', 'Respawned on the Safe Balcony!', '#ffab40', 2.6);
    } else {
      const cp = this.playerState.hardcoreNoCheckpoints
        ? 0
        : this.playerState.checkpointLevel;
      const sp =
        cp > 0
          ? this.world.getSpawnPoint('adventure', cp)
          : this.world.getSpawnPoint('hub');
      this.mode = cp > 0 ? 'adventure' : 'hub';
      this.sound.setMusicMode(this.mode);
      this.weapons.refillCheckpointAmmo(this.playerState, 40);
      this.portalGraceTimer = 2.5;
      this.locomotion.teleport(sp.position, sp.yaw);
      this.buddy.teleportNear(sp.position, sp.yaw);
      this.syncZoneGates();
      this.announce(
        cp > 0 ? `RESPAWNED AT CP LV ${cp}!` : 'RESPAWNED AT HUB!',
        this.playerState.hardcoreNoCheckpoints
          ? 'Ruthless Mode! (+40 Ammo)'
          : 'Full HP + 40 Ammo!',
        '#ffab40',
        2.6
      );
    }
  }

  private handleBossDefeat(respawnLevel: number): void {
    this.boss.stopBossFight();
    this.playerState.hp = this.playerState.maxHp;
    this.playerState.level = Math.max(1, respawnLevel || 1);
    this.announce(
      'DEFEATED BY CRYSTAL TITAN!',
      respawnLevel > 0
        ? `Returning to Checkpoint ${respawnLevel}!`
        : 'Back to Mountain Hub to gear up!',
      '#ff5252',
      3.8
    );
    this.enterMode(respawnLevel > 0 ? 'adventure' : 'hub');
  }

  // --- Shop Actions ---
  private buyShells(): { ok: boolean; message: string } {
    if (this.playerState.crystals < 10) {
      this.sound.playDowngradeWomp();
      return { ok: false, message: 'NEED 10 💎!' };
    }
    this.playerState.crystals -= 10;
    this.playerState.shells += 24;
    this.sound.playSellChime();
    this.persistSaveData();
    return { ok: true, message: '+24 AMMO!' };
  }

  private buyGrenades(): { ok: boolean; message: string } {
    if (this.playerState.crystals < 15) {
      this.sound.playDowngradeWomp();
      return { ok: false, message: 'NEED 15 💎!' };
    }
    this.playerState.crystals -= 15;
    this.playerState.grenades += 3;
    this.sound.playSellChime();
    this.persistSaveData();
    return { ok: true, message: '+3 GRENADES!' };
  }

  private buySmokes(): { ok: boolean; message: string } {
    if (this.playerState.crystals < 15) {
      this.sound.playDowngradeWomp();
      return { ok: false, message: 'NEED 15 💎!' };
    }
    this.playerState.crystals -= 15;
    this.playerState.smokeBombs += 3;
    this.sound.playSellChime();
    this.persistSaveData();
    return { ok: true, message: '+3 SMOKES!' };
  }

  private buyMedPlush(): { ok: boolean; message: string } {
    if (this.playerState.crystals < 15) {
      this.sound.playDowngradeWomp();
      return { ok: false, message: 'NEED 15 💎!' };
    }
    if (this.playerState.hp >= this.playerState.maxHp) {
      return { ok: false, message: 'FULL HP!' };
    }
    this.playerState.crystals -= 15;
    this.playerState.hp = Math.min(this.playerState.maxHp, this.playerState.hp + 50);
    this.sound.playSellChime();
    this.persistSaveData();
    return { ok: true, message: '+50 HP!' };
  }

  private buySuperBone(): { ok: boolean; message: string } {
    if (this.playerState.crystals < 15) {
      this.sound.playDowngradeWomp();
      return { ok: false, message: 'NEED 15 💎!' };
    }
    this.playerState.crystals -= 15;
    this.buddy.petAndHelp(this.playerState, true);
    this.sound.playSellChime();
    this.persistSaveData();
    return { ok: true, message: '🦴 SUPER SCOUT!' };
  }

  private selectSkin(skinId: string): { ok: boolean; message: string } {
    const def = MONK_SKINS.find((s) => s.id === skinId);
    if (!def) return { ok: false, message: 'Skin not found!' };

    if (!this.playerState.unlockedSkins.includes(skinId)) {
      if (def.unlockOnly) {
        return { ok: false, message: 'Defeat the Level 100 Crystal Titan Boss to unlock!' };
      }
      if (this.playerState.crystals < def.cost) {
        this.sound.playDowngradeWomp();
        return { ok: false, message: `Need ${def.cost} Crystals for ${def.name}!` };
      }
      this.playerState.crystals -= def.cost;
      this.playerState.unlockedSkins.push(skinId);
      this.sound.playUpgradeFanfare();
    } else {
      this.sound.playButtonClick();
    }

    this.playerState.activeSkin = skinId;
    this.locomotion.setSkin(skinId);
    this.persistSaveData();
    return { ok: true, message: `Equipped ${def.name}!` };
  }

  private handleSkyWarSound(name: string): void {
    switch (name) {
      case 'gatling':
        this.sound.playGatlingShot();
        break;
      case 'gatling_spin':
        this.sound.playGatlingSpinUp();
        break;
      case 'cannon':
      case 'rifle':
        this.sound.playRifleZap();
        break;
      case 'cannon_boom':
        this.sound.playCannonBoom();
        break;
      case 'barrel_explosion':
      case 'radar_boom':
        this.sound.playBarrelExplosion();
        break;
      case 'explosion':
      case 'bomb':
        this.sound.playGrenadeExplosion();
        break;
      case 'hitmarker':
        this.sound.playHitmarker();
        break;
      case 'ko':
        this.sound.playCartoonKoPop();
        break;
      case 'ring':
      case 'pickup':
        this.sound.playCrystalPickup(3);
        break;
      case 'turret':
        this.sound.playTurretSwivel();
        break;
      case 'plane_takeoff':
        this.sound.playUpgradeFanfare();
        break;
      case 'victory':
        this.sound.playVictoryFanfare();
        break;
      default:
        this.sound.playPistolPop();
        break;
    }
  }

  private handleInteract(target: InteractableTarget): void {
    if (this.mode === 'skywar') {
      if (target.kind === 'plane' || target.kind === 'turret') {
        const handled = this.skywar.handleInteract(target, this.playerState);
        if (handled) {
          this.sound.playTurretSwivel();
          return;
        }
      }
    }

    switch (target.kind) {
      case 'shop': {
        if (target.payload?.instantBuy) {
          this.handlePhysicalPadAction(target.id, target.position);
          return;
        }
        if (this.locomotion.isVRPresenting()) {
          // Never open blocking modal in VR — slap or shoot the 5 counter buttons instead!
          this.announce('SLAP OR SHOOT A BUTTON!', 'Ammo • Grenade • Smoke • Scout • Heal', '#7ef9ff', 2.0);
          return;
        }
        this.openShopOverlay('shop');
        break;
      }
      case 'skin_mirror': {
        if (this.locomotion.isVRPresenting()) {
          // Cycle unlocked skins instantly in VR with zero popup modal!
          const unlocked = this.playerState.unlockedSkins;
          const idx = Math.max(0, unlocked.indexOf(this.playerState.activeSkin));
          const nextSkin = unlocked[(idx + 1) % unlocked.length];
          if (nextSkin) {
            const res = this.selectSkin(nextSkin);
            this.announce(res.message, '', '#ffeb3b', 2.0);
          }
          return;
        }
        this.openShopOverlay('shop');
        break;
      }
      case 'upgrade': {
        // Always try instant 3D physical upgrade first (both VR & Checkpoint pads!)
        if (target.payload?.instantUpgrade || this.locomotion.isVRPresenting()) {
          this.handlePhysicalPadAction(target.id, target.position);
          return;
        }
        this.openShopOverlay('upgrade');
        break;
      }
      case 'loot': {
        if (target.id === 'hub_btn_music' || target.payload?.musicToggle) {
          this.handlePhysicalPadAction('hub_btn_music', target.position);
          return;
        }
        if (target.payload?.isBuddyPet) {
          this.buddy.petAndHelp(this.playerState, false);
          return;
        }
        if (target.payload?.isSupplyPad) {
          this.triggerSupplyPad(target);
        }
        break;
      }
      case 'tutorial_sell': {
        this.sound.playSellChime();
        const bonus = this.playerState.tutorialStep < 2 ? 25 : 10;
        this.playerState.crystals += bonus;
        this.persistSaveData();
        if (this.playerState.tutorialStep < 2) {
          this.playerState.tutorialStep = 2;
          this.announce(
            `CRYSTAL SOLD! +${bonus} GEMS!`,
            'Step 3/3: Pop the 3 Shooting Gallery Targets!',
            '#00e676',
            3.2
          );
        } else {
          this.desktopHud.showToast('CRYSTAL BIN BONUS!', `+${bonus} Crystals!`, '#7ef9ff', 1800);
        }
        break;
      }
      case 'hardcore_toggle': {
        this.playerState.hardcoreNoCheckpoints = !this.playerState.hardcoreNoCheckpoints;
        this.sound.playButtonClick();
        this.announce(
          this.playerState.hardcoreNoCheckpoints
            ? 'RUTHLESS MODE ON (NO CHECKPOINTS!)'
            : 'CHECKPOINTS RESTORED (LV 33 / 50 / 90)',
          this.playerState.hardcoreNoCheckpoints
            ? "Nolan's Hardcore Challenge: Fall = Back to Start!"
            : 'Normal Adventure Checkpoints Active!',
          this.playerState.hardcoreNoCheckpoints ? '#ff5252' : '#00e676',
          3.2
        );
        break;
      }
      case 'crystal': {
        const res = this.world.collectCrystal(target.id);
        if (res) this.onCrystalCollected(res.value, res.position);
        break;
      }
      case 'portal': {
        if (target.id === 'hub_launch_cannon' || target.payload?.isLaunchCannon) {
          this.fireLaunchCannon(
            target.payload?.launchOrigin as THREE.Vector3 | undefined,
            target.payload?.launchVelocity as THREE.Vector3 | undefined
          );
          return;
        }
        if (target.id === 'hub_warp_checkpoint' || target.payload?.warpToCheckpoint) {
          this.warpToCheckpoint();
          return;
        }
        const targetMode = (target.payload?.targetMode as GameMode) ?? 'hub';
        if (target.payload?.unlockPractice || target.id === 'portal_summit_boss') {
          this.playerState.bossUnlocked = true;
          this.playerState.level = 100;
          this.persistSaveData();
          this.sound.playPortalHum();
          this.enterMode('boss');
          return;
        }
        if (
          target.payload?.requiresLevel100 &&
          this.playerState.level < 100 &&
          !this.playerState.bossUnlocked
        ) {
          if (this.portalLockedNoticeCooldown <= 0) {
            this.portalLockedNoticeCooldown = 3.0;
            this.sound.playDowngradeWomp();
            this.announce(
              'BOSS PORTAL LOCKED!',
              `Climb to the Summit (or use the Practice Portal right beside it)!`,
              '#ffab40',
              2.6
            );
          }
          return;
        }
        this.sound.playPortalHum();
        this.enterMode(targetMode);
        break;
      }
      default:
        break;
    }
  }

  private triggerSupplyPad(target: InteractableTarget): void {
    const ammo = Number(target.payload?.refillAmmo ?? 40);
    const heal = Number(target.payload?.healHp ?? 100);
    this.weapons.refillCheckpointAmmo(this.playerState, ammo);
    this.playerState.hp = Math.min(this.playerState.maxHp, this.playerState.hp + heal);
    this.supplyPadCooldown = 4.0;
    this.sound.playSellChime();
    this.vfx.spawnCrystalShatter(target.position.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x69f0ae);
    this.vfx.spawnPopup(
      target.position.clone().add(new THREE.Vector3(0, 1.5, 0)),
      `+${ammo} SHELLS & HP!`,
      '#69f0ae',
      1.1
    );
    this.announce('SUPPLY REFILL!', `+${ammo} Shells & Full Health!`, '#00e676', 2.2);
  }

  private onCrystalCollected(value: number, pos: THREE.Vector3): void {
    this.playerState.crystals += value;
    this.crystalCombo = Math.min(8, this.crystalCombo + 1);
    this.crystalComboTimer = 2.5;
    this.sound.playCrystalPickup(this.crystalCombo);
    this.vfx.spawnCrystalShatter(pos, 0x00e5ff);
    this.vfx.spawnPopup(
      pos.clone().add(new THREE.Vector3(0, 0.8, 0)),
      `+${value} 💎`,
      '#7ef9ff',
      0.95
    );
    this.locomotion.triggerHaptic('both', 0.3, 35);

    if (this.mode === 'hub' && this.playerState.tutorialStep === 0) {
      this.playerState.tutorialStep = 1;
      this.announce(
        'STEP 1 COMPLETE!',
        'Now walk to the Crystal Sell Bin and press [E] / Grip!',
        '#7ef9ff',
        3.0
      );
    }

    if (this.mode === 'hub' || this.mode === 'adventure') {
      const lvGain = value >= 30 ? 5 : value >= 15 ? 3 : 1;
      if (!this.playerState.inSafeZone) {
        this.enemies.advanceAdventureLevel(this.playerState, lvGain, pos);
      }
    }
    this.persistSaveData();
  }

  private findNearestInteractable(playerPos: THREE.Vector3): InteractableTarget | null {
    const list: InteractableTarget[] = [
      ...(this.mode === 'skywar'
        ? this.skywar.getInteractables()
        : this.world.getInteractables()),
      this.buddy.getInteractable()
    ];

    let best: InteractableTarget | null = null;
    let bestDistSq = Infinity;

    for (const item of list) {
      if (item.kind === 'crystal') continue;
      const dSq = playerPos.distanceToSquared(item.position);
      const r = Math.max(2.0, item.radius);
      if (dSq <= r * r && dSq < bestDistSq) {
        bestDistSq = dSq;
        best = item;
      }
    }
    return best;
  }

  private buildHudSnapshot(): HudSnapshot {
    const wep = WEAPON_DEFS[this.playerState.activeWeapon];
    const bossStatus = this.boss.getStatus();
    const skyTelemetry = this.mode === 'skywar' ? this.skywar.getPlaneTelemetry() : null;

    return {
      mode: this.mode,
      hp: this.playerState.hp,
      maxHp: this.playerState.maxHp,
      crystals: this.playerState.crystals,
      kills: this.playerState.kills,
      totalKills: this.playerState.totalKills,
      level: this.playerState.level,
      checkpointLevel: this.playerState.checkpointLevel,
      hardcoreNoCheckpoints: this.playerState.hardcoreNoCheckpoints,
      weaponTier: this.playerState.weaponTier,
      activeWeapon: this.playerState.activeWeapon,
      weaponName: wep.name,
      upgradedGunCopies: this.playerState.upgradedGunCopies,
      killsWithCurrentCopy: this.playerState.killsWithCurrentCopy,
      ammoInMag: this.playerState.ammoInMag ?? wep.magSize,
      magSize: wep.magSize,
      shells: this.playerState.shells,
      grenades: this.playerState.grenades,
      smokeBombs: this.playerState.smokeBombs,
      inSafeZone: this.playerState.inSafeZone,
      inPlane: this.playerState.inPlane,
      inTurret: this.playerState.inTurret,
      tutorialStep: this.playerState.tutorialStep,
      hasGatlingBonus: this.playerState.hasGatlingBonus,
      redScore: this.playerState.redScore,
      blueScore: this.playerState.blueScore,
      scoreLimit: this.skywar.scoreLimit,
      bossActive: bossStatus.active,
      bossHp: bossStatus.hp,
      bossMaxHp: bossStatus.maxHp,
      bossPhase: bossStatus.phase,
      bossUnlocked: Boolean(this.playerState.bossUnlocked || this.playerState.level >= 100),
      waveNumber: this.enemies.getWaveNumber(),
      nearbyInteractable: this.nearbyInteractable,
      isVR: this.locomotion.isVRPresenting(),
      planeSpeed: skyTelemetry?.speed,
      planeAltitude: skyTelemetry?.altitude,
      buddy: this.buddy.getSnapshot(this.locomotion.getPlayerColliderPos()),
      weaponHolstered: this.locomotion.isWeaponHolstered()
    };
  }

  // --- Main WebXR Animation Loop ---
  private tick = (nowMs: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedTime += dt;

    if (this.damageInvulnTimer > 0) this.damageInvulnTimer -= dt;
    if (this.ballSlapCooldown > 0) this.ballSlapCooldown -= dt;
    if (this.portalGraceTimer > 0) this.portalGraceTimer -= dt;
    if (this.portalLockedNoticeCooldown > 0) this.portalLockedNoticeCooldown -= dt;
    if (this.palmInteractCooldown > 0) this.palmInteractCooldown -= dt;
    if (this.supplyPadCooldown > 0) this.supplyPadCooldown -= dt;
    if (this.buddyEnemyHitCooldown > 0) this.buddyEnemyHitCooldown -= dt;
    if (this.physicalPadCooldown > 0) this.physicalPadCooldown -= dt;
    if (this.crystalComboTimer > 0) {
      this.crystalComboTimer -= dt;
      if (this.crystalComboTimer <= 0) this.crystalCombo = 0;
    }

    // Gentle HP regen inside Safe Zone
    if (this.playerState.inSafeZone && this.playerState.hp < this.playerState.maxHp) {
      this.playerState.hp = Math.min(this.playerState.maxHp, this.playerState.hp + dt * 12);
    } else if (this.regenTimer > 0) {
      this.regenTimer -= dt;
    } else if (this.playerState.hp < this.playerState.maxHp && this.mode !== 'boss') {
      this.playerState.hp = Math.min(this.playerState.maxHp, this.playerState.hp + dt * 3);
    }

    // Active colliders
    const colliders: ColliderBox[] =
      this.mode === 'skywar'
        ? this.skywar.getColliders()
        : this.world.getColliders();

    // Update Locomotion
    const input = this.locomotion.update(dt, colliders);
    if (this.forcedPlaneThrottleTimer > 0) {
      this.forcedPlaneThrottleTimer -= dt;
      input.throttle = 1;
      input.moveZ = 1;
      input.pitchInput = 0.25;
    }

    // Slap-Dash FOV boost on desktop (outside plane)
    if (!this.playerState.inPlane && !input.isVR) {
      this.locomotion.setFovBoost(input.dash ? 6 : 0);
    }

    const playerPos = this.locomotion.getPlayerColliderPos();
    const aimRay = this.locomotion.getAimRay();
    const palms = this.locomotion.getPalmPositions();

    // Live Safe Zone Mirror real-time head & arm pose!
    if (this.mode === 'hub' || this.mode === 'adventure') {
      this.world.setMirrorPose(this.locomotion.getMirrorPose());
    }

    // Update World (sky, clouds, waterfall, fireflies, beach ball, crystals, safe zone, checkpoints)
    this.world.update(dt, this.elapsedTime, this.playerState, playerPos);

    // If on Main Menu (Desktop), show the living sunlit Mountain Hub showcase behind the UI
    if (this.mainMenu.isVisible && !input.isVR) {
      this.vfx.update(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Right-Joystick Click (VR buttons[3]) / Desktop [H] Gun <-> Hands-Free Toggle!
    if (input.holsterJustToggled) {
      this.syncWeaponVisibility();
      const holstered = this.locomotion.isWeaponHolstered();
      this.announce(
        holstered ? '🖐️ HANDS FREE!' : '🔫 GUN READY!',
        holstered ? 'Middle-Finger Grip to Grab & Climb!' : WEAPON_DEFS[this.playerState.activeWeapon].name,
        holstered ? '#00e676' : '#ffca28',
        1.8
      );
    }

    // Mountain Hub Toys: Both-Hand Middle-Finger Grip Beach Ball Grab/Hold/Throw + Palm Slap!
    if (this.mode === 'hub' || this.mode === 'adventure') {
      const grabStates = this.locomotion.getHandGrabStates();
      if (this.heldBallHand === null) {
        const sides: Array<'left' | 'right'> = ['left', 'right'];
        for (const side of sides) {
          const hand = grabStates[side];
          if (hand.justPressed && !hand.holdingSurface) {
            if (this.world.tryGrabBeachBall(hand.worldPos, 1.35)) {
              this.heldBallHand = side;
              this.locomotion.setHandHoldingExternal(side, true);
              this.sound.playGrabClack();
              this.locomotion.triggerHaptic(side, 0.55, 65);
              this.announce('🏀 BALL GRABBED!', 'Throw or Dunk!', '#ffca28', 1.6);
              break;
            }
          }
        }
      } else {
        const hand = grabStates[this.heldBallHand];
        if (hand.gripping) {
          this.world.holdBeachBallAt(hand.worldPos);
        } else {
          this.world.releaseBeachBall(hand.worldVel);
          this.locomotion.setHandHoldingExternal(this.heldBallHand, false);
          this.sound.playBoingBall();
          this.locomotion.triggerHaptic(this.heldBallHand, 0.45, 50);
          this.heldBallHand = null;
        }
      }

      if (!this.world.isBeachBallHeld() && this.ballSlapCooldown <= 0) {
        const ballPos = this.world.getBeachBallPos();
        const leftDist = palms.left.distanceTo(ballPos);
        const rightDist = palms.right.distanceTo(ballPos);
        const bodyDist = playerPos.distanceTo(ballPos);
        if (leftDist < 1.15 || rightDist < 1.15 || bodyDist < 1.35) {
          const pushDir = this.tmpVec.copy(ballPos).sub(playerPos);
          pushDir.y = 0;
          if (pushDir.lengthSq() < 0.01) pushDir.set(0, 0, -1);
          pushDir.normalize().multiplyScalar(11.5);
          pushDir.y = 7.8;
          this.world.slapBeachBall(pushDir);
          this.sound.playBoingBall();
          this.locomotion.triggerHaptic('both', 0.45, 55);
          this.ballSlapCooldown = 0.28;
        }
      }
    }

    // Auto-pickup crystals with body or VR palms!
    if (this.mode !== 'skywar') {
      const hitCrystal =
        this.world.checkCrystalPickup(playerPos, 1.85) ||
        this.world.checkCrystalPickup(palms.left, 0.75) ||
        this.world.checkCrystalPickup(palms.right, 0.75);
      if (hitCrystal) {
        this.onCrystalCollected(hitCrystal.value, hitCrystal.position);
      }

      // Tutorial Step 0 completion if player palm-moves near the Sell Bin
      if (this.mode === 'hub' && this.playerState.tutorialStep === 0) {
        const sellBin = this.world
          .getInteractables()
          .find((i) => i.id === 'hub_tutorial_sell_bin');
        if (sellBin && playerPos.distanceTo(sellBin.position) < 4.0) {
          this.playerState.tutorialStep = 1;
          this.announce(
            'STEP 1 DONE!',
            'Press [E] or Grip at the Crystal Sell Bin!',
            '#7ef9ff',
            2.8
          );
        }
      }
    }

    // Auto-close Desktop Shop overlay if player walks > 6m away (and NEVER allow open ShopUI in VR!)
    if (this.shopUI.openState) {
      if (input.isVR || playerPos.distanceTo(this.shopOpenOrigin) > 6.5) {
        this.shopUI.close();
      }
    }

    // Only Desktop Shop overlay blocks mouse shooting; VR controls are NEVER blocked!
    const uiBlockingCombat = !input.isVR && this.shopUI.openState;

    // Gather all active DamageTargets across current mode (including TNT Barrels & Beach Ball!)
    const damageTargets: DamageTarget[] = [];
    if (this.mode === 'skywar') {
      damageTargets.push(...this.skywar.getDamageTargets());
    } else {
      damageTargets.push(...this.world.getDamageTargets());
      damageTargets.push(...this.throwables.getTntDamageTargets());
      damageTargets.push(...this.enemies.getDamageTargets(this.playerState));
      if (this.mode === 'boss') {
        damageTargets.push(...this.boss.getDamageTargets(this.playerState));
      }
    }

    // Nearby Interactable & Zero-Friction Walk-Into Portals / Supply Pads / Palm-Slap Interaction
    this.nearbyInteractable =
      this.playerState.inPlane || this.playerState.inTurret
        ? null
        : this.findNearestInteractable(playerPos);

    // Seamless Hub <-> Adventure mode & music transition as Nolan bounds out of the Safe Zone!
    if (this.mode === 'hub' && playerPos.z <= -18.5 && !this.playerState.inSafeZone) {
      this.mode = 'adventure';
      this.sound.setMusicMode('adventure');
    } else if (this.mode === 'adventure' && playerPos.z > -14 && this.playerState.inSafeZone) {
      this.mode = 'hub';
      this.sound.setMusicMode('hub');
    }

    // Summit Auto-Unlock Level 100 announcement when climbing past Checkpoint 3 onto the Summit Altar!
    if (
      (this.mode === 'hub' || this.mode === 'adventure') &&
      !this.summitAnnounced &&
      playerPos.z < -232
    ) {
      this.summitAnnounced = true;
      if (this.playerState.level < 100) this.playerState.level = 100;
      this.playerState.bossUnlocked = true;
      this.persistSaveData();
      this.sound.playVictoryFanfare();
      this.announce(
        'SUMMIT REACHED! JUMP INTO THE BOSS PORTAL!',
        'Level 100 Unlocked — Walk straight into the purple vortex!',
        '#ea80fc',
        3.5
      );
    }

    // Void-fall safety respawn (respawns at active Checkpoint with full HP + 40 shells!)
    if (!this.playerState.inPlane && playerPos.y < -28) {
      this.handlePlayerKO();
    }

    // Walk-through Portals, Auto-Supply Pads, & VR Physical Palm-Slap Interactions
    if (!uiBlockingCombat && !this.playerState.inPlane && !this.playerState.inTurret) {
      const interactList: InteractableTarget[] =
        this.mode === 'skywar'
          ? this.skywar.getInteractables()
          : this.world.getInteractables();

      for (const item of interactList) {
        if (item.kind === 'crystal') continue;

        // 1. Walk-through / Jump-through Portals (zero Grip-hunting needed!)
        if (item.kind === 'portal' && this.portalGraceTimer <= 0) {
          const portalRadius = Math.max(2.8, item.radius);
          const inPortal =
            playerPos.distanceTo(item.position) <= portalRadius ||
            palms.left.distanceTo(item.position) <= portalRadius ||
            palms.right.distanceTo(item.position) <= portalRadius;
          if (inPortal) {
            this.handleInteract(item);
            break;
          }
        }

        // 2. Auto-Refill Supply Pads (Checkpoints + Boss Arena)
        if (item.payload?.isSupplyPad && this.supplyPadCooldown <= 0) {
          const padR = Math.max(2.6, item.radius);
          if (playerPos.distanceTo(item.position) <= padR) {
            this.triggerSupplyPad(item);
            continue;
          }
        }

        // 3. VR Physical Palm-Slap to interact with 3D Shop/Upgrade Buttons, Planes, Turrets, Bins!
        if (input.isVR && this.palmInteractCooldown <= 0) {
          // Skip non-instant generic shop booth hitbox in VR so only the 5 real buttons trigger
          if (item.id === 'hub_shop') continue;
          const slapR =
            item.payload?.instantBuy ||
            item.payload?.instantUpgrade ||
            item.payload?.musicToggle
              ? Math.max(0.95, item.radius * 0.72)
              : Math.max(1.35, item.radius * 0.55);
          if (
            palms.left.distanceTo(item.position) <= slapR ||
            palms.right.distanceTo(item.position) <= slapR
          ) {
            this.palmInteractCooldown = 1.0;
            this.handleInteract(item);
            break;
          }
        }
      }
    }

    if (!uiBlockingCombat) {
      // Weapon slots 1-5
      if (input.weaponSlotJustPressed !== null) {
        if (this.weapons.selectWeaponSlot(this.playerState, input.weaponSlotJustPressed)) {
          this.syncWeaponMesh();
          this.sound.playButtonClick();
        }
      }

      // Interact / Exit Vehicle
      if (input.exitVehicleJustPressed && (this.playerState.inPlane || this.playerState.inTurret)) {
        if (this.mode === 'skywar') {
          this.skywar.exitVehicle(this.playerState);
        }
      } else if (input.interactJustPressed) {
        if (this.playerState.inPlane || this.playerState.inTurret) {
          if (this.mode === 'skywar') {
            this.skywar.exitVehicle(this.playerState);
          }
        } else if (this.nearbyInteractable) {
          this.handleInteract(this.nearbyInteractable);
        }
      }

      // Firing weapon (outside vehicles AND only when gun is NOT holstered!)
      if (!this.playerState.inPlane && !this.playerState.inTurret) {
        if (!this.locomotion.isWeaponHolstered()) {
          const wepDef = WEAPON_DEFS[this.playerState.activeWeapon];
          const wantsFire = wepDef.isAuto ? input.fireHeld : input.fireJustPressed;
          if (wantsFire) {
            this.weapons.firePlayerWeapon(aimRay, this.playerState);
          }
        }

        // Grenade & Smoke Bombs (always throwable on foot!)
        if (input.grenadeJustPressed) {
          const thr = this.locomotion.getThrowOriginAndVelocity('left');
          if (this.throwables.throwGrenade(thr.origin, thr.velocity, this.playerState)) {
            this.locomotion.triggerThrowAnim();
          }
        }
        if (input.smokeJustPressed) {
          const thr = this.locomotion.getThrowOriginAndVelocity('left');
          if (this.throwables.throwSmokeBomb(thr.origin, thr.velocity, this.playerState)) {
            this.locomotion.triggerThrowAnim();
          }
        }
      }
    }

    // Update Mode Combat & Entities
    if (this.mode === 'skywar') {
      this.skywar.update(
        dt,
        this.elapsedTime,
        input,
        this.playerState,
        playerPos,
        aimRay
      );
      this.syncWeaponVisibility();
      const seatMat = this.skywar.getVehicleSeatMatrix();
      if (seatMat && (this.playerState.inPlane || this.playerState.inTurret)) {
        this.locomotion.updateSeatTransform(seatMat);
        if (this.playerState.inPlane) {
          const tel = this.skywar.getPlaneTelemetry();
          this.sound.setPlaneEngine(true, Math.min(1, (tel?.speed ?? 10) / 38));
        }
      }
    } else {
      this.enemies.update(dt, playerPos, this.playerState, colliders);
      if (this.mode === 'hub' || this.mode === 'adventure') {
        this.syncZoneGates();
      }
      if (this.mode === 'boss') {
        this.boss.update(dt, playerPos, this.playerState);
      }
    }

    // Update Weapons, Projectiles, Loot Drops, Throwables (+ TNT Barrels), Boxer Buddy, VFX
    const buddyEnemyTargets = damageTargets.filter(
      (t) =>
        t.alive &&
        (t.kind === 'enemy' ||
          t.kind === 'boss' ||
          t.kind === 'boss_weakspot' ||
          (t.kind === 'bot' && t.team === 'blue'))
    );
    const crystalInteractables =
      this.mode === 'skywar'
        ? []
        : this.world.getInteractables().filter((i) => i.kind === 'crystal');

    this.buddy.update(dt, playerPos, this.playerState, {
      mode: this.mode,
      collisionWorld: this.world.getCollisionWorld(),
      colliders,
      enemyTargets: buddyEnemyTargets,
      lootTargets: this.weapons.getLootInteractables(),
      crystalTargets: crystalInteractables,
      beachBallPos:
        this.mode === 'hub' || this.mode === 'adventure'
          ? this.world.getBeachBallPos()
          : undefined
    });

    // Two-way rescue bond: nearby enemies can occasionally bonk Buddy in battle!
    if (this.buddyEnemyHitCooldown <= 0 && !this.playerState.inSafeZone) {
      const bPos = this.buddy.getPosition();
      for (const et of buddyEnemyTargets) {
        if (et.kind === 'enemy' || (et.kind === 'bot' && et.team === 'blue')) {
          if (et.position.distanceToSquared(bPos) < 2.2 * 2.2) {
            this.buddy.takeDamage(14);
            this.buddyEnemyHitCooldown = 2.4;
            break;
          }
        }
      }
    }

    // VR physical palm petting + Desktop [F] key petting/helping!
    // NEVER blocked by any UI state — Scout can ALWAYS be petted!
    if (!this.playerState.inPlane) {
      if (input.isVR) {
        this.buddy.checkPalmPet([palms.left, palms.right], this.playerState);
      } else if (!uiBlockingCombat && input.petPressed) {
        if (this.buddy.getPosition().distanceTo(playerPos) > 10) {
          this.buddy.teleportNear(playerPos, 0);
        }
        this.buddy.petAndHelp(this.playerState, false);
      }
    }

    this.weapons.update(
      dt,
      colliders,
      damageTargets,
      playerPos,
      [palms.left, palms.right],
      this.playerState
    );
    this.throwables.update(dt, colliders, damageTargets);
    this.vfx.update(dt);

    // Sync HUDs
    const snapshot = this.buildHudSnapshot();
    this.vrHud.update(dt, snapshot, this.camera);
    this.desktopHud.update(snapshot);

    // Render frame
    this.renderer.render(this.scene, this.camera);
  };

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.mainMenu.isVisible) return;
    if (e.code === 'KeyB') {
      this.openShopOverlay('shop');
    } else if (e.code === 'KeyU') {
      this.openShopOverlay('upgrade');
    } else if (e.code === 'KeyM') {
      const enabled = this.sound.toggleMusic();
      this.world.setMusicVisualState(enabled);
      this.desktopHud.setMusicState(enabled);
      this.desktopHud.showToast(
        enabled ? '🎵 MUSIC ON!' : '🔇 MUSIC OFF!',
        '',
        '#38bdf8',
        1500
      );
    } else if (e.code === 'Escape' && this.shopUI.openState) {
      this.shopUI.close();
    }
  };

  private installDebugAPI(): void {
    window.__MONK_PLUSH__ = {
      enterMode: (mode: GameMode) => {
        this.sound.unlock();
        this.startPlay(mode);
      },
      showMainMenu: () => {
        this.openMainMenu();
      },
      openShop: (tab: ShopTab = 'shop') => {
        if (this.mainMenu.isVisible) this.startPlay(this.mode);
        this.shopUI.open(
          tab,
          this.playerState,
          this.locomotion.isVRPresenting(),
          this.camera
        );
      },
      closeShop: () => {
        this.shopUI.close();
      },
      getState: () => ({
        mode: this.mode,
        player: { ...this.playerState },
        hud: this.buildHudSnapshot(),
        boss: this.boss.getStatus(),
        skywar: this.skywar.getMatchState(),
        combo: this.weapons.getComboState(),
        records: this.getRecords(),
        menuVisible: this.mainMenu.isVisible,
        shopOpen: this.shopUI.openState
      }),
      grantResources: (kills = 10, crystals = 150) => {
        this.playerState.kills += kills;
        this.playerState.totalKills += kills;
        this.playerState.crystals += crystals;
        this.persistSaveData();
        this.shopUI.refresh(this.playerState);
      },
      triggerUpgrade: (forceGrantRequirements = true) => {
        if (forceGrantRequirements) {
          const st = this.weapons.getUpgradeStatus(this.playerState);
          if (!st.isMaxTier && st.nextWeapon) {
            if (this.playerState.kills < st.killsRequired) {
              this.playerState.kills = st.killsRequired;
              this.playerState.totalKills = Math.max(
                this.playerState.totalKills,
                st.killsRequired
              );
            }
            if (this.playerState.crystals < st.crystalCost) {
              this.playerState.crystals = st.crystalCost + 25;
            }
          }
        }
        const res = this.weapons.upgradeWeapon(
          this.playerState,
          this.locomotion.getPlayerColliderPos()
        );
        this.syncWeaponMesh();
        this.shopUI.refresh(this.playerState);
        return { ok: res.ok, message: res.message };
      },
      openBossPortal: () => {
        this.playerState.level = 100;
        this.playerState.checkpointLevel = 90;
        this.playerState.bossUnlocked = true;
        this.persistSaveData();
        this.announce(
          'SECRET BOSS PORTAL OPENED!',
          'Level 100 Reached! Enter the Void Crown Boss Portal!',
          '#ea80fc',
          4.0
        );
      },
      boardPlane: (autoTakeoff = true) => {
        if (this.mode !== 'skywar') this.startPlay('skywar');
        const ok = this.skywar.boardRedPlane(this.playerState);
        if (ok) {
          this.syncWeaponVisibility();
          if (autoTakeoff) {
            this.forcedPlaneThrottleTimer = 4.5;
          }
        }
        return ok;
      },
      enterTurret: () => {
        if (this.mode !== 'skywar') this.startPlay('skywar');
        const ok = this.skywar.enterNearestTurret(
          this.playerState,
          this.locomotion.getPlayerColliderPos()
        );
        if (ok) this.syncWeaponVisibility();
        return ok;
      },
      exitVehicle: () => {
        if (this.mode === 'skywar') {
          this.skywar.exitVehicle(this.playerState);
          this.syncWeaponVisibility();
        }
      },
      stealGatling: () => {
        this.weapons.grantGatlingBonus(
          this.playerState,
          this.locomotion.getPlayerColliderPos()
        );
        this.syncWeaponMesh();
      },
      setWeapon: (weaponId: WeaponId) => {
        const def = WEAPON_DEFS[weaponId];
        if (!def) return;
        this.playerState.activeWeapon = weaponId;
        this.playerState.weaponTier = Math.max(this.playerState.weaponTier, def.tier);
        this.playerState.ammoInMag = def.magSize;
        this.playerState.shells = Math.max(this.playerState.shells, 60);
        this.syncWeaponMesh();
      },
      fireShot: () => {
        if (this.locomotion.isWeaponHolstered()) return false;
        return this.weapons.firePlayerWeapon(
          this.locomotion.getAimRay(),
          this.playerState
        );
      },
      fireTurretBurst: () => {
        if (this.mode === 'skywar') {
          this.skywar.fireTurretBurst();
        }
      },
      throwGrenade: () => {
        const thr = this.locomotion.getThrowOriginAndVelocity('left');
        return this.throwables.throwGrenade(thr.origin, thr.velocity, this.playerState);
      },
      throwSmoke: () => {
        const thr = this.locomotion.getThrowOriginAndVelocity('left');
        return this.throwables.throwSmokeBomb(thr.origin, thr.velocity, this.playerState);
      },
      launchCannon: () => {
        return this.fireLaunchCannon();
      },
      slapBall: () => {
        if (this.mode !== 'hub' && this.mode !== 'adventure') this.startPlay('hub');
        this.world.slapBeachBall(new THREE.Vector3(-4, 11.5, -5.5));
        this.sound.playBoingBall();
        return true;
      },
      detonateTnt: () => {
        const pos = this.locomotion.getPlayerColliderPos();
        if (this.mode === 'skywar') {
          return this.skywar.detonateNearestTnt(pos);
        }
        return this.throwables.detonateNearestTnt(pos);
      },
      getCombo: () => this.weapons.getComboState(),
      triggerAfterburner: (duration = 2.5) => {
        if (this.mode === 'skywar') {
          this.skywar.triggerAfterburner(duration);
        }
      },
      setPlayerPose: (x: number, y: number, z: number, yaw = 0) => {
        this.tmpVec.set(x, y, z);
        this.locomotion.teleport(this.tmpVec, yaw);
      },
      setLevel: (level: number) => {
        const clamped = Math.max(1, Math.min(100, Math.round(level)));
        this.playerState.level = clamped;
        if (clamped >= 90) this.playerState.checkpointLevel = 90;
        else if (clamped >= 50) this.playerState.checkpointLevel = 50;
        else if (clamped >= 33) this.playerState.checkpointLevel = 33;
        if (clamped >= 100) this.playerState.bossUnlocked = true;
        this.persistSaveData();
      },
      setShells: (shells: number, ammoInMag?: number) => {
        this.playerState.shells = Math.max(0, Math.floor(shells));
        if (ammoInMag !== undefined) {
          this.playerState.ammoInMag = Math.max(0, Math.floor(ammoInMag));
        }
      },
      clearPortalGrace: () => {
        this.portalGraceTimer = 0;
      },
      getZombieCount: () => this.enemies.getAliveCount(),
      getBuddyState: () =>
        this.buddy.getSnapshot(this.locomotion.getPlayerColliderPos()),
      petBuddy: (isSuperBone = false) =>
        this.buddy.petAndHelp(this.playerState, isSuperBone),
      damageBuddy: (amount: number) => {
        this.buddy.takeDamage(amount);
        return this.buddy.getSnapshot(this.locomotion.getPlayerColliderPos());
      },
      focusBuddy: () => {
        if (this.mainMenu.isVisible) this.startPlay('hub');
        const groundY = this.world.getCollisionWorld().getGroundHeight(0, 6.0, 8, 0);
        // Place Buddy cleanly on sunlit flat Hub plaza facing toward camera
        this.buddy.teleportNear(new THREE.Vector3(-1.9, groundY, 7.3), 0);
        const bp = this.buddy.getPosition();
        const fwd = this.buddy.getForwardDirection().normalize();
        // Dog's RIGHT side = fwd x up (where front-right leg is absent & large chestnut eye patch + ear sit!)
        const dogRight = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
        const camPos = bp
          .clone()
          .addScaledVector(fwd, 1.85)
          .addScaledVector(dogRight, 1.35);
        camPos.y = groundY;
        const dx = bp.x - camPos.x;
        const dz = bp.z - camPos.z;
        const yaw = Math.atan2(-dx, -dz);
        this.locomotion.teleport(camPos, yaw);
      },
      simulateVRStandingPalmReach: (standingEyeHeight = 1.35, rawHandY = 0.68) =>
        this.locomotion.simulateVRStandingPalmReach(standingEyeHeight, rawHandY),
      simulateGorillaArmStroke: () =>
        this.locomotion.simulateGorillaArmStroke(
          this.mode === 'skywar'
            ? this.skywar.getColliders()
            : this.world.getColliders()
        ),
      simulatePushComparison: () =>
        this.locomotion.simulatePushComparison(
          this.mode === 'skywar'
            ? this.skywar.getColliders()
            : this.world.getColliders()
        ),
      simulateWallGrabClimb: () => this.locomotion.simulateWallGrabClimb(),
      simulateHolsterToggle: () => {
        const holstered = this.locomotion.toggleWeaponHolster();
        this.syncWeaponVisibility();
        this.announce(
          holstered ? '🖐️ HANDS FREE!' : '🔫 GUN READY!',
          holstered ? 'Grab & Climb!' : WEAPON_DEFS[this.playerState.activeWeapon].name,
          holstered ? '#00e676' : '#ffca28',
          1.8
        );
        return {
          weaponHolstered: holstered,
          weaponVisible: this.locomotion.getWeaponMount().visible,
          canFire: !holstered
        };
      },
      grabAndThrowBall: () => {
        if (this.mode !== 'hub' && this.mode !== 'adventure') {
          this.startPlay('hub');
        }
        const ballPos = this.world.getBeachBallPos();
        const grabbed = this.world.tryGrabBeachBall(ballPos, 1.5);
        const holdTarget = ballPos.clone().add(new THREE.Vector3(0, 1.35, -0.45));
        this.world.holdBeachBallAt(holdTarget);
        const heldWhileGripping = this.world.isBeachBallHeld();
        const posAfterHold = this.world.getBeachBallPos();
        this.world.releaseBeachBall(new THREE.Vector3(0, 8.5, -10.0));
        const heldAfterRelease = this.world.isBeachBallHeld();
        return {
          grabbed,
          heldWhileGripping,
          heldAfterRelease,
          ballPosAfterHold: {
            x: Number(posAfterHold.x.toFixed(2)),
            y: Number(posAfterHold.y.toFixed(2)),
            z: Number(posAfterHold.z.toFixed(2))
          }
        };
      },
      getMusicMode: () => this.sound.getMusicMode(),
      triggerHubWarpCheckpoint: () => this.warpToCheckpoint(),
      triggerPlayerRespawn: () => this.handlePlayerKO(),
      getGateStates: () => ({
        world: this.world.getGateStates(),
        combat: this.enemies.getZoneGateStatus()
      }),
      killZoneZombies: (zone: 1 | 2 | 3) => {
        const killed = this.enemies.killZoneZombies(zone, this.playerState);
        this.syncZoneGates();
        return killed;
      },
      triggerShopPad: (padId: string) =>
        this.handlePhysicalPadAction(
          padId,
          this.locomotion.getPlayerColliderPos(),
          true
        ),
      getInputHealth: () => ({
        ...this.locomotion.getInputHealth(),
        shopOpen: this.shopUI.openState,
        menuVisible: this.mainMenu.isVisible,
        ammo: this.weapons.getAmmoStatus(this.playerState),
        canFire:
          !this.shopUI.openState &&
          !this.mainMenu.isVisible &&
          !this.locomotion.isWeaponHolstered()
      }),
      walkTo: (x: number, y: number, z: number, yaw = 0) => {
        this.tmpVec.set(x, y, z);
        this.locomotion.teleport(this.tmpVec, yaw);
      }
    };
  }
}
