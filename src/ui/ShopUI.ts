import * as THREE from 'three';
import {
  MONK_SKINS,
  WEAPON_DEFS,
  WEAPON_ORDER,
  type AimRay,
  type PlayerState,
  type WeaponDef
} from '../types';
import { UPGRADE_CRYSTAL_COSTS } from '../combat/WeaponSystem';

export type ShopTab = 'shop' | 'upgrade';

export interface ShopUICallbacks {
  onBuyShells: () => { ok: boolean; message: string };
  onBuyGrenades: () => { ok: boolean; message: string };
  onBuySmokes: () => { ok: boolean; message: string };
  onBuyMedPlush: () => { ok: boolean; message: string };
  onBuySuperBone?: () => { ok: boolean; message: string };
  onSelectSkin: (skinId: string) => { ok: boolean; message: string };
  onUpgradeWeapon: () => { ok: boolean; message: string };
  onToggleHardcore?: () => void;
  onClose?: () => void;
}

interface VRButtonRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: () => void;
}

function drawRR(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export class ShopUI {
  private root: HTMLElement;
  private overlayEl: HTMLDivElement;
  private callbacks: ShopUICallbacks;

  private isOpen = false;
  private isVRMode = false;
  private activeTab: ShopTab = 'shop';
  private feedbackMsg = '';
  private feedbackColor = '#69f0ae';
  private lastState: PlayerState | null = null;

  // VR 3D world-space panel
  public readonly vrPanelGroup = new THREE.Group();
  private vrCanvas: HTMLCanvasElement;
  private vrCtx: CanvasRenderingContext2D;
  private vrTex: THREE.CanvasTexture;
  private vrPanelMesh: THREE.Mesh;
  private vrCursorMesh: THREE.Mesh;
  private vrButtons: VRButtonRect[] = [];
  private vrHoveredId: string | null = null;
  private raycaster = new THREE.Raycaster();

  constructor(uiRoot: HTMLElement, scene: THREE.Scene, callbacks: ShopUICallbacks) {
    this.root = uiRoot;
    this.callbacks = callbacks;

    // Desktop DOM Overlay
    this.overlayEl = document.createElement('div');
    this.overlayEl.id = 'monk-shop-overlay';
    this.overlayEl.style.cssText = `
      position: absolute;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      background: rgba(9, 14, 28, 0.72);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      z-index: 40;
      pointer-events: auto;
      padding: 20px;
    `;
    this.root.appendChild(this.overlayEl);

    // VR 3D World-Space Panel
    this.vrPanelGroup.name = 'ShopUI_VRPanel';
    this.vrCanvas = document.createElement('canvas');
    this.vrCanvas.width = 1024;
    this.vrCanvas.height = 680;
    this.vrCtx = this.vrCanvas.getContext('2d')!;
    this.vrTex = new THREE.CanvasTexture(this.vrCanvas);
    this.vrTex.colorSpace = THREE.SRGBColorSpace;
    this.vrTex.minFilter = THREE.LinearFilter;

    const panelGeo = new THREE.PlaneGeometry(1.7, 1.13);
    const panelMat = new THREE.MeshBasicMaterial({
      map: this.vrTex,
      transparent: true,
      side: THREE.DoubleSide
    });
    this.vrPanelMesh = new THREE.Mesh(panelGeo, panelMat);
    this.vrPanelGroup.add(this.vrPanelMesh);

    // Laser cursor dot on panel
    const cursorGeo = new THREE.CircleGeometry(0.022, 16);
    const cursorMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, depthTest: false });
    this.vrCursorMesh = new THREE.Mesh(cursorGeo, cursorMat);
    this.vrCursorMesh.position.z = 0.01;
    this.vrCursorMesh.visible = false;
    this.vrPanelGroup.add(this.vrCursorMesh);

    this.vrPanelGroup.visible = false;
    scene.add(this.vrPanelGroup);
  }

  public get openState(): boolean {
    return this.isOpen;
  }

  public open(
    tab: ShopTab,
    state: PlayerState,
    isVR: boolean,
    camera?: THREE.Camera
  ): void {
    this.isOpen = true;
    this.isVRMode = isVR;
    this.activeTab = tab;
    this.feedbackMsg = '';
    this.lastState = state;

    if (isVR) {
      this.overlayEl.style.display = 'none';
      this.vrPanelGroup.visible = true;
      if (camera) {
        const camPos = new THREE.Vector3();
        const camDir = new THREE.Vector3();
        camera.getWorldPosition(camPos);
        camera.getWorldDirection(camDir);
        camDir.y = 0;
        if (camDir.lengthSq() < 0.01) camDir.set(0, 0, -1);
        camDir.normalize();
        this.vrPanelGroup.position
          .copy(camPos)
          .addScaledVector(camDir, 1.65);
        this.vrPanelGroup.position.y = camPos.y - 0.05;
        this.vrPanelGroup.lookAt(camPos.x, this.vrPanelGroup.position.y, camPos.z);
      }
      this.renderVRPanel(state);
    } else {
      this.vrPanelGroup.visible = false;
      this.overlayEl.style.display = 'flex';
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.renderDesktop(state);
    }
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlayEl.style.display = 'none';
    this.vrPanelGroup.visible = false;
    this.vrCursorMesh.visible = false;
    this.callbacks.onClose?.();
  }

  public refresh(state: PlayerState): void {
    this.lastState = state;
    if (!this.isOpen) return;
    if (this.isVRMode) {
      this.renderVRPanel(state);
    } else {
      this.renderDesktop(state);
    }
  }

  private getNextWeapon(state: PlayerState): WeaponDef | null {
    const nextIdx = Math.min(WEAPON_ORDER.length - 1, state.weaponTier);
    if (state.weaponTier >= WEAPON_ORDER.length) return null;
    return WEAPON_DEFS[WEAPON_ORDER[nextIdx]];
  }

  private runAction(res: { ok: boolean; message: string }): void {
    this.feedbackMsg = res.message;
    this.feedbackColor = res.ok ? '#69f0ae' : '#ff8a80';
    if (this.lastState) {
      this.refresh(this.lastState);
    }
  }

  private renderDesktop(state: PlayerState): void {
    const nextWep = this.getNextWeapon(state);
    const curWep = WEAPON_DEFS[state.activeWeapon];
    const nextCost = nextWep ? (UPGRADE_CRYSTAL_COSTS[nextWep.tier] ?? 20) : 0;
    const totalKills = Math.max(state.kills, state.totalKills);
    const canUpgrade =
      nextWep !== null && totalKills >= nextWep.killsRequired && state.crystals >= nextCost;

    const copiesHtml = [0, 1, 2]
      .map((i) => {
        const active = i < state.upgradedGunCopies;
        const safe = state.killsWithCurrentCopy > 0;
        const bg = active
          ? safe
            ? 'linear-gradient(180deg,#00e676,#00c853)'
            : 'linear-gradient(180deg,#ffd54f,#ff9800)'
          : 'rgba(30,41,59,0.75)';
        const border = active ? '#ffffff' : 'rgba(148,163,184,0.35)';
        return `
          <div style="
            flex:1; padding:12px 10px; border-radius:14px; text-align:center;
            background:${bg}; border:3px solid ${border};
            color:${active ? '#0f172a' : '#64748b'}; font-weight:900; font-size:0.95rem;
            box-shadow:${active ? '0 4px 16px rgba(255,213,79,0.35)' : 'none'};
          ">
            <div style="font-size:1.45rem;">${active ? '🔫' : '✖'}</div>
            <div>COPY #${i + 1}</div>
            <div style="font-size:0.75rem; opacity:0.85;">${active ? (safe ? 'LOCKED SAFE' : 'ACTIVE') : 'EMPTY'}</div>
          </div>
        `;
      })
      .join('');

    const skinsHtml = MONK_SKINS.map((skin) => {
      const unlocked = state.unlockedSkins.includes(skin.id);
      const equipped = state.activeSkin === skin.id;
      const hexFur = '#' + skin.furColor.toString(16).padStart(6, '0');
      const hexSash = '#' + skin.sashColor.toString(16).padStart(6, '0');
      let btnLabel = equipped
        ? 'EQUIPPED'
        : unlocked
          ? 'EQUIP'
          : skin.unlockOnly
            ? 'BEAT BOSS'
            : `💎 ${skin.cost}`;
      const disabled = skin.unlockOnly && !unlocked;
      return `
        <div style="
          display:flex; align-items:center; justify-content:space-between; gap:10px;
          background:rgba(30,41,59,0.8); border:2px solid ${equipped ? '#00e676' : 'rgba(255,255,255,0.14)'};
          border-radius:14px; padding:10px 12px;
        ">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="
              width:38px; height:38px; border-radius:50%;
              background:radial-gradient(circle at 35% 35%, ${hexFur}, #111);
              border:4px solid ${hexSash}; flex-shrink:0;
              display:flex; align-items:center; justify-content:center; font-size:1.1rem;
            ">${skin.hasCrown ? '👑' : '🐵'}</div>
            <div>
              <div style="font-weight:800; font-size:0.95rem;">${skin.name}</div>
              <div style="font-size:0.76rem; color:#94a3b8;">${skin.description}</div>
            </div>
          </div>
          <button
            data-action="skin"
            data-skin="${skin.id}"
            ${disabled ? 'disabled' : ''}
            class="monk-btn ${equipped ? 'vr' : 'secondary'}"
            style="padding:7px 14px; font-size:0.82rem; min-width:96px; opacity:${disabled ? 0.5 : 1};"
          >${btnLabel}</button>
        </div>
      `;
    }).join('');

    this.overlayEl.innerHTML = `
      <div class="monk-panel" style="
        width:min(920px, 96vw); max-height:90vh; overflow-y:auto;
        padding:22px 26px; color:#fff; position:relative;
        border:4px solid ${this.activeTab === 'upgrade' ? '#ffd54f' : '#38bdf8'};
        background:linear-gradient(165deg, rgba(15,23,42,0.96), rgba(23,37,64,0.96));
      ">
        <!-- Top Header -->
        <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; margin-bottom:16px;">
          <div>
            <div style="font-size:1.55rem; font-weight:900; letter-spacing:0.02em; color:#ffeb3b;">
              ${this.activeTab === 'shop' ? '🐵 MONK PLUSH SHOP' : '⚡ CRYSTAL UPGRADE STATION'}
            </div>
            <div style="font-size:0.86rem; color:#cbd5e1;">
              Spend Crystals on gear & skins, or risk 3 upgraded weapon copies!
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:12px;">
            <div style="
              background:rgba(0,229,255,0.16); border:2px solid #00e5ff; border-radius:14px;
              padding:8px 14px; font-weight:900; font-size:1.05rem; color:#7ef9ff;
            ">💎 ${state.crystals} CRYSTALS</div>
            <div style="
              background:rgba(255,213,79,0.16); border:2px solid #ffd54f; border-radius:14px;
              padding:8px 14px; font-weight:900; font-size:1.05rem; color:#ffe082;
            ">☠ ${state.kills} KILLS</div>
            <button data-action="close" class="monk-btn danger" style="padding:8px 16px; font-size:0.9rem;">✕ CLOSE</button>
          </div>
        </div>

        <!-- Tabs -->
        <div style="display:flex; gap:12px; margin-bottom:18px;">
          <button data-action="tab-shop" class="monk-btn ${this.activeTab === 'shop' ? 'secondary' : ''}" style="
            flex:1; opacity:${this.activeTab === 'shop' ? 1 : 0.65};
            ${this.activeTab !== 'shop' ? 'background:#1e293b; box-shadow:0 4px 0 #0f172a;' : ''}
          ">🛒 MONK PLUSH SHOP & SKINS</button>
          <button data-action="tab-upgrade" class="monk-btn ${this.activeTab === 'upgrade' ? '' : ''}" style="
            flex:1; opacity:${this.activeTab === 'upgrade' ? 1 : 0.65};
            ${this.activeTab !== 'upgrade' ? 'background:#1e293b; box-shadow:0 4px 0 #0f172a;' : ''}
          ">⚡ WEAPON UPGRADE STATION (3-COPY RULE)</button>
        </div>

        ${
          this.feedbackMsg
            ? `<div style="
                margin-bottom:14px; padding:10px 16px; border-radius:12px;
                background:rgba(15,23,42,0.8); border:2px solid ${this.feedbackColor};
                color:${this.feedbackColor}; font-weight:800; text-align:center;
              ">${this.feedbackMsg}</div>`
            : ''
        }

        ${
          this.activeTab === 'shop'
            ? `
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:18px;">
            <!-- Gear Column -->
            <div style="display:flex; flex-direction:column; gap:10px;">
              <div style="font-weight:900; font-size:1.05rem; color:#7ef9ff; margin-bottom:2px;">🎒 AMMO, GEAR & BUDDY TREATS</div>
              ${this.renderGearCard('buy-shells', '🔫 +24 Weapon Shells', `Current: ${state.shells} shells`, '💎 10')}
              ${this.renderGearCard('buy-grenades', '💣 +3 Cartoon Grenades', `Current: ${state.grenades} grenades`, '💎 15')}
              ${this.renderGearCard('buy-smokes', '💨 +3 Smoke Bombs', `Blinds enemies! Current: ${state.smokeBombs}`, '💎 15')}
              ${this.renderGearCard('buy-med', '❤️ Med Plush (+50 HP)', `HP: ${Math.ceil(state.hp)}/${state.maxHp}`, '💎 15')}
              ${this.renderGearCard('buy-super-bone', '🦴 Boxer Super-Bone', 'Heals Buddy 100% + 20s Super Good Boy Mode!', '💎 15')}
            </div>

            <!-- Skins Column -->
            <div style="display:flex; flex-direction:column; gap:9px;">
              <div style="font-weight:900; font-size:1.05rem; color:#ffeb3b; margin-bottom:2px;">🐵 MONK PLUSH SKINS (NO LEGS!)</div>
              ${skinsHtml}
            </div>
          </div>
        `
            : `
          <div style="display:grid; grid-template-columns:1.1fr 1fr; gap:18px;">
            <!-- Left: Upgrade Action -->
            <div style="
              background:rgba(30,41,59,0.85); border:3px solid rgba(255,213,79,0.5);
              border-radius:18px; padding:18px; display:flex; flex-direction:column; gap:12px;
            ">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="font-size:0.85rem; color:#94a3b8; font-weight:800;">CURRENT WEAPON</span>
                <span style="background:#0284c7; padding:3px 10px; border-radius:999px; font-weight:900; font-size:0.8rem;">TIER ${state.weaponTier} / 5</span>
              </div>
              <div style="font-size:1.45rem; font-weight:900; color:#fff;">${curWep.name}</div>
              <div style="font-size:0.88rem; color:#cbd5e1;">${curWep.description}</div>

              ${
                nextWep
                  ? `
                <div style="
                  background:rgba(15,23,42,0.75); border:2px solid #38bdf8;
                  border-radius:14px; padding:12px; margin-top:4px;
                ">
                  <div style="font-size:0.8rem; color:#7ef9ff; font-weight:800;">NEXT UPGRADE (TIER ${nextWep.tier})</div>
                  <div style="font-size:1.2rem; font-weight:900; color:#ffeb3b;">${nextWep.name}</div>
                  <div style="font-size:0.82rem; color:#cbd5e1; margin-top:2px;">${nextWep.description}</div>
                  <div style="margin-top:8px; font-weight:800; font-size:0.9rem; color:${canUpgrade ? '#69f0ae' : '#ffab40'};">
                    Kills: ${totalKills} / ${nextWep.killsRequired} &nbsp;•&nbsp; Cost: 💎 ${nextCost} ${canUpgrade ? '✅ READY!' : ''}
                  </div>
                </div>
                <button
                  data-action="upgrade-weapon"
                  class="monk-btn vr"
                  style="width:100%; font-size:1.1rem; padding:15px 18px; margin-top:4px; opacity:${canUpgrade ? 1 : 0.6};"
                >⚡ UPGRADE WEAPON (GET 3 COPIES!)</button>
              `
                  : `
                <div style="
                  background:rgba(0,230,118,0.15); border:2px solid #00e676;
                  border-radius:14px; padding:16px; text-align:center; font-weight:900; color:#69f0ae;
                ">🏆 MAX TIER REACHED! YOU WIELD THE MONK BRASS GATLING!</div>
              `
              }
            </div>

            <!-- Right: Nolan's 3-Copy Rule Status -->
            <div style="
              background:rgba(30,41,59,0.85); border:3px solid rgba(56,189,248,0.45);
              border-radius:18px; padding:18px; display:flex; flex-direction:column; gap:12px;
            ">
              <div style="font-weight:900; font-size:1.05rem; color:#ffeb3b;">🔥 NOLAN'S 3-COPY RISK RULE</div>
              <div style="font-size:0.86rem; color:#e2e8f0; line-height:1.45;">
                Upgrading gives you <b>3 COPIES</b> of your stronger weapon.
                <br/>• Score <b>at least 1 kill</b> to lock in your power!
                <br/>• Run out of ammo or get KO'd with <b>0 kills</b> → lose a copy!
                <br/>• Lose all 3 copies with no kills → drop back to the previous tier!
              </div>

              <div style="display:flex; gap:10px; margin-top:4px;">
                ${copiesHtml}
              </div>

              <div style="
                padding:10px 12px; border-radius:12px; font-weight:800; font-size:0.88rem; text-align:center;
                background:${state.upgradedGunCopies > 0 && state.killsWithCurrentCopy === 0 ? 'rgba(255,82,82,0.22)' : 'rgba(0,230,118,0.16)'};
                border:2px solid ${state.upgradedGunCopies > 0 && state.killsWithCurrentCopy === 0 ? '#ff5252' : '#00e676'};
                color:${state.upgradedGunCopies > 0 && state.killsWithCurrentCopy === 0 ? '#ff8a80' : '#69f0ae'};
              ">
                ${
                  state.upgradedGunCopies > 0 && state.killsWithCurrentCopy === 0
                    ? '⚠️ RISK ACTIVE: Score a kill or lose copies!'
                    : state.weaponTier > 1
                      ? `✅ ${state.killsWithCurrentCopy} KILL(S) SCORED WITH CURRENT UPGRADE!`
                      : '🎯 Score 3 kills to unlock your first 3-copy upgrade!'
                }
              </div>

              ${
                state.hasGatlingBonus
                  ? `<div style="padding:8px 12px; border-radius:10px; background:rgba(255,213,79,0.2); border:2px solid #ffd54f; color:#ffe082; font-weight:900; text-align:center;">
                      ⭐ GATLING GUN STEAL BONUS ACTIVE!
                    </div>`
                  : ''
              }
            </div>
          </div>
        `
        }
      </div>
    `;

    // Wire click events
    this.overlayEl.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        if (action === 'close') {
          this.close();
        } else if (action === 'tab-shop') {
          this.activeTab = 'shop';
          this.feedbackMsg = '';
          this.renderDesktop(state);
        } else if (action === 'tab-upgrade') {
          this.activeTab = 'upgrade';
          this.feedbackMsg = '';
          this.renderDesktop(state);
        } else if (action === 'buy-shells') {
          this.runAction(this.callbacks.onBuyShells());
        } else if (action === 'buy-grenades') {
          this.runAction(this.callbacks.onBuyGrenades());
        } else if (action === 'buy-smokes') {
          this.runAction(this.callbacks.onBuySmokes());
        } else if (action === 'buy-med') {
          this.runAction(this.callbacks.onBuyMedPlush());
        } else if (action === 'buy-super-bone') {
          if (this.callbacks.onBuySuperBone) {
            this.runAction(this.callbacks.onBuySuperBone());
          }
        } else if (action === 'upgrade-weapon') {
          this.runAction(this.callbacks.onUpgradeWeapon());
        } else if (action === 'skin') {
          const skinId = btn.getAttribute('data-skin') ?? '';
          this.runAction(this.callbacks.onSelectSkin(skinId));
        }
      });
    });
  }

  private renderGearCard(action: string, title: string, sub: string, price: string): string {
    return `
      <div style="
        display:flex; align-items:center; justify-content:space-between; gap:10px;
        background:rgba(30,41,59,0.8); border:2px solid rgba(255,255,255,0.15);
        border-radius:14px; padding:11px 14px;
      ">
        <div>
          <div style="font-weight:800; font-size:0.98rem;">${title}</div>
          <div style="font-size:0.78rem; color:#94a3b8;">${sub}</div>
        </div>
        <button data-action="${action}" class="monk-btn" style="padding:8px 16px; font-size:0.9rem; min-width:86px;">${price}</button>
      </div>
    `;
  }

  // --- VR 3D World-Space Canvas Rendering & Raycast Interaction ---
  private renderVRPanel(state: PlayerState): void {
    const ctx = this.vrCtx;
    const w = this.vrCanvas.width;
    const h = this.vrCanvas.height;
    this.vrButtons = [];

    ctx.clearRect(0, 0, w, h);

    // Main panel background
    drawRR(ctx, 10, 10, w - 20, h - 20, 30);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = this.activeTab === 'upgrade' ? '#ffd54f' : '#38bdf8';
    ctx.stroke();

    // Header
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 36px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffeb3b';
    ctx.fillText(
      this.activeTab === 'shop' ? '🐵 MONK PLUSH SHOP' : '⚡ UPGRADE STATION',
      38,
      58
    );

    ctx.textAlign = 'right';
    ctx.font = '900 28px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#7ef9ff';
    ctx.fillText(`💎 ${state.crystals}   ☠ ${state.kills}`, w - 180, 58);

    // Close button
    this.addVRButton(
      'close',
      w - 155,
      30,
      120,
      54,
      '✕ CLOSE',
      '#ef4444',
      () => this.close()
    );

    // Tabs
    this.addVRButton(
      'tab-shop',
      38,
      102,
      460,
      56,
      '🛒 SHOP & SKINS',
      this.activeTab === 'shop' ? '#0284c7' : '#334155',
      () => {
        this.activeTab = 'shop';
        this.feedbackMsg = '';
        this.renderVRPanel(state);
      }
    );
    this.addVRButton(
      'tab-upgrade',
      522,
      102,
      464,
      56,
      '⚡ UPGRADE (3 COPIES)',
      this.activeTab === 'upgrade' ? '#d97706' : '#334155',
      () => {
        this.activeTab = 'upgrade';
        this.feedbackMsg = '';
        this.renderVRPanel(state);
      }
    );

    if (this.feedbackMsg) {
      drawRR(ctx, 38, 170, w - 76, 44, 12);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = this.feedbackColor;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = '800 24px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = this.feedbackColor;
      ctx.fillText(this.feedbackMsg, w / 2, 192, w - 110);
    }

    const startY = this.feedbackMsg ? 228 : 182;

    if (this.activeTab === 'shop') {
      // Left: Gear & Buddy Treat buttons
      this.addVRButton(
        'buy-shells',
        38,
        startY,
        455,
        70,
        `🔫 +24 SHELLS (${state.shells}) — 💎 10`,
        '#f59e0b',
        () => this.runAction(this.callbacks.onBuyShells())
      );
      this.addVRButton(
        'buy-grenades',
        38,
        startY + 80,
        455,
        70,
        `💣 +3 GRENADES (${state.grenades}) — 💎 15`,
        '#ea580c',
        () => this.runAction(this.callbacks.onBuyGrenades())
      );
      this.addVRButton(
        'buy-smokes',
        38,
        startY + 160,
        455,
        70,
        `💨 +3 SMOKE BOMBS (${state.smokeBombs}) — 💎 15`,
        '#0891b2',
        () => this.runAction(this.callbacks.onBuySmokes())
      );
      this.addVRButton(
        'buy-med',
        38,
        startY + 240,
        455,
        70,
        `❤️ +50 HP MED PLUSH — 💎 15`,
        '#16a34a',
        () => this.runAction(this.callbacks.onBuyMedPlush())
      );
      this.addVRButton(
        'buy-super-bone',
        38,
        startY + 320,
        455,
        70,
        `🦴 BOXER SUPER-BONE (20s!) — 💎 15`,
        '#ca8a04',
        () => {
          if (this.callbacks.onBuySuperBone) {
            this.runAction(this.callbacks.onBuySuperBone());
          }
        }
      );

      // Right: Skins
      const visibleSkins = MONK_SKINS.slice(0, 5);
      visibleSkins.forEach((skin, idx) => {
        const unlocked = state.unlockedSkins.includes(skin.id);
        const equipped = state.activeSkin === skin.id;
        const label = `${skin.name} — ${equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `💎 ${skin.cost}`}`;
        this.addVRButton(
          `skin-${skin.id}`,
          522,
          startY + idx * 78,
          464,
          68,
          label,
          equipped ? '#00c853' : unlocked ? '#2563eb' : '#475569',
          () => this.runAction(this.callbacks.onSelectSkin(skin.id))
        );
      });
    } else {
      const nextWep = this.getNextWeapon(state);
      const curWep = WEAPON_DEFS[state.activeWeapon];

      ctx.textAlign = 'left';
      ctx.font = '800 28px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`CURRENT: ${curWep.name} (Tier ${state.weaponTier}/5)`, 48, startY + 24);

      if (nextWep) {
        const nextCost = UPGRADE_CRYSTAL_COSTS[nextWep.tier] ?? 20;
        const totalKills = Math.max(state.kills, state.totalKills);
        const can = totalKills >= nextWep.killsRequired && state.crystals >= nextCost;
        ctx.fillStyle = '#ffeb3b';
        ctx.fillText(
          `NEXT: ${nextWep.name} — ${nextWep.killsRequired} Kills & 💎 ${nextCost} (Have ${totalKills} KO, 💎 ${state.crystals})`,
          48,
          startY + 68,
          w - 96
        );

        this.addVRButton(
          'upgrade-weapon',
          48,
          startY + 105,
          w - 96,
          96,
          can
            ? `⚡ UPGRADE TO ${nextWep.name.toUpperCase()} (GET 3 COPIES!)`
            : `🔒 NEED ${nextWep.killsRequired} KILLS & 💎 ${nextCost} TO UPGRADE`,
          can ? '#00c853' : '#475569',
          () => this.runAction(this.callbacks.onUpgradeWeapon())
        );
      } else {
        ctx.fillStyle = '#69f0ae';
        ctx.fillText('🏆 MAX TIER REACHED — MONK BRASS GATLING!', 48, startY + 120);
      }

      // 3-copy visual badges
      ctx.textAlign = 'left';
      ctx.font = '800 24px "Fredoka", system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('3-COPY RISK TRACKER (Score a kill or lose copies!):', 48, startY + 245);

      for (let i = 0; i < 3; i++) {
        const active = i < state.upgradedGunCopies;
        const bx = 48 + i * 315;
        const by = startY + 275;
        drawRR(ctx, bx, by, 290, 96, 18);
        ctx.fillStyle = active
          ? state.killsWithCurrentCopy > 0
            ? '#00c853'
            : '#f59e0b'
          : '#1e293b';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = active ? '#ffffff' : '#475569';
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.font = '900 28px "Fredoka", system-ui, sans-serif';
        ctx.fillStyle = active ? '#0f172a' : '#64748b';
        ctx.fillText(
          active ? `🔫 COPY #${i + 1}` : `✖ EMPTY`,
          bx + 145,
          by + 48
        );
      }
    }

    this.vrTex.needsUpdate = true;
  }

  private addVRButton(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    color: string,
    action: () => void
  ): void {
    const ctx = this.vrCtx;
    const hovered = this.vrHoveredId === id;
    drawRR(ctx, x, y, w, h, 16);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = hovered ? 6 : 3;
    ctx.strokeStyle = hovered ? '#ffffff' : 'rgba(255,255,255,0.65)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 24px "Fredoka", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x + w / 2, y + h / 2, w - 28);

    this.vrButtons.push({ id, x, y, w, h, action });
  }

  public updateVRPointer(aimRay: AimRay, triggerJustPressed: boolean): boolean {
    if (!this.isOpen || !this.isVRMode || !this.vrPanelGroup.visible) return false;

    this.raycaster.set(aimRay.origin, aimRay.direction);
    const hits = this.raycaster.intersectObject(this.vrPanelMesh, false);
    if (hits.length === 0 || !hits[0].uv) {
      this.vrCursorMesh.visible = false;
      if (this.vrHoveredId !== null) {
        this.vrHoveredId = null;
        if (this.lastState) this.renderVRPanel(this.lastState);
      }
      return false;
    }

    const hit = hits[0];
    if (!hit.uv) return false;
    const localPoint = this.vrPanelGroup.worldToLocal(hit.point.clone());
    this.vrCursorMesh.position.set(localPoint.x, localPoint.y, 0.012);
    this.vrCursorMesh.visible = true;

    const cx = hit.uv.x * this.vrCanvas.width;
    const cy = (1 - hit.uv.y) * this.vrCanvas.height;

    let hitBtn: VRButtonRect | null = null;
    for (const btn of this.vrButtons) {
      if (cx >= btn.x && cx <= btn.x + btn.w && cy >= btn.y && cy <= btn.y + btn.h) {
        hitBtn = btn;
        break;
      }
    }

    const newHoverId = hitBtn ? hitBtn.id : null;
    if (newHoverId !== this.vrHoveredId) {
      this.vrHoveredId = newHoverId;
      if (this.lastState) this.renderVRPanel(this.lastState);
    }

    if (triggerJustPressed && hitBtn) {
      hitBtn.action();
      return true;
    }

    return true;
  }
}
