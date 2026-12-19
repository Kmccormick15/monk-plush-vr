import { WEAPON_ORDER, type GameMode, type HudSnapshot } from '../types';

export interface DesktopHudCallbacks {
  onOpenMenu: () => void;
  onOpenShop: () => void;
  onOpenUpgrade: () => void;
  onToggleMute: () => boolean;
  onToggleMusic?: () => boolean;
  onSwitchMode?: (mode: GameMode) => void;
}

const TUTORIAL_STEPS = [
  'STEP 1: Slap-Move to Crystal Bin!',
  'STEP 2: Sell a Crystal [E]!',
  'STEP 3: Pop 3 Targets!'
];

export class DesktopHud {
  private root: HTMLElement;
  private hudEl: HTMLDivElement;
  private callbacks: DesktopHudCallbacks;
  private isMuted = false;

  // Dynamic elements cached for zero-GC smooth updates
  private hpFillEl!: HTMLDivElement;
  private hpTextEl!: HTMLSpanElement;
  private crystalsEl!: HTMLSpanElement;
  private killsEl!: HTMLSpanElement;
  private zoneBadgeEl!: HTMLSpanElement;
  private buddyCardEl!: HTMLDivElement;
  private buddyHpFillEl!: HTMLDivElement;
  private buddyHpTextEl!: HTMLSpanElement;
  private buddyStatusEl!: HTMLSpanElement;
  private tutorialBoxEl!: HTMLDivElement;

  private topCenterEl!: HTMLDivElement;
  private lastCenterModeKey = '';

  private weaponNameEl!: HTMLDivElement;
  private weaponTierEl!: HTMLSpanElement;
  private ammoTextEl!: HTMLSpanElement;
  private copiesContainerEl!: HTMLDivElement;
  private copyStatusEl!: HTMLDivElement;
  private weaponPipsEl!: HTMLDivElement;

  private grenadeCountEl!: HTMLSpanElement;
  private smokeCountEl!: HTMLSpanElement;

  private vehicleBarEl!: HTMLDivElement;
  private interactPromptEl!: HTMLDivElement;
  private crosshairEl!: HTMLDivElement;
  private hitmarkerEl!: HTMLDivElement;
  private comboBadgeEl!: HTMLDivElement;
  private toastStackEl!: HTMLDivElement;
  private muteBtnEl!: HTMLButtonElement;
  private musicBtnEl!: HTMLButtonElement;
  private damageFlashEl!: HTMLDivElement;

  private lastCopiesKey = '';
  private lastWeaponPipKey = '';
  private activeToastTimer: number | null = null;
  private hitmarkerTimer: number | null = null;
  private lastToastTitle = '';
  private lastToastTime = 0;
  private lastComboShown = 0;

  constructor(uiRoot: HTMLElement, callbacks: DesktopHudCallbacks) {
    this.root = uiRoot;
    this.callbacks = callbacks;

    this.hudEl = document.createElement('div');
    this.hudEl.id = 'monk-desktop-hud';
    this.hudEl.style.cssText = `
      position: absolute;
      inset: 0;
      display: none;
      pointer-events: none;
      z-index: 20;
    `;
    this.root.appendChild(this.hudEl);
    this.buildDOM();
  }

  public setVisible(visible: boolean): void {
    this.hudEl.style.display = visible ? 'block' : 'none';
  }

  public flashDamage(): void {
    this.damageFlashEl.style.opacity = '0.65';
    window.setTimeout(() => {
      this.damageFlashEl.style.opacity = '0';
    }, 150);
  }

  public flashHitmarker(isCrit = false): void {
    if (!this.hitmarkerEl) return;
    if (this.hitmarkerTimer !== null) {
      window.clearTimeout(this.hitmarkerTimer);
    }
    const color = isCrit ? '#ffd54f' : '#ffffff';
    this.hitmarkerEl.querySelectorAll<HTMLDivElement>('div').forEach((bar) => {
      bar.style.background = color;
      bar.style.boxShadow = isCrit
        ? '0 0 8px #ff9800, 0 0 3px #000'
        : '0 0 5px rgba(0,0,0,0.9)';
    });
    this.hitmarkerEl.style.opacity = '1';
    this.hitmarkerEl.style.transform = isCrit
      ? 'translate(-50%, -50%) scale(1.38)'
      : 'translate(-50%, -50%) scale(1.12)';
    this.hitmarkerTimer = window.setTimeout(() => {
      this.hitmarkerEl.style.opacity = '0';
      this.hitmarkerEl.style.transform = 'translate(-50%, -50%) scale(0.85)';
      this.hitmarkerTimer = null;
    }, isCrit ? 150 : 110);
  }

