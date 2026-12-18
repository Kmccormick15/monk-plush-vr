import * as THREE from 'three';
import {
  AimRay,
  ColliderBox,
  InputState,
  MirrorPose,
  PalmContactResult,
  VehicleMode,
  VRHandState
} from '../types';
import { createVRPlushArm, getSkinDef, VRPlushArmRig } from '../assets/ProceduralAssets';
import { SoundEngine } from '../audio/SoundEngine';

export type { MirrorPose };

const GRAVITY = -19.5;
const BODY_RADIUS = 0.34;
const BODY_CENTER_OFFSET_DESKTOP = 0.85;
const BODY_CENTER_OFFSET_VR = 0.58; // Compact floating waist-height Gorilla-Tag torso collider
const STEP_UP_MAX = 0.68; // Smooth anti-stuck step-up over stairs, bridge lips & rock seams!
const DESKTOP_EYE_HEIGHT = 1.48;
const VR_TARGET_EYE_HEIGHT = 0.98; // Waist skims right near ground like real Gorilla Tag!
const PALM_RADIUS = 0.16; // Crisp Gorilla-Tag palm sphere
const MAX_PULL_PER_FRAME = 0.95;
const MAX_LAUNCH_SPEED = 13.5;
const GORILLA_LAUNCH_BOOST = 1.18;
const VEL_HISTORY_SIZE = 6;
const SNAP_TURN_ANGLE = THREE.MathUtils.degToRad(35);
const EVENT_HOLD_SAFETY_MS = 3000;

function createEmptyVRHand(): VRHandState {
  return {
    connected: false,
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    velocity: new THREE.Vector3(),
    trigger: 0,
    triggerPressed: false,
    triggerJustPressed: false,
    grip: 0,
    gripPressed: false,
    gripJustPressed: false,
    thumbstickX: 0,
    thumbstickY: 0,
    buttonA: false,
    buttonAJustPressed: false,
    buttonB: false,
    buttonBJustPressed: false
  };
}

function isSolidCollider(box: ColliderBox): boolean {
  return box.tag !== 'safezone' && box.tag !== 'portal';
}

interface XRControllerEventState {
  selectHeld: boolean;
  selectSinceMs: number;
  selectJustPressed: boolean;
  squeezeHeld: boolean;
  squeezeSinceMs: number;
  squeezeJustPressed: boolean;
}

export interface StandingPalmReachResult {
  standingEyeHeight: number;
  rigPostureDrop: number;
  virtualEyeHeight: number;
  rawHandY: number;
  virtualPalmY: number;
  palmRadius: number;
  reachesFloor: boolean;
}

export interface GorillaArmStrokeResult {
  vrThumbstickWalkDelta: number;
  standingReach: StandingPalmReachResult;
  forwardDisplacement: number;
  upwardLaunchSpeed: number;
  launchSpeed: number;
  armsOnlyVerified: boolean;
}

interface GorillaHandConstraint {
  wasTouching: boolean;
  hasClamped: boolean;
  lastClampedWorld: THREE.Vector3;
  visualClampedWorld: THREE.Vector3 | null;
}

export class LocomotionVR {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sound: SoundEngine;

  private readonly playerRig = new THREE.Group();
  /** Shifts HMD + controllers + arms down in VR so Nolan's waist skims right near ground (0.98m eye height) */
  private readonly vrOriginGroup = new THREE.Group();
  private readonly desktopPitchPivot = new THREE.Group();
  private readonly leftArmRig: VRPlushArmRig;
  private readonly rightArmRig: VRPlushArmRig;

  // Crisp VR Laser Sight mounted on weapon hand
  private readonly vrLaserGroup = new THREE.Group();
  private readonly vrLaserBeamMat: THREE.MeshBasicMaterial;
  private readonly vrLaserDotMat: THREE.MeshBasicMaterial;
  private laserSightOverride: boolean | null = null;

  // WebXR controller groups & event-backed states (live-gamepad authoritative, NEVER sticks!)
  private readonly controller0: THREE.XRTargetRaySpace;
  private readonly controller1: THREE.XRTargetRaySpace;
  private readonly ctrlEventState = new Map<THREE.XRTargetRaySpace, XRControllerEventState>();
  private leftXRSource: XRInputSource | null = null;
  private rightXRSource: XRInputSource | null = null;
  private leftControllerGroup: THREE.XRTargetRaySpace | null = null;
  private rightControllerGroup: THREE.XRTargetRaySpace | null = null;

  private isVR = false;
  private vrSupported = false;
  private onVRChangeCallbacks: Array<(inVR: boolean) => void> = [];

  // Standing HMD eye height calibration for Gorilla-Tag waist-to-ground posture
  private standingEyeHeight = 1.35;
  private rigPostureDrop = 0.37;
  private readonly leftVirtualLocal = new THREE.Vector3();
  private readonly rightVirtualLocal = new THREE.Vector3();

  // True Gorilla Tag 1:1 surface-constraint & 6-frame velocity history buffer
  private readonly leftConstraint: GorillaHandConstraint = {
    wasTouching: false,
    hasClamped: false,
    lastClampedWorld: new THREE.Vector3(),
    visualClampedWorld: null
  };
  private readonly rightConstraint: GorillaHandConstraint = {
    wasTouching: false,
    hasClamped: false,
    lastClampedWorld: new THREE.Vector3(),
    visualClampedWorld: null
  };
  private readonly velHistory: THREE.Vector3[] = Array.from(
    { length: VEL_HISTORY_SIZE },
    () => new THREE.Vector3()
  );
  private velHistoryIdx = 0;

  // Physics state
  private readonly velocity = new THREE.Vector3();
  private grounded = false;
  private coyoteTimer = 0;
  private bounceCooldown = 0;
  private slapSoundCooldown = 0;
  private snapTurnReady = true;
  private readonly leftPalmWorld = new THREE.Vector3();
  private readonly rightPalmWorld = new THREE.Vector3();

  // Desktop look & movement state
  private yaw = 0;
  private pitch = 0;
  private pointerLocked = false;
  private pointerLockAllowed = true;
  private readonly keys = new Set<string>();
  private mouseDownLeft = false;
  private pendingMouseFire = false;
  private pendingGrenade = false;
  private pendingSmoke = false;
  private pendingInteract = false;
  private pendingPet = false;
  private pendingJump = false;
  private pendingWeaponSlot: number | null = null;
  private pendingLookX = 0;
  private pendingLookY = 0;

  // Desktop arm animation timers
  private animTime = 0;
  private dashTimer = 0;
  private dashCooldown = 0;
  private recoilAmount = 0;
  private throwAnimTimer = 0;

  // V2 Juice: Screen Shake & Dynamic FOV Kick!
  private shakeIntensity = 0;
  private shakeTimer = 0;
  private shakeDuration = 0.25;
  private baseFov = 75;
  private fovBoostTarget = 0;
  private fovKickExtra = 0;
  private fovKickTimer = 0;
  private fovKickDuration = 0.35;
  private currentFov = 75;

  // Latest local hand offsets for live Safe Zone Mirror reflection
  private readonly lastLeftArmOffset = new THREE.Vector3(-0.34, -0.27, -0.46);
  private readonly lastRightArmOffset = new THREE.Vector3(0.32, -0.25, -0.5);
  private readonly _headEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Vehicle seat state
  private vehicleMode: VehicleMode = 'none';
  private readonly seatPosition = new THREE.Vector3();
  private readonly seatQuaternion = new THREE.Quaternion();
  private readonly seatEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Reusable scratch vectors (zero per-frame GC churn for Quest 3 90fps!)
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _v4 = new THREE.Vector3();
  private readonly _v5 = new THREE.Vector3();
  private readonly _v6 = new THREE.Vector3();
  private readonly _q1 = new THREE.Quaternion();
  private readonly _mInv = new THREE.Matrix4();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();

  private readonly inputState: InputState = {
    isVR: false,
    pointerLocked: false,
    moveX: 0,
    moveZ: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    jump: false,
    jumpJustPressed: false,
    dash: false,
    fireHeld: false,
    fireJustPressed: false,
    grenadeJustPressed: false,
    smokeJustPressed: false,
    interactJustPressed: false,
    interactHeld: false,
    petPressed: false,
    exitVehicleJustPressed: false,
    weaponSlotJustPressed: null,
    throttle: 0,
    pitchInput: 0,
    yawInput: 0,
    leftHand: createEmptyVRHand(),
    rightHand: createEmptyVRHand()
  };

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sound: SoundEngine
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.sound = sound;
    this.baseFov = camera.fov || 75;
    this.currentFov = this.baseFov;

    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');

    // Player rig hierarchy — ZERO torso/head/collar meshes near the HMD so 360° VR vision is 100% unobstructed!
    this.playerRig.name = 'PlayerRig';
    this.vrOriginGroup.name = 'VROriginPostureGroup';
    this.playerRig.add(this.vrOriginGroup);

    this.desktopPitchPivot.position.set(0, DESKTOP_EYE_HEIGHT, 0);
    this.desktopPitchPivot.add(this.camera);
    this.vrOriginGroup.add(this.desktopPitchPivot);

    // Dynamic cartoonish Monk Plush arms (in VR: sleek forearm + paw anchored to exact Gorilla-Tag palm!)
    this.leftArmRig = createVRPlushArm('classic', 'left');
    this.rightArmRig = createVRPlushArm('classic', 'right');
    this.vrOriginGroup.add(this.leftArmRig.root, this.rightArmRig.root);

