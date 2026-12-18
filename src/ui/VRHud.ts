import * as THREE from 'three';
import type { HudSnapshot } from '../types';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export class VRHud {
  public readonly wristGroup = new THREE.Group();
  public readonly bannerGroup = new THREE.Group();
  public readonly vrInteractGroup = new THREE.Group();

  private wristCanvas: HTMLCanvasElement;
  private wristCtx: CanvasRenderingContext2D;
  private wristTex: THREE.CanvasTexture;
  private lastWristKey = '';
  private wristRedrawCooldown = 0;

  private bannerCanvas: HTMLCanvasElement;
  private bannerCtx: CanvasRenderingContext2D;
  private bannerTex: THREE.CanvasTexture;
  private bannerMat: THREE.MeshBasicMaterial;
  private bannerTimer = 0;
  private bannerDuration = 3.2;

  private promptCanvas: HTMLCanvasElement;
  private promptCtx: CanvasRenderingContext2D;
  private promptTex: THREE.CanvasTexture;
  private lastPromptLabel = '';
  private comboCount = 0;

  private tempForward = new THREE.Vector3();
  private tempTargetPos = new THREE.Vector3();
  private tempUp = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    this.wristGroup.name = 'VRHud_Wrist';
    this.bannerGroup.name = 'VRHud_Banner';
    this.vrInteractGroup.name = 'VRHud_Prompt';

    // --- 1. Diegetic Wrist Display ---
    this.wristCanvas = document.createElement('canvas');
    this.wristCanvas.width = 512;
    this.wristCanvas.height = 320;
    this.wristCtx = this.wristCanvas.getContext('2d')!;
    this.wristTex = new THREE.CanvasTexture(this.wristCanvas);
    this.wristTex.colorSpace = THREE.SRGBColorSpace;
    this.wristTex.minFilter = THREE.LinearFilter;

    // Compact, sleek diegetic wrist tablet (flush on left wrist, ZERO protruding rings!)
    const bezelGeo = new THREE.BoxGeometry(0.138, 0.086, 0.01);
    const bezelMat = new THREE.MeshLambertMaterial({
      color: 0x1e293b,
      emissive: 0x0b2540
    });
    const bezel = new THREE.Mesh(bezelGeo, bezelMat);
    this.wristGroup.add(bezel);

    // Glowing trim frame
    const rimGeo = new THREE.PlaneGeometry(0.132, 0.08);
    const rimMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.z = 0.0055;
    this.wristGroup.add(rim);

    // Screen plane
    const screenGeo = new THREE.PlaneGeometry(0.125, 0.074);
    const screenMat = new THREE.MeshBasicMaterial({
      map: this.wristTex,
      transparent: false
    });
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.z = 0.0062;
    this.wristGroup.add(screen);

    // Angled comfortably toward eyes when you glance down at your left wrist
    this.wristGroup.position.set(0.0, 0.048, 0.02);
    this.wristGroup.rotation.set(-0.72, 0.1, 0);
    this.wristGroup.visible = false;

    // --- 2. Floating World-Space Announcement Banner (compact, above eye level!) ---
    this.bannerCanvas = document.createElement('canvas');
    this.bannerCanvas.width = 1024;
    this.bannerCanvas.height = 256;
    this.bannerCtx = this.bannerCanvas.getContext('2d')!;
    this.bannerTex = new THREE.CanvasTexture(this.bannerCanvas);
    this.bannerTex.colorSpace = THREE.SRGBColorSpace;
    this.bannerTex.minFilter = THREE.LinearFilter;

    const bannerGeo = new THREE.PlaneGeometry(1.06, 0.25);
    this.bannerMat = new THREE.MeshBasicMaterial({
      map: this.bannerTex,
      transparent: true,
      opacity: 0.88,
      depthTest: false,
      depthWrite: false
    });
    const bannerMesh = new THREE.Mesh(bannerGeo, this.bannerMat);
    bannerMesh.renderOrder = 999;
    this.bannerGroup.add(bannerMesh);
    this.bannerGroup.visible = false;
    scene.add(this.bannerGroup);

    // --- 3. VR Interactable Floating Pill ---
    this.promptCanvas = document.createElement('canvas');
    this.promptCanvas.width = 512;
    this.promptCanvas.height = 112;
    this.promptCtx = this.promptCanvas.getContext('2d')!;
    this.promptTex = new THREE.CanvasTexture(this.promptCanvas);
    this.promptTex.colorSpace = THREE.SRGBColorSpace;
    this.promptTex.minFilter = THREE.LinearFilter;

    const promptGeo = new THREE.PlaneGeometry(0.84, 0.18);
    const promptMat = new THREE.MeshBasicMaterial({
      map: this.promptTex,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false
    });
    const promptMesh = new THREE.Mesh(promptGeo, promptMat);
    promptMesh.renderOrder = 998;
    this.vrInteractGroup.add(promptMesh);
    this.vrInteractGroup.visible = false;
    scene.add(this.vrInteractGroup);
  }

  public attachToWrist(parent: THREE.Object3D): void {
    parent.add(this.wristGroup);
    this.wristGroup.position.set(0.0, 0.048, 0.02);
    this.wristGroup.rotation.set(-0.75, 0.1, 0.04);
  }

  public setCombo(count: number): void {
    this.comboCount = Math.max(0, Math.floor(count));
  }

  public showBanner(
    title: string,
    subtitle = '',
    accentHex = '#ffca28',
    duration = 2.4
  ): void {
    const cappedDuration = Math.min(2.6, Math.max(1.4, duration));
    this.bannerDuration = cappedDuration;
    this.bannerTimer = cappedDuration;
    this.bannerGroup.visible = true;
    this.drawBanner(title, subtitle, accentHex);
  }

  private drawBanner(title: string, subtitle: string, accentHex: string): void {
    const ctx = this.bannerCtx;
    const w = this.bannerCanvas.width;
    const h = this.bannerCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Cartoonish pill backdrop with thick border
    drawRoundedRect(ctx, 24, 24, w - 48, h - 48, 36);
    const grad = ctx.createLinearGradient(0, 24, 0, h - 24);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.94)');
    grad.addColorStop(1, 'rgba(30, 41, 59, 0.94)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 10;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    // Inner white sheen
    drawRoundedRect(ctx, 36, 34, w - 72, 26, 13);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();

    // Title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 58px "Fredoka", "Nunito", system-ui, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#0f172a';
    const titleY = subtitle ? h * 0.43 : h * 0.52;
    ctx.strokeText(title, w / 2, titleY, w - 110);
    ctx.fillStyle = accentHex;
    ctx.fillText(title, w / 2, titleY, w - 110);

    if (subtitle) {
      ctx.font = '700 30px "Fredoka", "Nunito", system-ui, sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(subtitle, w / 2, h * 0.72, w - 120);
    }

    this.bannerTex.needsUpdate = true;
  }

  private drawPrompt(label: string, isPortal = false): void {
    const ctx = this.promptCtx;
    const w = this.promptCanvas.width;
    const h = this.promptCanvas.height;
    ctx.clearRect(0, 0, w, h);

    drawRoundedRect(ctx, 12, 12, w - 24, h - 24, 28);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = isPortal ? '#ea80fc' : '#00e5ff';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 28px "Fredoka", "Nunito", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    const prefix = isPortal ? 'WALK IN: ' : 'SLAP / GRIP: ';
    ctx.fillText(`${prefix}${label}`, w / 2, h / 2, w - 56);
    this.promptTex.needsUpdate = true;
  }

  private drawWrist(snap: HudSnapshot): void {
    const ctx = this.wristCtx;
    const w = this.wristCanvas.width;
    const h = this.wristCanvas.height;

    // Background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Header strip
    const headerGrad = ctx.createLinearGradient(0, 0, w, 0);
    headerGrad.addColorStop(0, '#1e3a8a');
    headerGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = headerGrad;
    ctx.fillRect(0, 0, w, 54);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '900 24px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffeb3b';
    ctx.fillText(`LV ${snap.level}/100`, 18, 28);

    if (this.comboCount >= 2) {
      ctx.textAlign = 'center';
      ctx.font = '900 22px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = this.comboCount >= 5 ? '#76ff03' : '#ffab40';
      ctx.fillText(`🔥 x${this.comboCount} STREAK!`, w / 2, 28);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#7ef9ff';
    ctx.fillText(`💎 ${snap.crystals}`, w - 18, 28);

    // HP Bar
    const hpPct = Math.max(0, Math.min(1, snap.hp / Math.max(1, snap.maxHp)));
    drawRoundedRect(ctx, 18, 68, w - 36, 36, 12);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    if (hpPct > 0) {
      drawRoundedRect(ctx, 22, 72, (w - 44) * hpPct, 28, 9);
      ctx.fillStyle = hpPct > 0.5 ? '#00e676' : hpPct > 0.25 ? '#ffca28' : '#ff5252';
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.font = '800 20px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`HP ${Math.ceil(snap.hp)} / ${snap.maxHp}`, w / 2, 87);

    // Active Weapon & Ammo
    drawRoundedRect(ctx, 18, 118, w - 36, 98, 16);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = snap.hasGatlingBonus ? '#ffd54f' : '#38bdf8';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '800 24px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(snap.weaponName, 32, 146, w - 160);

    ctx.textAlign = 'right';
    ctx.font = '800 22px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffeb3b';
    ctx.fillText(`${snap.ammoInMag}/${snap.magSize} | ${snap.shells}`, w - 32, 146);

    // 3-Copy Upgrade Badges
    ctx.textAlign = 'left';
    ctx.font = '700 17px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('UPGRADE COPIES:', 32, 188);

    for (let i = 0; i < 3; i++) {
      const active = i < snap.upgradedGunCopies;
      const bx = 205 + i * 54;
      const by = 171;
      drawRoundedRect(ctx, bx, by, 44, 32, 8);
      ctx.fillStyle = active
        ? snap.killsWithCurrentCopy > 0
          ? '#00e676'
          : '#ffca28'
        : '#1e293b';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = active ? '#ffffff' : '#475569';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '800 18px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = active ? '#0f172a' : '#64748b';
      ctx.fillText(active ? '★' : '·', bx + 22, by + 17);
    }

    if (snap.upgradedGunCopies > 0 && snap.killsWithCurrentCopy === 0) {
      ctx.textAlign = 'right';
      ctx.font = '800 16px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = '#ff8a80';
      ctx.fillText('GET 1 KILL!', w - 30, 188);
    } else if (snap.upgradedGunCopies > 0) {
      ctx.textAlign = 'right';
      ctx.font = '800 16px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = '#69f0ae';
      ctx.fillText(`T${snap.weaponTier} SAFE`, w - 30, 188);
    } else if (snap.weaponTier > 1) {
      ctx.textAlign = 'right';
      ctx.font = '800 16px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = '#69f0ae';
      ctx.fillText('UNLOCKED', w - 30, 188);
    }

    // Bottom Row: Throwables + Mode Score / Boss
    drawRoundedRect(ctx, 18, 228, w - 36, 76, 14);
    ctx.fillStyle = '#1e293b';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.font = '800 22px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffab40';
    ctx.fillText(`💣 ${snap.grenades}`, 34, 255);
    ctx.fillStyle = '#80deea';
    ctx.fillText(`💨 ${snap.smokeBombs}`, 130, 255);

    ctx.textAlign = 'right';
    if (snap.mode === 'skywar') {
      ctx.fillStyle = '#ff5252';
      ctx.fillText(`RED ${snap.redScore}`, w - 135, 255);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('vs', w - 98, 255);
      ctx.fillStyle = '#40c4ff';
      ctx.fillText(`BLU ${snap.blueScore}`, w - 30, 255);
    } else if (snap.bossActive) {
      const bossPct = Math.round((snap.bossHp / Math.max(1, snap.bossMaxHp)) * 100);
      ctx.fillStyle = '#ea80fc';
      ctx.fillText(`👑 TITAN ${bossPct}%`, w - 30, 255);
    } else if (snap.mode === 'zombies') {
      ctx.fillStyle = '#76ff03';
      ctx.fillText(`WAVE ${snap.waveNumber} | KO ${snap.kills}`, w - 30, 255);
    } else {
      ctx.fillStyle = snap.inSafeZone ? '#69f0ae' : '#ffca28';
      ctx.fillText(
        snap.inSafeZone ? 'SAFE ZONE' : `CP ${snap.checkpointLevel} | KO ${snap.kills}`,
        w - 30,
        255
      );
    }

    // Status sub-line (shows Boxer Buddy status when active!)
    ctx.textAlign = 'center';
    ctx.font = '800 16px "Fredoka", system-ui, sans-serif';
    if (snap.buddy && (snap.buddy.state === 'needs_help' || snap.buddy.state === 'dizzy')) {
      ctx.fillStyle = '#ff8a80';
      ctx.fillText(
        `🐾 BUDDY NEEDS HELP (${Math.ceil(snap.buddy.hp)}%) — PET HIM!`,
        w / 2,
        288,
        w - 40
      );
    } else if (snap.buddy && (snap.buddy.state === 'super_boost' || snap.buddy.boostTimer > 0)) {
      ctx.fillStyle = '#ffd54f';
      ctx.fillText(
        `🐾⚡ SUPER GOOD BOY! (${Math.ceil(snap.buddy.boostTimer)}s) • HP ${Math.ceil(snap.buddy.hp)}%`,
        w / 2,
        288,
        w - 40
      );
    } else if (snap.inPlane) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('✈️ PLANE: TRIG=FIRE  STICK=STEER  GRIP=BAIL', w / 2, 288, w - 48);
    } else if (snap.inTurret) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('🔫 GATLING TURRET: TRIG=SPRAY  GRIP=EXIT', w / 2, 288, w - 48);
    } else if (snap.buddy) {
      ctx.fillStyle = '#7ef9ff';
      ctx.fillText(
        `🐾 BUDDY ${Math.ceil(snap.buddy.hp)}% (${snap.buddy.state.toUpperCase()}) • PAT HEAD TO BOOST`,
        w / 2,
        288,
        w - 40
      );
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('A: GRENADE  •  B: SMOKE  •  GRIP: INTERACT', w / 2, 288, w - 48);
    }

    this.wristTex.needsUpdate = true;
  }

  public update(dt: number, snap: HudSnapshot, camera: THREE.Camera): void {
    // Wrist HUD visible in VR (and hidden on desktop so it doesn't clutter the FP arms)
    this.wristGroup.visible = snap.isVR;

    if (snap.isVR) {
      this.wristRedrawCooldown -= dt;
      const buddyKey = snap.buddy
        ? `${Math.ceil(snap.buddy.hp)}:${snap.buddy.state}:${Math.ceil(snap.buddy.boostTimer)}`
        : '';
      const key = `${Math.ceil(snap.hp)}|${snap.crystals}|${snap.level}|${snap.activeWeapon}|${snap.ammoInMag}|${snap.shells}|${snap.upgradedGunCopies}|${snap.killsWithCurrentCopy}|${snap.grenades}|${snap.smokeBombs}|${snap.redScore}|${snap.blueScore}|${snap.inSafeZone}|${snap.inPlane}|${snap.inTurret}|${Math.ceil(snap.bossHp)}|${snap.waveNumber}|${snap.kills}|${this.comboCount}|${buddyKey}`;
      if (key !== this.lastWristKey && this.wristRedrawCooldown <= 0) {
        this.lastWristKey = key;
        this.wristRedrawCooldown = 0.08;
        this.drawWrist(snap);
      }
    }

    // Floating Banner (compact, semi-transparent, positioned ABOVE eye level so it NEVER blocks combat!)
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      this.bannerGroup.visible = snap.isVR;

      if (snap.isVR) {
        camera.getWorldDirection(this.tempForward);
        const camPos = new THREE.Vector3();
        camera.getWorldPosition(camPos);

        this.tempTargetPos
          .copy(camPos)
          .addScaledVector(this.tempForward, 1.85)
          .addScaledVector(this.tempUp, 0.42);
        this.bannerGroup.position.lerp(this.tempTargetPos, Math.min(1, dt * 10));
        this.bannerGroup.lookAt(camPos);

        const elapsed = this.bannerDuration - this.bannerTimer;
        const popScale =
          elapsed < 0.18 ? 0.55 + (elapsed / 0.18) * 0.45 : 1.0;
        this.bannerGroup.scale.setScalar(popScale);

        this.bannerMat.opacity =
          this.bannerTimer < 0.5
            ? Math.max(0, (this.bannerTimer / 0.5) * 0.88)
            : 0.88;
      }

      if (this.bannerTimer <= 0) {
        this.bannerGroup.visible = false;
      }
    } else {
      this.bannerGroup.visible = false;
    }

    // VR Interactable prompt near target
    if (snap.isVR && snap.nearbyInteractable) {
      const isPortal = snap.nearbyInteractable.kind === 'portal';
      const promptKey = `${isPortal ? 'P:' : 'S:'}${snap.nearbyInteractable.label}`;
      if (promptKey !== this.lastPromptLabel) {
        this.lastPromptLabel = promptKey;
        this.drawPrompt(snap.nearbyInteractable.label, isPortal);
      }
      this.vrInteractGroup.visible = true;
      const camPos = new THREE.Vector3();
      camera.getWorldPosition(camPos);
      this.vrInteractGroup.position.copy(snap.nearbyInteractable.position);
      this.vrInteractGroup.position.y += 1.65;
      this.vrInteractGroup.lookAt(camPos);
    } else {
      this.vrInteractGroup.visible = false;
    }
  }
}