  public setCombo(count: number): void {
    if (!this.comboBadgeEl) return;
    if (count < 2) {
      if (this.lastComboShown !== 0) {
        this.lastComboShown = 0;
        this.comboBadgeEl.style.display = 'none';
      }
      return;
    }
    if (count === this.lastComboShown) return;
    this.lastComboShown = count;

    let label = `🔥 x${count} STREAK!`;
    let border = '#ffca28';
    let bg = 'linear-gradient(135deg, rgba(245,124,0,0.92), rgba(255,179,0,0.92))';
    if (count >= 8) {
      label = `👑 x${count} GODLIKE!`;
      border = '#ea80fc';
      bg = 'linear-gradient(135deg, rgba(156,39,176,0.95), rgba(255,64,129,0.95))';
    } else if (count >= 5) {
      label = `⚡ x${count} UNSTOPPABLE!`;
      border = '#00e5ff';
      bg = 'linear-gradient(135deg, rgba(2,132,199,0.94), rgba(0,200,83,0.94))';
    } else if (count >= 3) {
      label = `🔥 x${count} ON FIRE!`;
      border = '#ff5252';
      bg = 'linear-gradient(135deg, rgba(211,47,47,0.94), rgba(255,112,67,0.94))';
    }

    this.comboBadgeEl.textContent = label;
    this.comboBadgeEl.style.background = bg;
    this.comboBadgeEl.style.borderColor = border;
    this.comboBadgeEl.style.display = 'inline-block';
    this.comboBadgeEl.style.transform = 'scale(1.22)';
    requestAnimationFrame(() => {
      this.comboBadgeEl.style.transform = 'scale(1)';
    });
  }

  public setMusicState(enabled: boolean): void {
    if (this.musicBtnEl) {
      this.musicBtnEl.textContent = enabled ? '🎵' : '🔇🎵';
      this.musicBtnEl.style.opacity = enabled ? '1' : '0.65';
    }
  }

  public clearToasts(): void {
    if (this.activeToastTimer !== null) {
      window.clearTimeout(this.activeToastTimer);
      this.activeToastTimer = null;
    }
    this.lastToastTitle = '';
    this.toastStackEl.innerHTML = '';
  }