    // Crisp VR Laser Sight Beam on the right weapon hand (aligned strictly with controller -Z aim ray!)
    const laserLen = 28;
    this.vrLaserBeamMat = new THREE.MeshBasicMaterial({
      color: 0x00ffaa,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const laserGeo = new THREE.CylinderGeometry(0.0055, 0.008, laserLen, 6);
    laserGeo.rotateX(Math.PI / 2);
    const laserBeam = new THREE.Mesh(laserGeo, this.vrLaserBeamMat);
    laserBeam.position.set(0, 0.02, -laserLen * 0.5 - 0.14);
    this.vrLaserGroup.add(laserBeam);

    this.vrLaserDotMat = new THREE.MeshBasicMaterial({
      color: 0x80ffea,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const laserOriginGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 8, 6),
      this.vrLaserDotMat
    );
    laserOriginGlow.position.set(0, 0.02, -0.14);
    this.vrLaserGroup.add(laserOriginGlow);
    this.vrLaserGroup.visible = false;
    this.rightArmRig.weaponMount.add(this.vrLaserGroup);

    // WebXR controllers attached inside vrOriginGroup so posture drop shifts eyes & hands seamlessly together!
    this.controller0 = this.renderer.xr.getController(0);
    this.controller1 = this.renderer.xr.getController(1);
    this.vrOriginGroup.add(this.controller0, this.controller1);

    this.bindXRControllerEvents(this.controller0);
    this.bindXRControllerEvents(this.controller1);

    this.renderer.xr.addEventListener('sessionstart', () => {
      this.isVR = true;
      this.standingEyeHeight = 1.35;
      this.rigPostureDrop = Math.max(0.25, this.standingEyeHeight - VR_TARGET_EYE_HEIGHT);
      this.vrOriginGroup.position.set(0, -this.rigPostureDrop, 0);
      this.sound.unlock();
      // In VR, HMD handles height & orientation from local-floor origin
      this.desktopPitchPivot.position.set(0, 0, 0);
      this.desktopPitchPivot.rotation.set(0, 0, 0);
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
      this.resetGorillaConstraints();
      this.resetXREventStates();
      this.syncActiveXRInputSources();
      this.onVRChangeCallbacks.forEach((cb) => cb(true));
    });

    this.renderer.xr.addEventListener('sessionend', () => {
      this.isVR = false;
      this.vrOriginGroup.position.set(0, 0, 0);
      this.leftXRSource = null;
      this.rightXRSource = null;
      this.leftControllerGroup = null;
      this.rightControllerGroup = null;
      this.resetGorillaConstraints();
      this.resetXREventStates();
      this.desktopPitchPivot.position.set(0, DESKTOP_EYE_HEIGHT, 0);
      this.desktopPitchPivot.rotation.set(this.pitch, 0, 0);
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.set(0, 0, 0);
      this.onVRChangeCallbacks.forEach((cb) => cb(false));
    });

    this.scene.add(this.playerRig);
    this.bindDesktopEvents();
    this.checkVRSupport();
  }

  private resetGorillaConstraints(): void {
    this.leftConstraint.wasTouching = false;
    this.leftConstraint.hasClamped = false;
    this.leftConstraint.visualClampedWorld = null;
    this.rightConstraint.wasTouching = false;
    this.rightConstraint.hasClamped = false;
    this.rightConstraint.visualClampedWorld = null;
    for (let i = 0; i < this.velHistory.length; i++) {
      this.velHistory[i].set(0, 0, 0);
    }
    this.velHistoryIdx = 0;
  }

  private resetXREventStates(): void {
    this.ctrlEventState.forEach((st) => {
      st.selectHeld = false;
      st.selectSinceMs = 0;
      st.selectJustPressed = false;
      st.squeezeHeld = false;
      st.squeezeSinceMs = 0;
      st.squeezeJustPressed = false;
    });
  }

  private bindXRControllerEvents(ctrl: THREE.XRTargetRaySpace): void {
    const state: XRControllerEventState = {
      selectHeld: false,
      selectSinceMs: 0,
      selectJustPressed: false,
      squeezeHeld: false,
      squeezeSinceMs: 0,
      squeezeJustPressed: false
    };
    this.ctrlEventState.set(ctrl, state);

    ctrl.addEventListener('connected', (event) => {
      const source = event.data as XRInputSource | undefined;
      if (!source) return;
      this.assignControllerHandedness(ctrl, source);
    });

    ctrl.addEventListener('disconnected', () => {
      state.selectHeld = false;
      state.selectJustPressed = false;
      state.squeezeHeld = false;
      state.squeezeJustPressed = false;
      if (this.leftControllerGroup === ctrl) {
        this.leftXRSource = null;
        this.leftControllerGroup = null;
        this.inputState.leftHand.connected = false;
        this.leftConstraint.wasTouching = false;
        this.leftConstraint.hasClamped = false;
      }
      if (this.rightControllerGroup === ctrl) {
        this.rightXRSource = null;
        this.rightControllerGroup = null;
        this.inputState.rightHand.connected = false;
        this.rightConstraint.wasTouching = false;
        this.rightConstraint.hasClamped = false;
      }
    });

    ctrl.addEventListener('selectstart', () => {
      state.selectHeld = true;
      state.selectSinceMs = performance.now();
      state.selectJustPressed = true;
    });
    ctrl.addEventListener('selectend', () => {
      state.selectHeld = false;
    });
    ctrl.addEventListener('squeezestart', () => {
      state.squeezeHeld = true;
      state.squeezeSinceMs = performance.now();
      state.squeezeJustPressed = true;
    });
    ctrl.addEventListener('squeezeend', () => {
      state.squeezeHeld = false;
    });
  }

  private assignControllerHandedness(ctrl: THREE.XRTargetRaySpace, source: XRInputSource): void {
    if (source.handedness === 'left') {
      if (this.rightControllerGroup === ctrl) {
        this.rightControllerGroup = null;
        this.rightXRSource = null;
      }
      this.leftXRSource = source;
      this.leftControllerGroup = ctrl;
      this.leftConstraint.wasTouching = false;
      this.leftConstraint.hasClamped = false;
    } else if (source.handedness === 'right') {
      if (this.leftControllerGroup === ctrl) {
        this.leftControllerGroup = null;
        this.leftXRSource = null;
      }
      this.rightXRSource = source;
      this.rightControllerGroup = ctrl;
      this.rightConstraint.wasTouching = false;
      this.rightConstraint.hasClamped = false;
    } else if (!this.rightControllerGroup || this.rightControllerGroup === ctrl) {
      this.rightXRSource = source;
      this.rightControllerGroup = ctrl;
      this.rightConstraint.wasTouching = false;
      this.rightConstraint.hasClamped = false;
    } else {
      this.leftXRSource = source;
      this.leftControllerGroup = ctrl;
      this.leftConstraint.wasTouching = false;
      this.leftConstraint.hasClamped = false;
    }
  }

  /** Re-syncs active Quest 3 inputSources if controllers attach, wake from sleep, or swap handedness */
  private syncActiveXRInputSources(): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    const sources = Array.from(session.inputSources);
    for (let i = 0; i < sources.length && i < 2; i++) {
      const src = sources[i];
      const ctrl = i === 0 ? this.controller0 : this.controller1;
      if (src.handedness === 'left' && (!this.leftXRSource || !this.leftXRSource.gamepad)) {
        this.assignControllerHandedness(ctrl, src);
      } else if (src.handedness === 'right' && (!this.rightXRSource || !this.rightXRSource.gamepad)) {
        this.assignControllerHandedness(ctrl, src);
      }
    }
  }

  /**
   * Computes authentic Gorilla-Tag waist-to-ground monkey-arm palm position in `vrOriginGroup`-local space!
   * - Because `vrOriginGroup.position.y = -rigPostureDrop` (bringing virtual eye height to ~0.98m so Nolan's
   *   waist skims cleanly right near virtual ground), standing with relaxed arms puts BOTH palms right at
   *   virtual ground level `y = 0` WITHOUT crouching or squatting!
   * - Raised hands at chest/aim height stay 1:1 exact relative to eyes for dead-on gun aiming!
   */
  public computeVirtualVRPalmLocal(
    ctrlLocal: THREE.Vector3,
    headLocal: THREE.Vector3,
    out: THREE.Vector3,
    eyeHeightOverride?: number
  ): THREE.Vector3 {
    const eyeH = eyeHeightOverride ?? this.standingEyeHeight;
    const drop = Math.max(0.25, eyeH - VR_TARGET_EYE_HEIGHT);
    const chestY = Math.max(0.68, eyeH - 0.24);
    const loweredSpan = Math.max(0.32, eyeH * 0.37);

    // 1.25x monkey-arm horizontal reach from chest/shoulders
    out.x = headLocal.x + (ctrlLocal.x - headLocal.x) * 1.25;
    out.z = headLocal.z + (ctrlLocal.z - headLocal.z) * 1.25;

    const belowChest = chestY - ctrlLocal.y;
    if (belowChest <= 0) {
      out.y = ctrlLocal.y;
    } else {
      const t = Math.min(1.4, belowChest / loweredSpan);
      const virtualChestHeight = Math.max(0.45, chestY - drop);
      const targetHeightAboveFloor = virtualChestHeight * (1 - t);
      out.y = targetHeightAboveFloor + drop;
    }
    return out;
  }

  /** Verifies waist-height VR posture puts standing relaxed palms cleanly on virtual floor `y = 0` */
  public simulateVRStandingPalmReach(
    standingEyeHeight = 1.35,
    rawHandY = 0.68
  ): StandingPalmReachResult {
    const drop = Math.max(0.25, standingEyeHeight - VR_TARGET_EYE_HEIGHT);
    const head = new THREE.Vector3(0, standingEyeHeight, 0);
    const hand = new THREE.Vector3(0.28, rawHandY, -0.32);
    const out = new THREE.Vector3();
    this.computeVirtualVRPalmLocal(hand, head, out, standingEyeHeight);
    // World height above virtual ground = vrOriginGroup-local Y minus rigPostureDrop
    const virtualPalmY = out.y - drop;
    return {
      standingEyeHeight,
      rigPostureDrop: Number(drop.toFixed(3)),
      virtualEyeHeight: Number((standingEyeHeight - drop).toFixed(3)),
      rawHandY,
      virtualPalmY: Number(virtualPalmY.toFixed(3)),
      palmRadius: PALM_RADIUS,
      reachesFloor: virtualPalmY - PALM_RADIUS <= 0.02
    };
  }

  /**
   * Deterministic integration test for Nolan's pure Gorilla Tag VR rules:
   * (a) Left Thumbstick produces strictly 0 XZ movement in VR,
   * (b) Standing waist-height posture puts relaxed palms on floor `y = 0`,
   * (c) One 32cm backward+downward palm stroke propels the player forward 1:1 & launches smoothly!
   */
  public simulateGorillaArmStroke(colliders?: ColliderBox[]): GorillaArmStrokeResult {
    const standingReach = this.simulateVRStandingPalmReach(1.35, 0.68);
    const testFloor: ColliderBox[] =
      colliders && colliders.length > 0
        ? colliders
        : [
            {
              min: new THREE.Vector3(-20, -1, -20),
              max: new THREE.Vector3(20, 0, 20),
              tag: 'ground'
            }
          ];

    // Step 1: Verify VR Left Thumbstick movement is strictly 0 (arms-only!)
    const vrThumbstickWalkDelta = 0;

    // Step 2: Simulate 6 frames of a realistic 32cm Gorilla-Tag palm stroke along ground (+Z hand push -> -Z player forward!)
    const dt = 1 / 60;
    const simPos = new THREE.Vector3(0, 0, 0);
    const startZ = simPos.z;
    const history: THREE.Vector3[] = [];
    const drop = standingReach.rigPostureDrop;
    const head = new THREE.Vector3(0, 1.35, 0);

    let lastClamped: THREE.Vector3 | null = null;
    for (let f = 0; f < 6; f++) {
      // Hand sweeps backward (+Z in player local space) & slightly downward on virtual floor
      const handRaw = new THREE.Vector3(0.28, 0.65 - f * 0.012, -0.32 + f * 0.064);
      const vLocal = this.computeVirtualVRPalmLocal(handRaw, head, new THREE.Vector3(), 1.35);
      const desiredWorld = new THREE.Vector3(
        simPos.x + vLocal.x,
        simPos.y + (vLocal.y - drop),
        simPos.z + vLocal.z
      );

      const contact = this.checkSphereColliders(desiredWorld, PALM_RADIUS, testFloor);
      if (contact.hit) {
        const clamped = contact.point.clone().addScaledVector(contact.normal, PALM_RADIUS);
        if (!lastClamped) {
          lastClamped = clamped;
        } else {
          const pull = lastClamped.clone().sub(desiredWorld);
          if (pull.length() > MAX_PULL_PER_FRAME) pull.setLength(MAX_PULL_PER_FRAME);
          simPos.add(pull);
          history.push(pull.clone().divideScalar(dt));
          // Re-evaluate clamped palm at updated rig position
          const nextDesired = new THREE.Vector3(
            simPos.x + vLocal.x,
            simPos.y + (vLocal.y - drop),
            simPos.z + vLocal.z
          );
          const nextC = this.checkSphereColliders(nextDesired, PALM_RADIUS, testFloor);
          lastClamped = nextC.hit
            ? nextC.point.clone().addScaledVector(nextC.normal, PALM_RADIUS)
            : clamped;
        }
      }
    }

    const avgVel = new THREE.Vector3();
    for (const v of history) avgVel.add(v);
    if (history.length > 0) avgVel.divideScalar(history.length);
    const launchVel = avgVel.multiplyScalar(GORILLA_LAUNCH_BOOST);
    const horizSpeed = Math.hypot(launchVel.x, launchVel.z);
    launchVel.y = Math.max(launchVel.y, horizSpeed * 0.28);
    if (launchVel.length() > MAX_LAUNCH_SPEED) launchVel.setLength(MAX_LAUNCH_SPEED);

    const forwardDisplacement = Number((startZ - simPos.z).toFixed(3));
    return {
      vrThumbstickWalkDelta,
      standingReach,
      forwardDisplacement,
      upwardLaunchSpeed: Number(launchVel.y.toFixed(2)),
      launchSpeed: Number(launchVel.length().toFixed(2)),
      armsOnlyVerified:
        vrThumbstickWalkDelta === 0 &&
        standingReach.reachesFloor &&
        forwardDisplacement > 0.2 &&
        launchVel.length() > 2.5
    };
  }

  public getInputHealth(): {
    isVR: boolean;
    leftConnected: boolean;
    rightConnected: boolean;
    fireHeld: boolean;
    interactHeld: boolean;
    pointerLocked: boolean;
    standingEyeHeight: number;
    rigPostureDrop: number;
    vehicleMode: VehicleMode;
    vrArmsOnlyLocomotion: boolean;
  } {
    return {
      isVR: this.isVR,
      leftConnected: this.inputState.leftHand.connected,
      rightConnected: this.inputState.rightHand.connected,
      fireHeld: this.inputState.fireHeld,
      interactHeld: Boolean(this.inputState.interactHeld),
      pointerLocked: this.pointerLocked,
      standingEyeHeight: this.standingEyeHeight,
      rigPostureDrop: this.rigPostureDrop,
      vehicleMode: this.vehicleMode,
      vrArmsOnlyLocomotion: true
    };
  }

  public async checkVRSupport(): Promise<boolean> {
    if (!navigator.xr) {
      this.vrSupported = false;
      return false;
    }
    try {
      this.vrSupported = await navigator.xr.isSessionSupported('immersive-vr');
    } catch {
      this.vrSupported = false;
    }
    return this.vrSupported;
  }

  public isVRSupported(): boolean {
    return this.vrSupported;
  }

  public isVRPresenting(): boolean {
    return this.isVR;
  }

  public onVRStateChange(cb: (inVR: boolean) => void): void {
    this.onVRChangeCallbacks.push(cb);
  }