  public showToast(
    title: string,
    subtitle = '',
    accentHex = '#ffca28',
    durationMs = 2800
  ): void {
    const now = performance.now();
    // Deduplicate identical titles within 600ms
    if (title === this.lastToastTitle && now - this.lastToastTime < 600) {
      return;
    }
    this.lastToastTitle = title;
    this.lastToastTime = now;

    // Keep at most 1 crisp compact toast high above the crosshair
    if (this.activeToastTimer !== null) {
      window.clearTimeout(this.activeToastTimer);
      this.activeToastTimer = null;
    }
    this.toastStackEl.innerHTML = '';

    const toast = document.createElement('div');
    toast.style.cssText = `
      background: linear-gradient(180deg, rgba(15,23,42,0.94), rgba(30,41,59,0.94));
      border: 3px solid ${accentHex};
      border-radius: 16px;
      padding: 7px 18px;
      text-align: center;
      box-shadow: 0 8px 24px rgba(0,0,0,0.45), 0 0 14px ${accentHex}44;
      transform: translateY(-8px) scale(0.94);
      opacity: 0;
      transition: transform 0.18s cubic-bezier(0.2, 1.3, 0.4, 1), opacity 0.18s ease;
    `;
    toast.innerHTML = `
      <div style="font-size:1.05rem; font-weight:900; color:${accentHex}; letter-spacing:0.03em;">
        ${title}
      </div>
      ${
        subtitle
          ? `<div style="font-size:0.8rem; font-weight:700; color:#e2e8f0; margin-top:1px;">${subtitle}</div>`
          : ''
      }
    `;
    this.toastStackEl.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.transform = 'translateY(0) scale(1)';
      toast.style.opacity = '1';
    });

    this.activeToastTimer = window.setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px) scale(0.96)';
      window.setTimeout(() => toast.remove(), 200);
      this.activeToastTimer = null;
    }, durationMs);
  }

  private buildDOM(): void {
    this.hudEl.innerHTML = `
      <!-- Damage vignette flash -->
      <div id="hud-damage-flash" style="
        position:absolute; inset:0; pointer-events:none;
        background:radial-gradient(circle, transparent 55%, rgba(255,40,40,0.7) 100%);
        opacity:0; transition:opacity 0.18s ease;
      "></div>

      <!-- TOP LEFT: HP, Crystals, Safe Zone, Tutorial -->
      <div style="position:absolute; top:14px; left:14px; display:flex; flex-direction:column; gap:7px; max-width:270px;">
        <div class="monk-panel" style="padding:9px 12px; border-radius:16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px; font-weight:900; font-size:0.84rem;">
            <span>❤️ HEALTH</span>
            <span id="hud-hp-text">100 / 100</span>
          </div>
          <div style="height:14px; background:#1e293b; border-radius:999px; overflow:hidden; border:2px solid rgba(255,255,255,0.2);">
            <div id="hud-hp-fill" style="height:100%; width:100%; background:linear-gradient(90deg,#00e676,#69f0ae); transition:width 0.12s ease;"></div>
          </div>
          <div style="display:flex; align-items:center; justify-content:space-between; margin-top:7px; font-weight:900; font-size:0.88rem; gap:6px;">
            <span id="hud-crystals" style="color:#7ef9ff;">💎 20</span>
            <span id="hud-kills" style="color:#ffe082;">☠ 0 KO</span>
            <span id="hud-zone-badge" style="
              font-size:0.68rem; padding:2px 7px; border-radius:999px;
              background:rgba(0,230,118,0.2); border:1.5px solid #00e676; color:#69f0ae;
            ">SAFE ZONE</span>
          </div>
        </div>

        <div id="hud-buddy-card" class="monk-panel" style="
          display:none; padding:7px 11px; border-radius:14px;
          border-color:rgba(56,189,248,0.55); transition:border-color 0.2s ease, box-shadow 0.2s ease;
        ">
          <div style="display:flex; justify-content:space-between; align-items:center; font-weight:900; font-size:0.78rem; margin-bottom:4px;">
            <span style="color:#fff59d;">🐾 SCOUT</span>
            <span id="hud-buddy-status" style="
              font-size:0.66rem; padding:1px 7px; border-radius:999px;
              background:rgba(56,189,248,0.22); border:1.5px solid #38bdf8; color:#bae6fd;
            ">GUARDING</span>
          </div>
          <div style="display:flex; align-items:center; gap:7px;">
            <div style="flex:1; height:10px; background:#1e293b; border-radius:999px; overflow:hidden; border:1.5px solid rgba(255,255,255,0.2);">
              <div id="hud-buddy-hp-fill" style="height:100%; width:100%; background:linear-gradient(90deg,#38bdf8,#00e676); transition:width 0.12s ease;"></div>
            </div>
            <span id="hud-buddy-hp-text" style="font-size:0.72rem; font-weight:900; color:#e2e8f0; min-width:44px; text-align:right;">100/100</span>
          </div>
        </div>

        <div id="hud-tutorial" class="monk-panel" style="
          display:none; padding:8px 11px; border-radius:14px;
          border-color:#ffca28; font-size:0.76rem; font-weight:800; color:#fff59d;
          line-height:1.3;
        "></div>
      </div>

      <!-- TOP CENTER: Level 1-100 / SkyWar Scoreboard / Boss HP / Zombie Wave -->
      <div id="hud-top-center" style="
        position:absolute; top:14px; left:50%; transform:translateX(-50%);
        width:min(380px, 34vw);
      "></div>

      <!-- TOP RIGHT: Quick Actions -->
      <div style="position:absolute; top:14px; right:14px; display:flex; flex-direction:column; align-items:flex-end; gap:7px;">
        <div style="display:flex; align-items:center; gap:5px;">
          <button id="hud-btn-shop" title="Shop [B]" class="monk-btn secondary" style="padding:6px 10px; font-size:0.74rem; border-radius:11px; border-width:2px;">🛒 Shop [B]</button>
          <button id="hud-btn-upgrade" title="Upgrade Station [U]" class="monk-btn" style="padding:6px 10px; font-size:0.74rem; border-radius:11px; border-width:2px;">⚡ [U]</button>
          <button id="hud-btn-music" title="Toggle Music [M]" class="monk-btn secondary" style="padding:6px 9px; font-size:0.78rem; border-radius:11px; border-width:2px;">🎵</button>
          <button id="hud-btn-mute" title="Toggle Sound" class="monk-btn secondary" style="padding:6px 9px; font-size:0.78rem; border-radius:11px; border-width:2px;">🔊</button>
          <button id="hud-btn-menu" title="Main Menu" class="monk-btn danger" style="padding:6px 10px; font-size:0.74rem; border-radius:11px; border-width:2px;">☰</button>
        </div>
        <div id="hud-combo-badge" style="
          display:none;
          padding:5px 13px;
          border-radius:999px;
          border:3px solid #ffca28;
          color:#ffffff;
          font-weight:900;
          font-size:0.94rem;
          letter-spacing:0.04em;
          text-shadow:0 2px 4px rgba(0,0,0,0.6);
          box-shadow:0 6px 20px rgba(0,0,0,0.45);
          transition:transform 0.14s cubic-bezier(0.2, 1.4, 0.4, 1);
        "></div>
      </div>

      <!-- DYNAMIC TOAST ANNOUNCEMENTS -->
      <div id="hud-toast-stack" style="
        position:absolute; top:92px; left:50%; transform:translateX(-50%);
        display:flex; flex-direction:column; align-items:center; gap:6px;
        width:min(480px, 80vw); pointer-events:none;
      "></div>

      <!-- CROSSHAIR -->
      <div id="hud-crosshair" style="
        position:absolute; top:50%; left:50%; transform:translate(-50%,-50%);
        width:22px; height:22px; pointer-events:none;
      ">
        <div style="position:absolute; top:10px; left:0; width:7px; height:2px; background:#fff; box-shadow:0 0 4px #000;"></div>
        <div style="position:absolute; top:10px; right:0; width:7px; height:2px; background:#fff; box-shadow:0 0 4px #000;"></div>
        <div style="position:absolute; left:10px; top:0; width:2px; height:7px; background:#fff; box-shadow:0 0 4px #000;"></div>
        <div style="position:absolute; left:10px; bottom:0; width:2px; height:7px; background:#fff; box-shadow:0 0 4px #000;"></div>
        <div style="position:absolute; top:9px; left:9px; width:4px; height:4px; border-radius:50%; background:#00e5ff;"></div>
      </div>

      <!-- HITMARKER X -->
      <div id="hud-hitmarker" style="
        position:absolute; top:50%; left:50%; transform:translate(-50%,-50%) scale(0.85);
        width:30px; height:30px; pointer-events:none; opacity:0;
        transition:opacity 0.08s ease, transform 0.09s ease;
      ">
        <div style="position:absolute; top:3px; left:3px; width:10px; height:3px; background:#fff; border-radius:2px; transform:rotate(45deg);"></div>
        <div style="position:absolute; top:3px; right:3px; width:10px; height:3px; background:#fff; border-radius:2px; transform:rotate(-45deg);"></div>
        <div style="position:absolute; bottom:3px; left:3px; width:10px; height:3px; background:#fff; border-radius:2px; transform:rotate(-45deg);"></div>
        <div style="position:absolute; bottom:3px; right:3px; width:10px; height:3px; background:#fff; border-radius:2px; transform:rotate(45deg);"></div>
      </div>

      <!-- INTERACT PROMPT -->
      <div id="hud-interact-prompt" style="
        position:absolute; bottom:108px; left:50%; transform:translateX(-50%);
        display:none;
        background:rgba(15,23,42,0.92);
        border:3px solid #00e5ff;
        border-radius:14px;
        padding:7px 18px;
        font-weight:900; font-size:0.92rem; color:#ffffff;
        box-shadow:0 8px 24px rgba(0,0,0,0.45);
      "></div>

      <!-- VEHICLE / TURRET CONTROLS BAR -->
      <div id="hud-vehicle-bar" style="
        position:absolute; bottom:12px; left:50%; transform:translateX(-50%);
        display:none;
        background:rgba(15,23,42,0.88);
        border:2px solid #ffd54f;
        border-radius:12px;
        padding:5px 14px;
        font-weight:800; font-size:0.74rem; color:#fff59d;
        text-align:center;
        white-space:nowrap;
      "></div>

      <!-- BOTTOM LEFT: Throwables -->
      <div style="position:absolute; bottom:18px; left:18px; display:flex; gap:10px;">
        <div class="monk-panel" style="padding:10px 14px; border-radius:16px; display:flex; align-items:center; gap:9px;">
          <span style="font-size:1.35rem;">💣</span>
          <div>
            <div style="font-size:0.7rem; color:#94a3b8; font-weight:800;">GRENADE [G / RMB]</div>
            <div style="font-size:1.05rem; font-weight:900; color:#ffab40;"><span id="hud-grenades">3</span></div>
          </div>
        </div>
        <div class="monk-panel" style="padding:10px 14px; border-radius:16px; display:flex; align-items:center; gap:9px;">
          <span style="font-size:1.35rem;">💨</span>
          <div>
            <div style="font-size:0.7rem; color:#94a3b8; font-weight:800;">SMOKE [Q]</div>
            <div style="font-size:1.05rem; font-weight:900; color:#80deea;"><span id="hud-smokes">3</span></div>
          </div>
        </div>
      </div>

      <!-- BOTTOM RIGHT: Active Weapon + 3-Copy Upgrade Meter -->
      <div class="monk-panel" style="
        position:absolute; bottom:18px; right:18px;
        padding:12px 16px; border-radius:18px; min-width:295px;
      ">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div id="hud-weapon-name" style="font-size:1.08rem; font-weight:900; color:#fff;">Acorn Pop Pistol</div>
          <span id="hud-weapon-tier" style="
            font-size:0.72rem; font-weight:900; padding:2px 8px; border-radius:999px;
            background:#0284c7; color:#fff;
          ">TIER 1</span>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:baseline; margin-top:4px;">
          <span style="font-size:0.76rem; color:#94a3b8; font-weight:800;">AMMO</span>
          <span id="hud-ammo-text" style="font-size:1.25rem; font-weight:900; color:#ffeb3b;">∞</span>
        </div>

        <!-- 3-Copy Upgrade Indicators -->
        <div style="margin-top:8px; display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <div id="hud-copies" style="display:flex; gap:6px;"></div>
          <div id="hud-copy-status" style="font-size:0.72rem; font-weight:900; color:#94a3b8;"></div>
        </div>

        <!-- 1-5 Weapon Slot Pips -->
        <div id="hud-weapon-pips" style="display:flex; gap:5px; margin-top:8px;"></div>
      </div>
    `;

    this.damageFlashEl = this.hudEl.querySelector('#hud-damage-flash')!;
    this.hpFillEl = this.hudEl.querySelector('#hud-hp-fill')!;
    this.hpTextEl = this.hudEl.querySelector('#hud-hp-text')!;
    this.crystalsEl = this.hudEl.querySelector('#hud-crystals')!;
    this.killsEl = this.hudEl.querySelector('#hud-kills')!;
    this.zoneBadgeEl = this.hudEl.querySelector('#hud-zone-badge')!;
    this.buddyCardEl = this.hudEl.querySelector('#hud-buddy-card')!;
    this.buddyHpFillEl = this.hudEl.querySelector('#hud-buddy-hp-fill')!;
    this.buddyHpTextEl = this.hudEl.querySelector('#hud-buddy-hp-text')!;
    this.buddyStatusEl = this.hudEl.querySelector('#hud-buddy-status')!;
    this.tutorialBoxEl = this.hudEl.querySelector('#hud-tutorial')!;
    this.topCenterEl = this.hudEl.querySelector('#hud-top-center')!;

    this.weaponNameEl = this.hudEl.querySelector('#hud-weapon-name')!;
    this.weaponTierEl = this.hudEl.querySelector('#hud-weapon-tier')!;
    this.ammoTextEl = this.hudEl.querySelector('#hud-ammo-text')!;
    this.copiesContainerEl = this.hudEl.querySelector('#hud-copies')!;
    this.copyStatusEl = this.hudEl.querySelector('#hud-copy-status')!;
    this.weaponPipsEl = this.hudEl.querySelector('#hud-weapon-pips')!;

    this.grenadeCountEl = this.hudEl.querySelector('#hud-grenades')!;
    this.smokeCountEl = this.hudEl.querySelector('#hud-smokes')!;
    this.vehicleBarEl = this.hudEl.querySelector('#hud-vehicle-bar')!;
    this.interactPromptEl = this.hudEl.querySelector('#hud-interact-prompt')!;
    this.crosshairEl = this.hudEl.querySelector('#hud-crosshair')!;
    this.hitmarkerEl = this.hudEl.querySelector('#hud-hitmarker')!;
    this.comboBadgeEl = this.hudEl.querySelector('#hud-combo-badge')!;
    this.toastStackEl = this.hudEl.querySelector('#hud-toast-stack')!;
    this.muteBtnEl = this.hudEl.querySelector('#hud-btn-mute')!;
    this.musicBtnEl = this.hudEl.querySelector('#hud-btn-music')!;

    this.hudEl.querySelector('#hud-btn-menu')?.addEventListener('click', () => {
      this.callbacks.onOpenMenu();
    });
    this.hudEl.querySelector('#hud-btn-shop')?.addEventListener('click', () => {
      this.callbacks.onOpenShop();
    });
    this.hudEl.querySelector('#hud-btn-upgrade')?.addEventListener('click', () => {
      this.callbacks.onOpenUpgrade();
    });
    this.musicBtnEl.addEventListener('click', () => {
      if (this.callbacks.onToggleMusic) {
        const enabled = this.callbacks.onToggleMusic();
        this.setMusicState(enabled);
      }
    });
    this.muteBtnEl.addEventListener('click', () => {
      this.isMuted = this.callbacks.onToggleMute();
      this.muteBtnEl.textContent = this.isMuted ? '🔇' : '🔊';
    });
  }

  public update(snap: HudSnapshot): void {
    // Hide Desktop HUD inside WebXR VR headset
    if (snap.isVR) {
      this.hudEl.style.display = 'none';
      return;
    }

    // HP
    const hpPct = Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100));
    this.hpFillEl.style.width = `${hpPct}%`;
    this.hpFillEl.style.background =
      hpPct > 50
        ? 'linear-gradient(90deg,#00e676,#69f0ae)'
        : hpPct > 25
          ? 'linear-gradient(90deg,#ff9800,#ffd54f)'
          : 'linear-gradient(90deg,#d32f2f,#ff5252)';
    this.hpTextEl.textContent = `${Math.ceil(snap.hp)} / ${snap.maxHp}`;

    this.crystalsEl.textContent = `💎 ${snap.crystals}`;
    this.killsEl.textContent = `☠ ${snap.kills} KO`;

    if (snap.hardcoreNoCheckpoints) {
      this.zoneBadgeEl.textContent = '💀 RUTHLESS';
      this.zoneBadgeEl.style.background = 'rgba(255,82,82,0.25)';
      this.zoneBadgeEl.style.borderColor = '#ff5252';
      this.zoneBadgeEl.style.color = '#ff8a80';
    } else if (snap.inSafeZone) {
      this.zoneBadgeEl.textContent = '🛡️ SAFE ZONE';
      this.zoneBadgeEl.style.background = 'rgba(0,230,118,0.2)';
      this.zoneBadgeEl.style.borderColor = '#00e676';
      this.zoneBadgeEl.style.color = '#69f0ae';
    } else {
      this.zoneBadgeEl.textContent = '⚔️ BATTLE';
      this.zoneBadgeEl.style.background = 'rgba(255,152,0,0.22)';
      this.zoneBadgeEl.style.borderColor = '#ff9800';
      this.zoneBadgeEl.style.color = '#ffcc80';
    }

    // Boxer Buddy status card
    if (snap.buddy) {
      this.buddyCardEl.style.display = 'block';
      const b = snap.buddy;
      const bPct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100));
      this.buddyHpFillEl.style.width = `${bPct}%`;
      this.buddyHpTextEl.textContent = `${Math.ceil(b.hp)}/${b.maxHp}`;

      const needsHelp = b.state === 'needs_help' || b.state === 'dizzy';
      const isSuper = b.state === 'super_boost' || b.boostTimer > 0;
      if (needsHelp) {
        this.buddyHpFillEl.style.background = 'linear-gradient(90deg,#d32f2f,#ff5252)';
        this.buddyStatusEl.textContent = '❤️ PET SCOUT [F]!';
        this.buddyStatusEl.style.background = 'rgba(255,82,82,0.32)';
        this.buddyStatusEl.style.borderColor = '#ff5252';
        this.buddyStatusEl.style.color = '#ffcdd2';
        this.buddyCardEl.style.borderColor = '#ff5252';
        this.buddyCardEl.style.boxShadow = '0 0 16px rgba(255,82,82,0.55)';
      } else if (isSuper) {
        this.buddyHpFillEl.style.background = 'linear-gradient(90deg,#ffd54f,#ff9800)';
        this.buddyStatusEl.textContent = `⚡ SUPER SCOUT! (${Math.ceil(b.boostTimer)}s)`;
        this.buddyStatusEl.style.background = 'rgba(255,213,79,0.28)';
        this.buddyStatusEl.style.borderColor = '#ffd54f';
        this.buddyStatusEl.style.color = '#fff59d';
        this.buddyCardEl.style.borderColor = '#ffd54f';
        this.buddyCardEl.style.boxShadow = '0 0 16px rgba(255,213,79,0.5)';
      } else {
        this.buddyHpFillEl.style.background =
          bPct > 50
            ? 'linear-gradient(90deg,#38bdf8,#00e676)'
            : 'linear-gradient(90deg,#ff9800,#ffd54f)';
        const label =
          b.state === 'guarding'
            ? '🛡️ GUARDING'
            : b.state === 'fetching'
              ? '🦴 FETCHING'
              : '🐾 SCOUT [F PET]';
        this.buddyStatusEl.textContent = label;
        this.buddyStatusEl.style.background = 'rgba(56,189,248,0.22)';
        this.buddyStatusEl.style.borderColor = '#38bdf8';
        this.buddyStatusEl.style.color = '#bae6fd';
        this.buddyCardEl.style.borderColor = 'rgba(56,189,248,0.55)';
        this.buddyCardEl.style.boxShadow = 'none';
      }
    } else {
      this.buddyCardEl.style.display = 'none';
    }

    // Tutorial hint in Mountain Hub
    if (snap.mode === 'hub' && snap.tutorialStep < 3) {
      this.tutorialBoxEl.style.display = 'block';
      this.tutorialBoxEl.textContent = `🎯 ${TUTORIAL_STEPS[snap.tutorialStep] ?? ''}`;
    } else {
      this.tutorialBoxEl.style.display = 'none';
    }

    // Top Center Panel (mode-specific)
    this.updateTopCenter(snap);

    // Weapon & 3-copy meter (or Hands-Free climbing indicator!)
    if (snap.weaponHolstered) {
      this.weaponNameEl.textContent = '🖐️ HANDS FREE';
      this.weaponTierEl.textContent = '[H] GUN';
      this.weaponTierEl.style.background = '#00c853';
      this.ammoTextEl.textContent = 'GRAB & CLIMB';
      this.ammoTextEl.style.color = '#69f0ae';
    } else {
      this.weaponNameEl.textContent = snap.weaponName;
      this.weaponTierEl.textContent = snap.hasGatlingBonus
        ? '⭐ STOLEN T5'
        : `TIER ${snap.weaponTier}/5`;
      this.weaponTierEl.style.background = snap.hasGatlingBonus ? '#d97706' : '#0284c7';
      this.ammoTextEl.textContent =
        snap.activeWeapon === 'acorn_pistol'
          ? '∞'
          : `${Math.max(0, snap.shells + snap.ammoInMag)} SHELLS`;
      this.ammoTextEl.style.color = '#ffeb3b';
    }

    const copiesKey = `${snap.upgradedGunCopies}|${snap.killsWithCurrentCopy}|${snap.weaponTier}`;
    if (copiesKey !== this.lastCopiesKey) {
      this.lastCopiesKey = copiesKey;
      this.copiesContainerEl.innerHTML = [0, 1, 2]
        .map((i) => {
          const active = i < snap.upgradedGunCopies;
          const safe = snap.killsWithCurrentCopy > 0;
          const bg = active
            ? safe
              ? '#00e676'
              : '#ffca28'
            : 'rgba(51,65,85,0.75)';
          const txtColor = active ? '#0f172a' : '#64748b';
          return `<div style="
            width:34px; height:24px; border-radius:7px;
            display:flex; align-items:center; justify-content:center;
            background:${bg}; color:${txtColor}; font-size:0.85rem; font-weight:900;
            border:2px solid ${active ? '#fff' : '#475569'};
          ">${active ? '🔫' : '·'}</div>`;
        })
        .join('');

      if (snap.upgradedGunCopies > 0 && snap.killsWithCurrentCopy === 0) {
        this.copyStatusEl.textContent = '⚠️ SCORE 1 KILL!';
        this.copyStatusEl.style.color = '#ff8a80';
      } else if (snap.upgradedGunCopies > 0) {
        this.copyStatusEl.textContent = `✅ ${snap.upgradedGunCopies} COPIES SAFE`;
        this.copyStatusEl.style.color = '#69f0ae';
      } else if (snap.weaponTier > 1) {
        this.copyStatusEl.textContent = '✅ PERMANENT UNLOCK';
        this.copyStatusEl.style.color = '#69f0ae';
      } else {
        this.copyStatusEl.textContent = '3-COPY UPGRADE AT 3 KO';
        this.copyStatusEl.style.color = '#94a3b8';
      }
    }

    const pipKey = `${snap.activeWeapon}|${snap.weaponTier}|${snap.hasGatlingBonus}`;
    if (pipKey !== this.lastWeaponPipKey) {
      this.lastWeaponPipKey = pipKey;
      this.weaponPipsEl.innerHTML = WEAPON_ORDER.map((id, idx) => {
        const tier = idx + 1;
        const unlocked = tier <= snap.weaponTier || (id === 'monk_gatling' && snap.hasGatlingBonus);
        const selected = snap.activeWeapon === id;
        return `<div style="
          flex:1; text-align:center; padding:3px 0; border-radius:7px;
          font-size:0.72rem; font-weight:900;
          background:${selected ? '#ffca28' : unlocked ? 'rgba(56,189,248,0.28)' : 'rgba(30,41,59,0.6)'};
          color:${selected ? '#0f172a' : unlocked ? '#e0f2fe' : '#475569'};
          border:1.5px solid ${selected ? '#fff' : unlocked ? '#38bdf8' : '#334155'};
        ">${tier}</div>`;
      }).join('');
    }

    // Throwables
    this.grenadeCountEl.textContent = String(snap.grenades);
    this.smokeCountEl.textContent = String(snap.smokeBombs);

    // Interact prompt
    if (snap.nearbyInteractable) {
      this.interactPromptEl.style.display = 'block';
      const isPortal = snap.nearbyInteractable.kind === 'portal';
      this.interactPromptEl.textContent = isPortal
        ? `🌀 WALK IN or [E]: ${snap.nearbyInteractable.label}`
        : `[E] ${snap.nearbyInteractable.label}`;
    } else {
      this.interactPromptEl.style.display = 'none';
    }

    // Vehicle / Turret hint bar (compact single-line so 3D plane cockpit gauges stay 100% clear!)
    if (snap.inPlane) {
      const spd = Math.round(snap.planeSpeed ?? 0);
      const alt = Math.round(snap.planeAltitude ?? 0);
      this.vehicleBarEl.style.display = 'block';
      this.vehicleBarEl.innerHTML = `✈️ <b>SPD ${spd} • ALT ${alt}m</b> | <b>W</b> Throttle • <b>Shift</b> Afterburner • <b>LMB</b> Cannons • <b>G</b> Bomb • <b>E</b> Bail`;
    } else if (snap.inTurret) {
      this.vehicleBarEl.style.display = 'block';
      this.vehicleBarEl.innerHTML = `🔫 <b>6-BARREL GATLING</b> | <b>Mouse</b> Aim • <b>Hold LMB</b> Spray Tracers • <b>E</b> Exit`;
    } else {
      this.vehicleBarEl.style.display = 'none';
    }

    this.crosshairEl.style.display = snap.weaponHolstered ? 'none' : 'block';
  }

  private updateTopCenter(snap: HudSnapshot): void {
    const key = `${snap.mode}|${snap.level}|${snap.checkpointLevel}|${snap.bossUnlocked}|${snap.redScore}|${snap.blueScore}|${Math.ceil(snap.bossHp)}|${snap.bossPhase}|${snap.waveNumber}`;
    if (key === this.lastCenterModeKey) return;
    this.lastCenterModeKey = key;

    if (snap.mode === 'skywar') {
      this.topCenterEl.innerHTML = `
        <div class="monk-panel" style="padding:9px 18px; border-radius:18px; text-align:center;">
          <div style="font-size:0.72rem; font-weight:900; letter-spacing:0.08em; color:#ffeb3b;">
            ✈️ RED VS BLUE: RUNWAY SKY WAR (FIRST TO ${snap.scoreLimit})
          </div>
          <div style="display:flex; align-items:center; justify-content:center; gap:18px; margin-top:4px;">
            <div style="font-size:1.55rem; font-weight:900; color:#ff5252;">RED ${snap.redScore}</div>
            <div style="font-size:0.9rem; font-weight:900; color:#94a3b8;">VS</div>
            <div style="font-size:1.55rem; font-weight:900; color:#40c4ff;">${snap.blueScore} BLUE</div>
          </div>
        </div>
      `;
    } else if (snap.mode === 'boss' || snap.bossActive) {
      const pct = Math.max(0, Math.min(100, (snap.bossHp / Math.max(1, snap.bossMaxHp)) * 100));
      this.topCenterEl.innerHTML = `
        <div class="monk-panel" style="padding:10px 18px; border-radius:18px; border-color:#e040fb;">
          <div style="display:flex; justify-content:space-between; align-items:center; font-weight:900; font-size:0.9rem; margin-bottom:5px;">
            <span style="color:#ea80fc;">👑 MEGA-ZOMBIE CRYSTAL TITAN</span>
            <span style="color:#ffeb3b;">PHASE ${snap.bossPhase}/3 • ${Math.ceil(snap.bossHp)} HP</span>
          </div>
          <div style="height:18px; background:#1e1b4b; border-radius:999px; overflow:hidden; border:2px solid #e040fb;">
            <div style="height:100%; width:${pct}%; background:linear-gradient(90deg,#ab47bc,#ff4081,#ffca28); transition:width 0.12s ease;"></div>
          </div>
        </div>
      `;
    } else if (snap.mode === 'zombies') {
      this.topCenterEl.innerHTML = `
        <div class="monk-panel" style="padding:10px 18px; border-radius:18px; border-color:#76ff03; text-align:center;">
          <div style="font-size:0.78rem; font-weight:900; color:#b2ff59; letter-spacing:0.06em;">
            🧟 ZOMBIE SURVIVAL CRATER
          </div>
          <div style="font-size:1.25rem; font-weight:900; color:#fff; margin-top:2px;">
            WAVE ${snap.waveNumber} &nbsp;•&nbsp; ${snap.kills} ZOMBIES KO'D
          </div>
        </div>
      `;
    } else {
      // Mountain Hub / Adventure Level 1-100 Progress Bar with Checkpoints 33, 50, 90, 100
      const pct = Math.max(1, Math.min(100, snap.level));
      this.topCenterEl.innerHTML = `
        <div class="monk-panel" style="padding:9px 16px; border-radius:18px;">
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem; font-weight:900; margin-bottom:5px;">
            <span style="color:#ffeb3b;">🏔️ LEVEL ${snap.level} / 100</span>
            <span style="color:${snap.bossUnlocked ? '#ea80fc' : '#7ef9ff'};">
              ${snap.bossUnlocked ? '🌀 BOSS PORTAL OPEN!' : snap.checkpointLevel > 0 ? `🚩 CHECKPOINT LV ${snap.checkpointLevel}` : 'REACH LV 33 / 50 / 90'}
            </span>
          </div>
          <div style="position:relative; height:14px; background:#1e293b; border-radius:999px; overflow:visible; border:2px solid rgba(255,255,255,0.2);">
            <div style="height:100%; width:${pct}%; border-radius:999px; background:linear-gradient(90deg,#38bdf8,#00e676,#ffca28,#e040fb); transition:width 0.2s ease;"></div>
            <div title="Checkpoint 1 (Lv 33)" style="position:absolute; left:33%; top:-3px; width:4px; height:18px; background:${snap.level >= 33 ? '#00e676' : '#94a3b8'}; border-radius:2px;"></div>
            <div title="Halfway Checkpoint (Lv 50)" style="position:absolute; left:50%; top:-4px; width:5px; height:20px; background:${snap.level >= 50 ? '#ffeb3b' : '#cbd5e1'}; border-radius:2px;"></div>
            <div title="Checkpoint 3 (Lv 90)" style="position:absolute; left:90%; top:-3px; width:4px; height:18px; background:${snap.level >= 90 ? '#ff9800' : '#94a3b8'}; border-radius:2px;"></div>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:0.65rem; font-weight:800; color:#94a3b8; margin-top:4px;">
            <span>LV 1</span>
            <span style="margin-left:18%;">CP 33</span>
            <span>★ 50 HALFWAY</span>
            <span style="margin-left:12%;">CP 90</span>
            <span style="color:#ea80fc;">👑 100</span>
          </div>
        </div>
      `;
    }
  }
}