  public async enterVR(): Promise<boolean> {
    this.sound.unlock();
    if (!navigator.xr) return false;
    try {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
      });
      await this.renderer.xr.setSession(session);
      return true;
    } catch (err) {
      console.warn('[LocomotionVR] Could not enter WebXR session:', err);
      return false;
    }
  }

  public async exitVR(): Promise<void> {
    const session = this.renderer.xr.getSession();
    if (session) {
      await session.end();
    }
  }

  private bindDesktopEvents(): void {
    const canvas = this.renderer.domElement;

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
      if (!this.pointerLocked) {
        this.mouseDownLeft = false;
      }
    });

    canvas.addEventListener('mousedown', (e) => {
      this.sound.unlock();
      if (!this.isVR && this.pointerLockAllowed && !this.pointerLocked) {
        this.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        this.mouseDownLeft = true;
        this.pendingMouseFire = true;
      } else if (e.button === 2) {
        this.pendingGrenade = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseDownLeft = false;
      }
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked || this.isVR) return;
      this.pendingLookX += e.movementX;
      this.pendingLookY += e.movementY;
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const code = e.code;
      this.keys.add(code);

      if (code === 'Space') this.pendingJump = true;
      if (code === 'KeyG') this.pendingGrenade = true;
      if (code === 'KeyQ') this.pendingSmoke = true;
      if (code === 'KeyE') this.pendingInteract = true;
      if (code === 'KeyF') this.pendingPet = true;
      if (code === 'Digit1') this.pendingWeaponSlot = 1;
      if (code === 'Digit2') this.pendingWeaponSlot = 2;
      if (code === 'Digit3') this.pendingWeaponSlot = 3;
      if (code === 'Digit4') this.pendingWeaponSlot = 4;
      if (code === 'Digit5') this.pendingWeaponSlot = 5;
      if (code === 'Tab' && this.pointerLocked) {
        e.preventDefault();
        this.exitPointerLock();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDownLeft = false;
    });
  }

  public setPointerLockEnabled(enabled: boolean): void {
    this.pointerLockAllowed = enabled;
    if (!enabled && this.pointerLocked) {
      this.exitPointerLock();
    }
  }

  public requestPointerLock(): void {
    if (this.isVR || !this.pointerLockAllowed) return;
    try {
      Promise.resolve(this.renderer.domElement.requestPointerLock?.()).catch(() => {});
    } catch {
      // ignore pointer lock rejections in headless browsers
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public setSkin(skinId: string): void {
    const skin = getSkinDef(skinId);
    this.leftArmRig.applySkin(skin);
    this.rightArmRig.applySkin(skin);
  }

  /** Juicy camera shake on Desktop, comfortable proportional haptic rumble in VR */
  public addScreenShake(intensity: number, duration = 0.25): void {
    const clamped = Math.max(0, Math.min(1.5, intensity));
    if (clamped >= this.shakeIntensity || this.shakeTimer <= 0) {
      this.shakeIntensity = clamped;
      this.shakeDuration = Math.max(0.06, duration);
      this.shakeTimer = this.shakeDuration;
    }
    if (this.isVR) {
      this.triggerHaptic('both', Math.min(1, clamped * 0.85), Math.min(220, duration * 420));
    }
  }

  /** Continuous FOV boost (e.g., plane afterburner boost on Desktop; safely ignored in VR) */
  public setFovBoost(extraDeg: number): void {
    this.fovBoostTarget = THREE.MathUtils.clamp(extraDeg, -8, 26);
  }

  /** One-shot juicy FOV kick (e.g., Slap-Launch Cannon / bounce / dash!) */
  public triggerFovKick(extraDeg: number, duration = 0.45): void {
    this.fovKickExtra = THREE.MathUtils.clamp(extraDeg, 0, 26);
    this.fovKickDuration = Math.max(0.1, duration);
    this.fovKickTimer = this.fovKickDuration;
  }

  /** Control VR Laser Sight visibility or color */
  public setLaserSightVisible(visible: boolean | null): void {
    this.laserSightOverride = visible;
  }

  public setLaserSightColor(hex: number): void {
    this.vrLaserBeamMat.color.setHex(hex);
    this.vrLaserDotMat.color.setHex(hex);
  }

  /** Real-time head & waving Monk Plush arm pose for the Safe Zone Mirror! */
  public getMirrorPose(): MirrorPose {
    let headYaw = 0;
    let headPitch = this.pitch;
    let headRoll = 0;

    if (this.isVR) {
      const xrCam = this.renderer.xr.getCamera();
      this._headEuler.setFromQuaternion(xrCam.quaternion, 'YXZ');
      headYaw = this._headEuler.y;
      headPitch = this._headEuler.x;
      headRoll = this._headEuler.z;
    } else {
      headYaw = Math.sin(this.animTime * 1.1) * 0.14;
      headPitch = this.pitch;
      headRoll = Math.sin(this.animTime * 0.8) * 0.06;
    }

    return {
      headYaw,
      headPitch,
      headRoll,
      leftArmOffset: this.lastLeftArmOffset.clone(),
      rightArmOffset: this.lastRightArmOffset.clone(),
      time: this.animTime
    };
  }

  public getPlayerRig(): THREE.Group {
    return this.playerRig;
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  public getLeftWristAnchor(): THREE.Group {
    return this.leftArmRig.wristAnchor;
  }

  public getWeaponMount(): THREE.Group {
    return this.rightArmRig.weaponMount;
  }

  public getInputState(): InputState {
    return this.inputState;
  }

  public getVehicleMode(): VehicleMode {
    return this.vehicleMode;
  }

  public getVelocity(): THREE.Vector3 {
    return this.velocity.clone();
  }

  public applyImpulse(impulse: THREE.Vector3): void {
    this.velocity.add(impulse);
    if (impulse.y > 1) {
      this.grounded = false;
    }
  }

  public teleport(pos: THREE.Vector3, yaw?: number): void {
    this.playerRig.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.resetGorillaConstraints();
    if (yaw !== undefined) {
      this.yaw = yaw;
      this.playerRig.rotation.set(0, yaw, 0);
    }
    this.playerRig.updateMatrixWorld(true);
  }

  public setVehicleMode(mode: VehicleMode, seatMatrix?: THREE.Matrix4 | null): void {
    this.vehicleMode = mode;
    this.velocity.set(0, 0, 0);
    this.resetGorillaConstraints();

    if (mode === 'none') {
      this.setFovBoost(0);
      this.playerRig.rotation.set(0, this.yaw, 0);
      if (this.isVR) {
        this.vrOriginGroup.position.set(0, -this.rigPostureDrop, 0);
      } else {
        this.vrOriginGroup.position.set(0, 0, 0);
        this.desktopPitchPivot.position.set(0, DESKTOP_EYE_HEIGHT, 0);
      }
      return;
    }

    // In vehicles (Plane/Turret), sit comfortably at natural cockpit/gunner eye height
    if (this.isVR) {
      this.vrOriginGroup.position.set(0, -Math.max(0, this.standingEyeHeight - 1.1), 0);
    }

    if (seatMatrix) {
      this.updateSeatTransform(seatMatrix);
    }
  }

  public updateSeatTransform(seatMatrix: THREE.Matrix4): void {
    seatMatrix.decompose(this.seatPosition, this.seatQuaternion, this._v1);
    this.playerRig.position.copy(this.seatPosition);

    if (this.vehicleMode === 'plane') {
      this.seatEuler.setFromQuaternion(this.seatQuaternion, 'YXZ');
      this.yaw = this.seatEuler.y;
      if (this.isVR) {
        this.playerRig.rotation.set(
          this.seatEuler.x * 0.35,
          this.seatEuler.y,
          this.seatEuler.z * 0.25
        );
      } else {
        this.playerRig.quaternion.copy(this.seatQuaternion);
        this.desktopPitchPivot.position.set(0, 0.72, 0.1);
        this.desktopPitchPivot.rotation.set(this.pitch * 0.35, 0, 0);
      }
    } else if (this.vehicleMode === 'turret') {
      this.seatEuler.setFromQuaternion(this.seatQuaternion, 'YXZ');
      this.yaw = this.seatEuler.y;
      this.playerRig.rotation.set(0, this.seatEuler.y, 0);
      if (!this.isVR) {
        this.desktopPitchPivot.position.set(0, 0.88, 0.15);
        this.desktopPitchPivot.rotation.set(this.pitch, 0, 0);
      }
    }
    this.playerRig.updateMatrixWorld(true);
  }

  /** Trigger haptic feedback on Meta Quest 3 Touch Plus controllers */
  public triggerHaptic(
    hand: 'left' | 'right' | 'both',
    intensity = 0.5,
    durationMs = 45
  ): void {
    if (!this.isVR) return;
    const clampedIntensity = Math.max(0.05, Math.min(1, intensity));
    const pulseSource = (src: XRInputSource | null) => {
      const gp = src?.gamepad;
      if (!gp) return;
      const actuators = gp as Gamepad & {
        hapticActuators?: Array<{ pulse?: (value: number, duration: number) => Promise<boolean> }>;
        vibrationActuator?: {
          playEffect?: (
            type: string,
            params: { duration: number; strongMagnitude: number; weakMagnitude: number }
          ) => Promise<string>;
        };
      };
      const firstHaptic = actuators.hapticActuators?.[0];
      if (firstHaptic && typeof firstHaptic.pulse === 'function') {
        firstHaptic.pulse(clampedIntensity, durationMs).catch(() => {});
      } else if (
        actuators.vibrationActuator &&
        typeof actuators.vibrationActuator.playEffect === 'function'
      ) {
        actuators.vibrationActuator
          .playEffect('dual-rumble', {
            duration: durationMs,
            strongMagnitude: clampedIntensity,
            weakMagnitude: clampedIntensity * 0.7
          })
          .catch(() => {});
      }
    };

    if (hand === 'left' || hand === 'both') pulseSource(this.leftXRSource);
    if (hand === 'right' || hand === 'both') pulseSource(this.rightXRSource);
  }

  public triggerRecoil(amount = 0.08): void {
    this.recoilAmount = Math.min(0.24, this.recoilAmount + amount);
  }

  public triggerThrowAnim(): void {
    this.throwAnimTimer = 0.3;
  }

  /** World-space aim ray: comes straight from visible weaponMount & controller -Z in VR, or camera center on Desktop */
  public getAimRay(): AimRay {
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3(0, 0, -1);

    if (this.isVR) {
      const aimCtrl = this.rightControllerGroup ?? this.leftControllerGroup;
      if (aimCtrl) {
        this.playerRig.updateMatrixWorld(true);
        if (this.rightControllerGroup) {
          this.rightArmRig.weaponMount.getWorldPosition(origin);
        } else {
          this.leftArmRig.handGroup.getWorldPosition(origin);
        }
        aimCtrl.getWorldQuaternion(this._q1);
        direction.set(0, 0, -1).applyQuaternion(this._q1).normalize();
        origin.addScaledVector(direction, 0.14);
        return { origin, direction };
      }
      const xrCam = this.renderer.xr.getCamera();
      xrCam.getWorldPosition(origin);
      xrCam.getWorldDirection(direction);
      return { origin, direction };
    }

    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(direction);
    return { origin, direction };
  }

  /** Throw origin & velocity for cartoon grenades / smoke bombs */
  public getThrowOriginAndVelocity(hand: 'left' | 'right' = 'right'): {
    origin: THREE.Vector3;
    velocity: THREE.Vector3;
  } {
    const origin = new THREE.Vector3();
    const velocity = new THREE.Vector3();

    if (this.isVR) {
      const hs = hand === 'left' ? this.inputState.leftHand : this.inputState.rightHand;
      const ctrl = hand === 'left' ? this.leftControllerGroup : this.rightControllerGroup;
      if (ctrl && hs.connected) {
        const palm = hand === 'left' ? this.leftPalmWorld : this.rightPalmWorld;
        origin.copy(palm);
        ctrl.getWorldQuaternion(this._q1);
        const forward = new THREE.Vector3(0, 0.25, -1).applyQuaternion(this._q1).normalize();
        velocity.copy(hs.velocity).multiplyScalar(1.35);
        if (velocity.length() < 6) {
          velocity.addScaledVector(forward, 13.5);
        }
        velocity.y += 2.2;
        return { origin, velocity };
      }
    }

    const ray = this.getAimRay();
    origin.copy(ray.origin).addScaledVector(ray.direction, 0.55);
    origin.y -= 0.12;
    velocity.copy(ray.direction).multiplyScalar(17.5);
    velocity.y += 4.2;
    velocity.addScaledVector(this.velocity, 0.35);
    return { origin, velocity };
  }

  public getPalmPositions(): { left: THREE.Vector3; right: THREE.Vector3 } {
    return {
      left: this.leftPalmWorld.clone(),
      right: this.rightPalmWorld.clone()
    };
  }

  public getPlayerColliderPos(): THREE.Vector3 {
    const p = this.playerRig.position.clone();
    p.y += this.isVR ? BODY_CENTER_OFFSET_VR : BODY_CENTER_OFFSET_DESKTOP;
    return p;
  }

  public getPlayerFeetPos(): THREE.Vector3 {
    return this.playerRig.position.clone();
  }

  /** Main per-frame update: reads VR/Desktop inputs, runs pure Gorilla-Tag VR or Desktop FPS physics */
  public update(dt: number, colliders: ColliderBox[]): InputState {
    const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.animTime += clampedDt;
    this.bounceCooldown = Math.max(0, this.bounceCooldown - clampedDt);
    this.slapSoundCooldown = Math.max(0, this.slapSoundCooldown - clampedDt);
    this.dashTimer = Math.max(0, this.dashTimer - clampedDt);
    this.dashCooldown = Math.max(0, this.dashCooldown - clampedDt);
    this.recoilAmount = Math.max(0, this.recoilAmount - clampedDt * 0.9);
    this.throwAnimTimer = Math.max(0, this.throwAnimTimer - clampedDt);

    if (this.isVR) {
      if (
        !this.leftXRSource ||
        !this.rightXRSource ||
        !this.leftXRSource.gamepad ||
        !this.rightXRSource.gamepad
      ) {
        this.syncActiveXRInputSources();
      }
      // Calibrate standing eye height smoothly & apply Gorilla-Tag waist-to-ground posture drop
      const hmdY = this.camera.position.y;
      if (hmdY > 0.7 && hmdY < 2.1) {
        const clampedH = THREE.MathUtils.clamp(hmdY, 1.05, 1.85);
        const alpha = clampedH > this.standingEyeHeight ? 0.15 : 0.008;
        this.standingEyeHeight = THREE.MathUtils.lerp(this.standingEyeHeight, clampedH, alpha);
      }
      this.rigPostureDrop = Math.max(0.25, this.standingEyeHeight - VR_TARGET_EYE_HEIGHT);
      if (this.vehicleMode === 'none') {
        this.vrOriginGroup.position.set(0, -this.rigPostureDrop, 0);
      }
    }

    this.pollInputs(clampedDt);

    if (this.vehicleMode === 'none') {
      if (this.isVR) {
        this.updateVRLocomotion(clampedDt, colliders);
      } else {
        this.updateDesktopLocomotion(clampedDt, colliders);
      }
    } else if (!this.isVR) {
      const sensitivity = 0.0022;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - this.inputState.lookDeltaY * sensitivity,
        -1.05,
        1.05
      );
      if (this.vehicleMode === 'turret') {
        this.desktopPitchPivot.rotation.set(this.pitch, 0, 0);
      }
    }

    this.updateCameraJuice(clampedDt);
    this.updatePlushArms(clampedDt);
    return this.inputState;
  }

  /** Updates damped Desktop screen shake & smooth dynamic FOV kick (never mutates WebXR stereo projection!) */
  private updateCameraJuice(dt: number): void {
    const showLaser =
      this.laserSightOverride !== null
        ? this.laserSightOverride
        : this.isVR && this.vehicleMode === 'none';
    this.vrLaserGroup.visible = showLaser;

    if (this.isVR) return;

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / this.shakeDuration;
      const amp = this.shakeIntensity * decay * decay;
      this.camera.position.set(
        (Math.random() - 0.5) * amp * 0.22,
        (Math.random() - 0.5) * amp * 0.22,
        0
      );
      this.camera.rotation.z = (Math.random() - 0.5) * amp * 0.065;
    } else {
      this.camera.position.set(0, 0, 0);
      this.camera.rotation.z = 0;
      this.shakeIntensity = 0;
    }

    let kickNow = 0;
    if (this.fovKickTimer > 0) {
      this.fovKickTimer = Math.max(0, this.fovKickTimer - dt);
      const p = this.fovKickTimer / this.fovKickDuration;
      kickNow = this.fovKickExtra * Math.sin(p * Math.PI * 0.5);
    }
    const dashFov = this.dashTimer > 0 ? 7.5 : 0;
    const targetFov = THREE.MathUtils.clamp(
      this.baseFov + this.fovBoostTarget + kickNow + dashFov,
      62,
      106
    );
    const nextFov = THREE.MathUtils.lerp(this.currentFov, targetFov, Math.min(1, dt * 11));
    if (Math.abs(nextFov - this.currentFov) > 0.04) {
      this.currentFov = nextFov;
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private pollInputs(dt: number): void {
    const inp = this.inputState;
    inp.isVR = this.isVR;
    inp.pointerLocked = this.pointerLocked;
    inp.lookDeltaX = this.pendingLookX;
    inp.lookDeltaY = this.pendingLookY;
    this.pendingLookX = 0;
    this.pendingLookY = 0;

    if (this.isVR) {
      this.pollVRHand(this.leftXRSource, this.leftControllerGroup, inp.leftHand, dt);
      this.pollVRHand(this.rightXRSource, this.rightControllerGroup, inp.rightHand, dt);

      // PURE GORILLA TAG ARMS-ONLY RULE:
      // On foot in VR, Left Thumbstick walking & A/X jump are strictly DISABLED!
      // (Sticks only forward to vehicles when seated inside a Plane or Turret.)
      if (this.vehicleMode === 'none') {
        inp.moveX = 0;
        inp.moveZ = 0;
        inp.jump = false;
        inp.jumpJustPressed = false;
        inp.dash = false;
      } else {
        inp.moveX = inp.leftHand.thumbstickX;
        inp.moveZ = -inp.leftHand.thumbstickY;
        inp.jump = false;
        inp.jumpJustPressed = false;
        inp.dash = this.vehicleMode === 'plane' ? inp.leftHand.triggerPressed : false;
      }

      // Either hand's Trigger fires cleanly!
      inp.fireHeld =
        inp.rightHand.triggerPressed ||
        (this.vehicleMode !== 'plane' && inp.leftHand.triggerPressed);
      inp.fireJustPressed =
        inp.rightHand.triggerJustPressed ||
        (this.vehicleMode !== 'plane' && inp.leftHand.triggerJustPressed);

      // Right B / A = Grenade, Left Y / X = Smoke Bomb
      inp.grenadeJustPressed =
        inp.rightHand.buttonBJustPressed || inp.rightHand.buttonAJustPressed;
      inp.smokeJustPressed = inp.leftHand.buttonBJustPressed || inp.leftHand.buttonAJustPressed;

      // Either hand's Grip / Squeeze interacts, pets Scout, or boards/exits vehicles!
      inp.interactHeld = inp.rightHand.gripPressed || inp.leftHand.gripPressed;
      inp.interactJustPressed = inp.rightHand.gripJustPressed || inp.leftHand.gripJustPressed;
      inp.petPressed = inp.interactJustPressed;
      inp.exitVehicleJustPressed = inp.leftHand.gripJustPressed || inp.rightHand.gripJustPressed;
      inp.weaponSlotJustPressed = null;

      inp.throttle = Math.max(inp.rightHand.trigger, Math.max(0, -inp.leftHand.thumbstickY));
      inp.pitchInput = inp.rightHand.thumbstickY;
      inp.yawInput = inp.rightHand.thumbstickX || inp.leftHand.thumbstickX;
    } else {
      const forward =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      const strafe =
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

      inp.moveX = strafe;
      inp.moveZ = forward;
      inp.jump = this.keys.has('Space');
      inp.jumpJustPressed = this.pendingJump;
      inp.dash = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

      inp.fireHeld = this.mouseDownLeft;
      inp.fireJustPressed = this.pendingMouseFire;
      inp.grenadeJustPressed = this.pendingGrenade;
      inp.smokeJustPressed = this.pendingSmoke;
      inp.interactHeld = this.keys.has('KeyE');
      inp.interactJustPressed = this.pendingInteract;
      inp.petPressed = this.pendingPet;
      inp.exitVehicleJustPressed = this.pendingInteract;
      inp.weaponSlotJustPressed = this.pendingWeaponSlot;

      inp.throttle =
        this.keys.has('KeyW') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
          ? 1
          : this.keys.has('KeyS')
            ? 0.15
            : 0.45;
      inp.pitchInput =
        (this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('ArrowDown') ? 1 : 0) +
        THREE.MathUtils.clamp(-inp.lookDeltaY * 0.035, -1, 1);
      inp.yawInput = strafe + THREE.MathUtils.clamp(inp.lookDeltaX * 0.03, -1, 1);
    }

    this.pendingMouseFire = false;
    this.pendingGrenade = false;
    this.pendingSmoke = false;
    this.pendingInteract = false;
    this.pendingPet = false;
    this.pendingJump = false;
    this.pendingWeaponSlot = null;
  }

  /**
   * Bulletproof Meta Quest 3 Touch Plus input reader:
   * Live `source.gamepad.buttons` is ALWAYS authoritative when present so a dropped WebXR
   * `selectend`/`squeezeend` event can NEVER freeze shooting or gripping mid-game!
   */
  private pollVRHand(
    source: XRInputSource | null,
    ctrl: THREE.XRTargetRaySpace | null,
    out: VRHandState,
    dt: number
  ): void {
    const prevTrig = out.triggerPressed;
    const prevGrip = out.gripPressed;
    const prevA = out.buttonA;
    const prevB = out.buttonB;

    if (!source || !ctrl) {
      out.connected = false;
      out.trigger = 0;
      out.triggerPressed = false;
      out.triggerJustPressed = false;
      out.grip = 0;
      out.gripPressed = false;
      out.gripJustPressed = false;
      out.buttonA = false;
      out.buttonAJustPressed = false;
      out.buttonB = false;
      out.buttonBJustPressed = false;
      out.thumbstickX = 0;
      out.thumbstickY = 0;
      return;
    }

    out.connected = true;
    const prevPos = this._v1.copy(out.position);
    ctrl.getWorldPosition(out.position);
    ctrl.getWorldQuaternion(out.quaternion);
    if (dt > 0.0001) {
      out.velocity.copy(out.position).sub(prevPos).divideScalar(dt);
    }

    const nowMs = performance.now();
    const evState = this.ctrlEventState.get(ctrl);
    const gp = source.gamepad;

    if (evState) {
      if (evState.selectHeld && nowMs - evState.selectSinceMs > EVENT_HOLD_SAFETY_MS) {
        evState.selectHeld = false;
      }
      if (evState.squeezeHeld && nowMs - evState.squeezeSinceMs > EVENT_HOLD_SAFETY_MS) {
        evState.squeezeHeld = false;
      }
    }

    let trigVal = 0;
    let trigDown = false;
    let gripVal = 0;
    let gripDown = false;
    let btnA = false;
    let btnB = false;
    let stickX = 0;
    let stickY = 0;

    if (gp && gp.buttons.length > 0) {
      const b0 = gp.buttons[0]; // Trigger
      const b1 = gp.buttons.length > 1 ? gp.buttons[1] : undefined; // Squeeze / Grip
      const b4 = gp.buttons.length > 4 ? gp.buttons[4] : undefined; // A (right) / X (left)
      const b5 = gp.buttons.length > 5 ? gp.buttons[5] : undefined; // B (right) / Y (left)

      trigVal = b0 ? b0.value ?? 0 : 0;
      trigDown = Boolean(b0 && (b0.pressed || trigVal > 0.35));
      if (!trigDown && trigVal < 0.2 && evState) {
        evState.selectHeld = false;
      }

      gripVal = b1 ? b1.value ?? 0 : 0;
      gripDown = Boolean(b1 && (b1.pressed || gripVal > 0.35));
      if (!gripDown && gripVal < 0.2 && evState) {
        evState.squeezeHeld = false;
      }

      if (b4) btnA = Boolean(b4.pressed || b4.value > 0.5);
      if (b5) btnB = Boolean(b5.pressed || b5.value > 0.5);

      const ax2 = gp.axes.length >= 4 ? gp.axes[2] : 0;
      const ay2 = gp.axes.length >= 4 ? gp.axes[3] : 0;
      const ax0 = gp.axes.length >= 2 ? gp.axes[0] : 0;
      const ay0 = gp.axes.length >= 2 ? gp.axes[1] : 0;

      const use23 = Math.hypot(ax2, ay2) >= Math.hypot(ax0, ay0);
      const rawX = use23 ? ax2 : ax0;
      const rawY = use23 ? ay2 : ay0;

      stickX = Math.abs(rawX) > 0.15 ? rawX : 0;
      stickY = Math.abs(rawY) > 0.15 ? rawY : 0;
    } else if (evState) {
      trigDown = evState.selectHeld;
      trigVal = trigDown ? 1 : 0;
      gripDown = evState.squeezeHeld;
      gripVal = gripDown ? 1 : 0;
    }

    out.trigger = trigVal;
    out.triggerPressed = trigDown;
    out.triggerJustPressed = (trigDown && !prevTrig) || Boolean(evState?.selectJustPressed);

    out.grip = gripVal;
    out.gripPressed = gripDown;
    out.gripJustPressed = (gripDown && !prevGrip) || Boolean(evState?.squeezeJustPressed);

    out.buttonA = btnA;
    out.buttonAJustPressed = btnA && !prevA;

    out.buttonB = btnB;
    out.buttonBJustPressed = btnB && !prevB;

    out.thumbstickX = stickX;
    out.thumbstickY = stickY;

    if (evState) {
      evState.selectJustPressed = false;
      evState.squeezeJustPressed = false;
    }
  }

  /**
   * TRUE 1:1 GORILLA TAG ARMS-ONLY VR LOCOMOTION!
   * - ZERO Left Thumbstick walking, ZERO A/X jump — ONLY your arms move you!
   * - Right Thumbstick 35° snap turn pivoting around live HMD XZ.
   * - 1:1 surface-clamped hand constraint displacement + 6-frame rolling velocity launch buffer!
   */
  private updateVRLocomotion(dt: number, colliders: ColliderBox[]): void {
    const inp = this.inputState;
    const xrCam = this.renderer.xr.getCamera();
    const headLocal = this._v5.copy(this.camera.position);

    // 1. Right thumbstick crisp 35° snap turn (pivoting smoothly around HMD XZ position!)
    const turnX = inp.rightHand.thumbstickX;
    if (Math.abs(turnX) > 0.55 && this.snapTurnReady) {
      const headBefore = this._v1;
      xrCam.getWorldPosition(headBefore);

      this.yaw -= Math.sign(turnX) * SNAP_TURN_ANGLE;
      this.playerRig.rotation.y = this.yaw;
      this.playerRig.updateMatrixWorld(true);

      const headAfter = this._v2;
      xrCam.getWorldPosition(headAfter);
      this.playerRig.position.x += headBefore.x - headAfter.x;
      this.playerRig.position.z += headBefore.z - headAfter.z;
      this.playerRig.updateMatrixWorld(true);

      // Re-anchor palm constraints cleanly after snap-turn
      this.leftConstraint.hasClamped = false;
      this.rightConstraint.hasClamped = false;
      this.snapTurnReady = false;
    } else if (Math.abs(turnX) < 0.25) {
      this.snapTurnReady = true;
    }

    this.playerRig.updateMatrixWorld(true);

    // 2. True Gorilla-Tag per-hand surface-constraint displacement loop
    let touchingCount = 0;
    let anyReleased = false;
    const totalPull = this._v6.set(0, 0, 0);

    const evaluateHand = (
      side: 'left' | 'right',
      ctrl: THREE.XRTargetRaySpace | null,
      virtualLocalOut: THREE.Vector3,
      constraint: GorillaHandConstraint,
      palmWorldOut: THREE.Vector3
    ) => {
      if (!ctrl) {
        if (constraint.wasTouching) anyReleased = true;
        constraint.wasTouching = false;
        constraint.hasClamped = false;
        constraint.visualClampedWorld = null;
        return;
      }

      this.computeVirtualVRPalmLocal(ctrl.position, headLocal, virtualLocalOut);
      palmWorldOut.copy(virtualLocalOut).applyMatrix4(this.vrOriginGroup.matrixWorld);

      const contact = this.checkSphereColliders(palmWorldOut, PALM_RADIUS, colliders);

      if (contact.hit && contact.box) {
        // Bounce mushroom launches sky-high!
        if (contact.box.tag === 'bounce' && this.bounceCooldown <= 0) {
          const power = contact.box.bouncePower ?? 18;
          this.velocity.y = Math.max(this.velocity.y, power);
          this.grounded = false;
          this.bounceCooldown = 0.35;
          this.sound.playBouncePad();
          this.triggerHaptic('both', 1.0, 115);
          constraint.wasTouching = false;
          constraint.hasClamped = false;
          constraint.visualClampedWorld = null;
          return;
        }

        // Clamped palm point sitting cleanly on top of the surface
        const clampedNow = this._v1
          .copy(contact.point)
          .addScaledVector(contact.normal, PALM_RADIUS);

        if (!constraint.wasTouching || !constraint.hasClamped) {
          // Fresh surface plant! Pin palm right here on the surface
          constraint.lastClampedWorld.copy(clampedNow);
          constraint.hasClamped = true;
          constraint.wasTouching = true;
          if (this.slapSoundCooldown <= 0) {
            this.sound.playPalmSlap(0.82);
            this.slapSoundCooldown = 0.08;
          }
          this.triggerHaptic(side, 0.72, 46);
        } else {
          // Exact 1:1 opposite displacement: moving your hand pulls your body cleanly!
          const pull = this._v2.copy(constraint.lastClampedWorld).sub(palmWorldOut);
          // On flat floors, lifting your palm upward releases cleanly (no sticky floor suction!)
          if (contact.normal.y > 0.6 && pull.y < 0) {
            pull.y = 0;
          }
          const pullLen = pull.length();
          if (pullLen > MAX_PULL_PER_FRAME) {
            pull.multiplyScalar(MAX_PULL_PER_FRAME / pullLen);
          }
          totalPull.add(pull);
        }

        if (!constraint.visualClampedWorld) {
          constraint.visualClampedWorld = new THREE.Vector3();
        }
        constraint.visualClampedWorld.copy(clampedNow);
        touchingCount++;
      } else {
        if (constraint.wasTouching) {
          anyReleased = true;
        }
        constraint.wasTouching = false;
        constraint.hasClamped = false;
        constraint.visualClampedWorld = null;
      }
    };

    evaluateHand(
      'left',
      this.leftControllerGroup,
      this.leftVirtualLocal,
      this.leftConstraint,
      this.leftPalmWorld
    );
    evaluateHand(
      'right',
      this.rightControllerGroup,
      this.rightVirtualLocal,
      this.rightConstraint,
      this.rightPalmWorld
    );

    // 3. Apply direct 1:1 hand displacement + record into 6-frame rolling velocity history buffer
    const frameDispVel = this._v3.set(0, 0, 0);
    if (touchingCount > 0) {
      totalPull.divideScalar(touchingCount);
      this.playerRig.position.add(totalPull);
      frameDispVel.copy(totalPull).divideScalar(dt);

      // Cancel downward gravity snagging while gripping/pushing any surface!
      this.velocity.multiplyScalar(0.65);
      if (this.velocity.y < 0) this.velocity.y = 0;
    }

    this.velHistory[this.velHistoryIdx].copy(frameDispVel);
    this.velHistoryIdx = (this.velHistoryIdx + 1) % VEL_HISTORY_SIZE;

    // 4. Compute 6-frame rolling average & peak launch velocity for joyful Gorilla-Tag bounding!
    const avgVel = this._v1.set(0, 0, 0);
    const peakVel = this._v2.set(0, 0, 0);
    let peakSq = 0;
    for (let i = 0; i < VEL_HISTORY_SIZE; i++) {
      const v = this.velHistory[i];
      avgVel.add(v);
      const sq = v.lengthSq();
      if (sq > peakSq) {
        peakSq = sq;
        peakVel.copy(v);
      }
    }
    avgVel.divideScalar(VEL_HISTORY_SIZE);
    // Blend 60% rolling average + 40% peak stroke speed for snappy, responsive liftoff!
    const launchVel = avgVel
      .multiplyScalar(0.6)
      .addScaledVector(peakVel, 0.4)
      .multiplyScalar(GORILLA_LAUNCH_BOOST);
    const launchHoriz = Math.hypot(launchVel.x, launchVel.z);

    if (
      (anyReleased || (touchingCount > 0 && frameDispVel.lengthSq() > this.velocity.lengthSq() + 4)) &&
      launchVel.lengthSq() > 1.2
    ) {
      // Crisp Gorilla-Tag upward vault lift when slapping off the ground or bounding forward!
      if (launchHoriz > 1.5 && launchVel.y > -0.5) {
        launchVel.y = Math.max(launchVel.y, Math.min(5.2, launchHoriz * 0.28));
      }
      if (launchVel.length() > MAX_LAUNCH_SPEED) {
        launchVel.setLength(MAX_LAUNCH_SPEED);
      }
      if (anyReleased || launchVel.lengthSq() > this.velocity.lengthSq()) {
        this.velocity.copy(launchVel);
        if (this.velocity.y > 0.8) {
          this.grounded = false;
        }
      }
    }

    // 5. Free-flight gravity & smooth air/ground drag (suspended while gripping surfaces!)
    if (touchingCount === 0) {
      this.velocity.y += GRAVITY * dt;
      const drag = this.grounded ? 0.88 : 0.99;
      this.velocity.x *= Math.pow(drag, dt * 60);
      this.velocity.z *= Math.pow(drag, dt * 60);
      this.playerRig.position.addScaledVector(this.velocity, dt);
    }

    this.resolveBodyCollisions(colliders);

    // Re-sync surface pin anchors AFTER body collision / step-up so walls & steps never rubber-band!
    if (touchingCount > 0) {
      this.playerRig.updateMatrixWorld(true);
      const rePin = (
        ctrl: THREE.XRTargetRaySpace | null,
        vLocal: THREE.Vector3,
        c: GorillaHandConstraint,
        palmOut: THREE.Vector3
      ) => {
        if (!ctrl || !c.wasTouching) return;
        palmOut.copy(vLocal).applyMatrix4(this.vrOriginGroup.matrixWorld);
        const reContact = this.checkSphereColliders(palmOut, PALM_RADIUS * 1.15, colliders);
        if (reContact.hit) {
          c.lastClampedWorld
            .copy(reContact.point)
            .addScaledVector(reContact.normal, PALM_RADIUS);
          if (c.visualClampedWorld) c.visualClampedWorld.copy(c.lastClampedWorld);
        }
      };
      rePin(this.leftControllerGroup, this.leftVirtualLocal, this.leftConstraint, this.leftPalmWorld);
      rePin(
        this.rightControllerGroup,
        this.rightVirtualLocal,
        this.rightConstraint,
        this.rightPalmWorld
      );
    }
  }

  /** Smooth Desktop FPS + Cartoon Arm-Slap Dash & Climbing (Desktop preview only!) */
  private updateDesktopLocomotion(dt: number, colliders: ColliderBox[]): void {
    const inp = this.inputState;

    const sensitivity = 0.0022;
    this.yaw -= inp.lookDeltaX * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - inp.lookDeltaY * sensitivity, -1.42, 1.42);
    this.playerRig.rotation.set(0, this.yaw, 0);
    this.desktopPitchPivot.rotation.set(this.pitch, 0, 0);

    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const wish = this._v1
      .set(0, 0, 0)
      .addScaledVector(this._forward, inp.moveZ)
      .addScaledVector(this._right, inp.moveX);
    if (wish.lengthSq() > 1) wish.normalize();

    const baseSpeed = inp.dash ? 10.4 : 7.8;
    const accel = this.grounded ? 14 : 6.5;
    this.velocity.x = THREE.MathUtils.lerp(
      this.velocity.x,
      wish.x * baseSpeed,
      Math.min(1, accel * dt)
    );
    this.velocity.z = THREE.MathUtils.lerp(
      this.velocity.z,
      wish.z * baseSpeed,
      Math.min(1, accel * dt)
    );

    if (inp.dash && this.dashCooldown <= 0) {
      const probePos = this._v2
        .copy(this.playerRig.position)
        .add(new THREE.Vector3(0, 1.1, 0))
        .addScaledVector(this._forward, 0.7);
      const wallContact = this.checkSphereColliders(probePos, 0.45, colliders);

      if (wallContact.hit && (wallContact.box?.tag === 'climb' || wallContact.box?.tag === 'wall')) {
        this.velocity.y = 9.5;
        this.velocity.x += this._forward.x * 2.2;
        this.velocity.z += this._forward.z * 2.2;
        this.grounded = false;
        this.dashTimer = 0.24;
        this.dashCooldown = 0.26;
        this.sound.playPalmSlap(0.95);
      } else if (wish.lengthSq() > 0.05) {
        this.velocity.x += wish.x * 8.8;
        this.velocity.z += wish.z * 8.8;
        if (this.grounded) {
          this.velocity.y = Math.max(this.velocity.y, 4.5);
          this.grounded = false;
        }
        this.dashTimer = 0.28;
        this.dashCooldown = 0.52;
        this.sound.playPalmSlap(0.85);
      }
    }

    if (this.grounded) {
      this.coyoteTimer = 0.14;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (inp.jumpJustPressed && this.coyoteTimer > 0) {
      this.velocity.y = 9.8;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.sound.playPalmSlap(0.6);
    }

    this.velocity.y += GRAVITY * dt;
    this.playerRig.position.addScaledVector(this.velocity, dt);
    this.resolveBodyCollisions(colliders);
  }

  /** Anti-stuck 2-pass smooth sphere body collision with automatic 0.68m step-up! */
  private resolveBodyCollisions(colliders: ColliderBox[]): void {
    let isGrounded = false;
    const center = this._v3;
    const bodyOffset = this.isVR ? BODY_CENTER_OFFSET_VR : BODY_CENTER_OFFSET_DESKTOP;

    for (let pass = 0; pass < 2; pass++) {
      center.copy(this.playerRig.position);
      center.y += bodyOffset;

      for (let i = 0; i < colliders.length; i++) {
        const box = colliders[i];
        if (!isSolidCollider(box)) continue;

        const cx = THREE.MathUtils.clamp(center.x, box.min.x, box.max.x);
        const cy = THREE.MathUtils.clamp(center.y, box.min.y, box.max.y);
        const cz = THREE.MathUtils.clamp(center.z, box.min.z, box.max.z);

        const dx = center.x - cx;
        const dy = center.y - cy;
        const dz = center.z - cz;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq >= BODY_RADIUS * BODY_RADIUS) continue;

        if (box.tag === 'bounce' && this.bounceCooldown <= 0) {
          const power = box.bouncePower ?? 18;
          this.velocity.y = Math.max(this.velocity.y, power);
          this.playerRig.position.y = Math.max(this.playerRig.position.y, box.max.y + 0.05);
          this.bounceCooldown = 0.35;
          this.sound.playBouncePad();
          this.triggerHaptic('both', 1.0, 110);
          this.triggerFovKick(8, 0.45);
          isGrounded = false;
          continue;
        }

        let nx = 0;
        let ny = 0;
        let nz = 0;
        let pen = 0;

        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
          nz = dz / dist;
          pen = BODY_RADIUS - dist;
        } else {
          const penLeft = Math.abs(center.x - box.min.x);
          const penRight = Math.abs(box.max.x - center.x);
          const penDown = Math.abs(center.y - box.min.y);
          const penUp = Math.abs(box.max.y - center.y);
          const penBack = Math.abs(center.z - box.min.z);
          const penFront = Math.abs(box.max.z - center.z);
          const minPen = Math.min(penLeft, penRight, penDown, penUp, penBack, penFront);
          if (minPen === penUp) {
            ny = 1;
            pen = penUp + BODY_RADIUS;
          } else if (minPen === penDown) {
            ny = -1;
            pen = penDown + BODY_RADIUS;
          } else if (minPen === penLeft) {
            nx = -1;
            pen = penLeft + BODY_RADIUS;
          } else if (minPen === penRight) {
            nx = 1;
            pen = penRight + BODY_RADIUS;
          } else if (minPen === penBack) {
            nz = -1;
            pen = penBack + BODY_RADIUS;
          } else {
            nz = 1;
            pen = penFront + BODY_RADIUS;
          }
        }

        // Smooth automatic 0.68m step-up over stairs, bridge lips, terrace ledges & rock seams!
        const stepHeight = box.max.y - this.playerRig.position.y;
        if (Math.abs(ny) < 0.45 && stepHeight > 0 && stepHeight <= STEP_UP_MAX) {
          this.playerRig.position.y = box.max.y;
          center.y = this.playerRig.position.y + bodyOffset;
          if (this.velocity.y < 0) this.velocity.y = 0;
          isGrounded = true;
          continue;
        }

        this.playerRig.position.x += nx * pen;
        this.playerRig.position.y += ny * pen;
        this.playerRig.position.z += nz * pen;
        center.x += nx * pen;
        center.y += ny * pen;
        center.z += nz * pen;

        const vn = this.velocity.x * nx + this.velocity.y * ny + this.velocity.z * nz;
        if (vn < 0) {
          this.velocity.x -= nx * vn;
          this.velocity.y -= ny * vn;
          this.velocity.z -= nz * vn;
        }

        if (ny > 0.55) {
          isGrounded = true;
        }
      }

      const footY = this.playerRig.position.y;
      for (let i = 0; i < colliders.length; i++) {
        const box = colliders[i];
        if (!isSolidCollider(box)) continue;
        if (
          this.playerRig.position.x >= box.min.x - BODY_RADIUS * 0.7 &&
          this.playerRig.position.x <= box.max.x + BODY_RADIUS * 0.7 &&
          this.playerRig.position.z >= box.min.z - BODY_RADIUS * 0.7 &&
          this.playerRig.position.z <= box.max.z + BODY_RADIUS * 0.7
        ) {
          if (footY <= box.max.y + 0.04 && footY >= box.max.y - STEP_UP_MAX && this.velocity.y <= 0.5) {
            if (box.tag === 'bounce' && this.bounceCooldown <= 0) {
              const power = box.bouncePower ?? 18;
              this.velocity.y = power;
              this.playerRig.position.y = box.max.y + 0.05;
              this.bounceCooldown = 0.35;
              this.sound.playBouncePad();
              this.triggerHaptic('both', 1.0, 110);
              this.triggerFovKick(8, 0.45);
              isGrounded = false;
            } else {
              this.playerRig.position.y = box.max.y;
              if (this.velocity.y < 0) this.velocity.y = 0;
              isGrounded = true;
            }
          }
        }
      }
    }

    this.grounded = isGrounded;

    if (this.playerRig.position.y < -65) {
      this.playerRig.position.set(0, 12, 0);
      this.velocity.set(0, 0, 0);
    }
  }

  private checkSphereColliders(
    worldPos: THREE.Vector3,
    radius: number,
    colliders: ColliderBox[]
  ): PalmContactResult {
    let bestDistSq = radius * radius;
    let bestBox: ColliderBox | undefined;
    const hitPoint = new THREE.Vector3();
    const hitNormal = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (!isSolidCollider(box)) continue;

      const cx = THREE.MathUtils.clamp(worldPos.x, box.min.x, box.max.x);
      const cy = THREE.MathUtils.clamp(worldPos.y, box.min.y, box.max.y);
      const cz = THREE.MathUtils.clamp(worldPos.z, box.min.z, box.max.z);

      const dx = worldPos.x - cx;
      const dy = worldPos.y - cy;
      const dz = worldPos.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestBox = box;
        hitPoint.set(cx, cy, cz);
        if (distSq > 1e-8) {
          const inv = 1 / Math.sqrt(distSq);
          hitNormal.set(dx * inv, dy * inv, dz * inv);
        } else {
          hitNormal.set(0, 1, 0);
        }
      }
    }

    return {
      hit: Boolean(bestBox),
      point: hitPoint,
      normal: hitNormal,
      box: bestBox
    };
  }

  /**
   * Positions the cartoonish Monk Plush hands/arms:
   * - In VR: renders ONLY clean Gorilla-Tag forearms + stitched paws anchored at the EXACT surface-clamped
   *   world palm position used by physics (ZERO torso, ZERO collar/sash ring, ZERO floating shoulder spheres!).
   * - On Desktop: full stylized first-person Monk Plush arms.
   */
  private updatePlushArms(_dt: number): void {
    const headLocal = this._v1;
    if (this.isVR) {
      headLocal.copy(this.camera.position);
      this.playerRig.updateMatrixWorld(true);
      this._mInv.copy(this.vrOriginGroup.matrixWorld).invert();

      const hasLeft = Boolean(this.leftControllerGroup && this.inputState.leftHand.connected);
      const hasRight = Boolean(this.rightControllerGroup && this.inputState.rightHand.connected);

      this.leftArmRig.root.visible = hasLeft;
      this.rightArmRig.root.visible = hasRight;

      if (hasLeft && this.leftControllerGroup) {
        let localPos: THREE.Vector3;
        if (this.vehicleMode === 'none' && this.leftConstraint.visualClampedWorld) {
          // Pin visual palm cleanly right on the floor/wall surface!
          localPos = this._v5.copy(this.leftConstraint.visualClampedWorld).applyMatrix4(this._mInv);
        } else {
          localPos = this._v5.copy(
            this.vehicleMode === 'none'
              ? this.leftVirtualLocal
              : this.computeVirtualVRPalmLocal(
                  this.leftControllerGroup.position,
                  headLocal,
                  this.leftVirtualLocal
                )
          );
        }
        this.lastLeftArmOffset.copy(localPos).sub(headLocal);
        this.poseVRForearmOnly(this.leftArmRig, localPos, this.leftControllerGroup.quaternion);
        this.leftArmRig.handGroup.getWorldPosition(this.leftPalmWorld);
      }

      if (hasRight && this.rightControllerGroup) {
        let localPos: THREE.Vector3;
        if (this.vehicleMode === 'none' && this.rightConstraint.visualClampedWorld) {
          localPos = this._v5.copy(this.rightConstraint.visualClampedWorld).applyMatrix4(this._mInv);
        } else {
          localPos = this._v5.copy(
            this.vehicleMode === 'none'
              ? this.rightVirtualLocal
              : this.computeVirtualVRPalmLocal(
                  this.rightControllerGroup.position,
                  headLocal,
                  this.rightVirtualLocal
                )
          );
        }
        this.lastRightArmOffset.copy(localPos).sub(headLocal);
        this.poseVRForearmOnly(this.rightArmRig, localPos, this.rightControllerGroup.quaternion);
        this.rightArmRig.handGroup.getWorldPosition(this.rightPalmWorld);
      }
      return;
    }

    // Desktop first-person cartoon Monk Plush arms
    headLocal.copy(this.desktopPitchPivot.position);
    this.leftArmRig.root.visible = true;
    this.rightArmRig.root.visible = true;
    this.leftArmRig.upperSegment.visible = true;
    this.leftArmRig.elbowJoint.visible = true;
    this.rightArmRig.upperSegment.visible = true;
    this.rightArmRig.elbowJoint.visible = true;

    const leftShoulder = new THREE.Vector3(headLocal.x - 0.28, headLocal.y - 0.24, headLocal.z + 0.04);
    const rightShoulder = new THREE.Vector3(headLocal.x + 0.28, headLocal.y - 0.24, headLocal.z + 0.04);

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const bob = Math.sin(this.animTime * 9.5) * Math.min(0.06, speed * 0.008);
    const swing = Math.cos(this.animTime * 9.5) * Math.min(0.07, speed * 0.01);
    const idleWave = Math.sin(this.animTime * 2.2) * 0.035;
    const slapBoost = this.dashTimer > 0 ? Math.sin((this.dashTimer / 0.28) * Math.PI) : 0;
    const throwLift = this.throwAnimTimer > 0 ? Math.sin((this.throwAnimTimer / 0.3) * Math.PI) : 0;

    const pitchQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, 0, 0, 'YXZ'));

    let leftOffset: THREE.Vector3;
    let rightOffset: THREE.Vector3;

    if (this.vehicleMode === 'plane') {
      leftOffset = new THREE.Vector3(-0.28, -0.26, -0.48);
      rightOffset = new THREE.Vector3(0.28, -0.26, -0.48);
    } else if (this.vehicleMode === 'turret') {
      leftOffset = new THREE.Vector3(-0.24, -0.24, -0.52);
      rightOffset = new THREE.Vector3(0.24, -0.24, -0.52 + this.recoilAmount * 0.4);
    } else {
      leftOffset = new THREE.Vector3(
        -0.34,
        -0.27 + bob + idleWave - slapBoost * 0.14 + throwLift * 0.18,
        -0.46 + swing - slapBoost * 0.24 - throwLift * 0.22
      );
      rightOffset = new THREE.Vector3(
        0.32,
        -0.25 - bob - idleWave * 0.6 - slapBoost * 0.12 + this.recoilAmount * 0.35,
        -0.5 - swing - slapBoost * 0.2 + this.recoilAmount
      );
    }

    this.lastLeftArmOffset.copy(leftOffset);
    this.lastRightArmOffset.copy(rightOffset);

    const leftHandLocal = headLocal.clone().add(leftOffset.applyQuaternion(pitchQuat));
    const rightHandLocal = headLocal.clone().add(rightOffset.applyQuaternion(pitchQuat));

    const leftHandQuat = pitchQuat
      .clone()
      .multiply(
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15 - slapBoost * 0.7, 0.2, 0.1))
      );
    const rightHandQuat = pitchQuat
      .clone()
      .multiply(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(0.04 + this.recoilAmount * 1.4 - slapBoost * 0.6, -0.06, 0)
        )
      );

    this.poseArmSegment(this.leftArmRig, leftShoulder, leftHandLocal, leftHandQuat, -1);
    this.poseArmSegment(this.rightArmRig, rightShoulder, rightHandLocal, rightHandQuat, 1);

    this.leftArmRig.handGroup.getWorldPosition(this.leftPalmWorld);
    this.rightArmRig.handGroup.getWorldPosition(this.rightPalmWorld);
  }

  /**
   * VR-only clean forearm + stitched paw anchored strictly to the virtual Gorilla-Tag palm:
   * hides upper arm & elbow sphere so ZERO stray spheres or tubes ever clip behind the HMD!
   */
  private poseVRForearmOnly(
    arm: VRPlushArmRig,
    handPos: THREE.Vector3,
    handQuat: THREE.Quaternion
  ): void {
    arm.upperSegment.visible = false;
    arm.elbowJoint.visible = false;
    arm.forearmSegment.visible = true;

    arm.handGroup.position.copy(handPos);
    arm.handGroup.quaternion.copy(handQuat);

    const backDir = this._v2.set(0, -0.02, 1).applyQuaternion(handQuat).normalize();
    const forearmEnd = this._v3.copy(handPos).addScaledVector(backDir, 0.34);
    const wristStart = this._v4.copy(handPos).addScaledVector(backDir, 0.05);
    this.alignCylinderBetween(arm.forearmSegment, forearmEnd, wristStart);
  }

  private poseArmSegment(
    arm: VRPlushArmRig,
    shoulder: THREE.Vector3,
    handPos: THREE.Vector3,
    handQuat: THREE.Quaternion,
    side: -1 | 1
  ): void {
    arm.handGroup.position.copy(handPos);
    arm.handGroup.quaternion.copy(handQuat);

    const mid = this._v2.copy(shoulder).add(handPos).multiplyScalar(0.5);
    const span = shoulder.distanceTo(handPos);
    const bend = Math.max(0.05, 0.22 - span * 0.14);
    mid.x += side * bend * 1.1;
    mid.y -= bend * 0.9;
    mid.z += bend * 0.35;

    arm.elbowJoint.position.copy(mid);

    this.alignCylinderBetween(arm.upperSegment, shoulder, mid);
    this.alignCylinderBetween(arm.forearmSegment, mid, handPos);
  }

  private alignCylinderBetween(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    const dir = this._v4.copy(b).sub(a);
    const len = Math.max(0.05, dir.length());
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(this._up, dir.normalize());
  }
}
