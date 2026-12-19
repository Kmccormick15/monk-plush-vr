import type { GameMode } from '../types';

export interface MainMenuRecords {
  highestLevel: number;
  bestWave: number;
  totalKills: number;
  bossVictories: number;
  unlockedSkinsCount: number;
}

export interface MainMenuCallbacks {
  onEnterVR: (mode: GameMode) => Promise<void> | void;
  onPlayDesktop: (mode: GameMode) => void;
}

const MODE_OPTIONS: Array<{
  mode: GameMode;
  icon: string;
  title: string;
  tag: string;
  accent: string;
}> = [
  {
    mode: 'hub',
    icon: '🏔️',
    title: 'Mountain Hub',
    tag: 'Recommended • Lv 1–100',
    accent: '#38bdf8'
  },
  {
    mode: 'skywar',
    icon: '✈️',
    title: 'Red vs Blue Sky War',
    tag: 'Runway Planes & Gatling!',
    accent: '#ff5252'
  },
  {
    mode: 'zombies',
    icon: '🧟',
    title: 'Zombie Survival',
    tag: 'Plush-Zombie Waves!',
    accent: '#76ff03'
  },
  {
    mode: 'boss',
    icon: '👑',
    title: 'Boss Arena',
    tag: 'Lv 100 Crystal Titan!',
    accent: '#e040fb'
  }
];

export class MainMenu {
  private root: HTMLElement;
  private container: HTMLDivElement;
  private callbacks: MainMenuCallbacks;
  private selectedMode: GameMode = 'hub';
  private vrSupported = false;
  private vrStatusEl: HTMLDivElement | null = null;
  private vrBtnEl: HTMLButtonElement | null = null;
  private visible = true;
  private records: MainMenuRecords = {
    highestLevel: 1,
    bestWave: 0,
    totalKills: 0,
    bossVictories: 0,
    unlockedSkinsCount: 1
  };

  constructor(uiRoot: HTMLElement, callbacks: MainMenuCallbacks) {
    this.root = uiRoot;
    this.callbacks = callbacks;

    this.container = document.createElement('div');
    this.container.id = 'monk-main-menu';
    this.container.style.cssText = `
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 50;
      pointer-events: auto;
      background: radial-gradient(circle at 50% 35%, rgba(15, 23, 42, 0.35) 0%, rgba(9, 14, 28, 0.78) 100%);
    `;
    this.root.appendChild(this.container);
    this.render();
    this.detectWebXR();
  }

  public get isVisible(): boolean {
    return this.visible;
  }

  public setRecords(records: MainMenuRecords): void {
    this.records = { ...records };
    if (this.visible) {
      this.render();
      this.updateVRStatusUI();
    }
  }

  public show(defaultMode?: GameMode): void {
    if (defaultMode) this.selectedMode = defaultMode;
    this.visible = true;
    this.container.style.display = 'flex';
    this.render();
    this.updateVRStatusUI();
  }

  public hide(): void {
    this.visible = false;
    this.container.style.display = 'none';
  }

  private async detectWebXR(): Promise<void> {
    try {
      if (navigator.xr && typeof navigator.xr.isSessionSupported === 'function') {
        this.vrSupported = await navigator.xr.isSessionSupported('immersive-vr');
      } else {
        this.vrSupported = false;
      }
    } catch {
      this.vrSupported = false;
    }
    this.updateVRStatusUI();
  }

  private updateVRStatusUI(): void {
    if (!this.vrStatusEl || !this.vrBtnEl) return;
    if (this.vrSupported) {
      this.vrBtnEl.style.boxShadow =
        '0 6px 0 #007a33, 0 0 32px rgba(0, 230, 118, 0.7)';
      this.vrStatusEl.innerHTML =
        '🟢 <b>Meta Quest 3 WebXR Detected!</b> Put on your headset & press Enter VR!';
      this.vrStatusEl.style.color = '#69f0ae';
    } else {
      const isHttps = window.location.protocol === 'https:';
      this.vrStatusEl.innerHTML = isHttps
        ? '🥽 Open this HTTPS link in <b>Meta Quest 3 Browser</b> to play in full VR — or click <b>Play on Desktop</b> below!'
        : '🥽 For Meta Quest 3 VR, launch with <b>Launch-Monk-Plush-VR.command</b> (HTTPS required for WebXR) — or preview now on Desktop!';
      this.vrStatusEl.style.color = '#bae6fd';
    }
  }

  private render(): void {
    const modePills = MODE_OPTIONS.map((opt) => {
      const active = this.selectedMode === opt.mode;
      return `
        <button
          data-mode="${opt.mode}"
          style="
            cursor: pointer;
            pointer-events: auto;
            flex: 1 1 165px;
            text-align: left;
            padding: 10px 13px;
            border-radius: 16px;
            border: 3px solid ${active ? opt.accent : 'rgba(255,255,255,0.2)'};
            background: ${active ? 'rgba(30, 58, 138, 0.72)' : 'rgba(15, 23, 42, 0.72)'};
            color: #ffffff;
            transition: transform 0.1s ease, border-color 0.12s ease, background 0.12s ease;
            box-shadow: ${active ? `0 0 18px ${opt.accent}55` : 'none'};
          "
        >
          <div style="display:flex; align-items:center; gap:7px; font-weight:900; font-size:0.95rem;">
            <span style="font-size:1.25rem;">${opt.icon}</span>
            <span>${opt.title}</span>
          </div>
          <div style="font-size:0.74rem; color:${active ? '#e0f2fe' : '#94a3b8'}; margin-top:2px; font-weight:700;">
            ${opt.tag}
          </div>
        </button>
      `;
    }).join('');

    this.container.innerHTML = `
      <div class="monk-panel" style="
        width: min(820px, 95vw);
        padding: 26px 30px 22px;
        text-align: center;
        border: 4px solid rgba(255, 235, 59, 0.75);
        background: linear-gradient(170deg, rgba(15, 23, 42, 0.88) 0%, rgba(23, 37, 84, 0.90) 100%);
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255,255,255,0.2);
      ">
        <!-- Nolan Badge -->
        <div style="
          display: inline-flex; align-items: center; gap: 8px;
          background: linear-gradient(90deg, #ff7043, #ffca28);
          color: #1e1b4b; font-weight: 900; font-size: 0.82rem;
          padding: 5px 16px; border-radius: 999px;
          letter-spacing: 0.04em; text-transform: uppercase;
          box-shadow: 0 4px 12px rgba(255, 112, 67, 0.4);
          margin-bottom: 10px;
        ">
          ✨ Designed from Nolan's Voice Notes ✨
        </div>

        <!-- Giant Cartoon Logo -->
        <h1 style="
          margin: 0;
          font-size: clamp(2.3rem, 5.5vw, 3.85rem);
          font-weight: 900;
          line-height: 1.02;
          letter-spacing: 0.02em;
          background: linear-gradient(180deg, #fff59d 0%, #ffca28 45%, #ff7043 100%);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          filter: drop-shadow(0 5px 0 #3e1f00) drop-shadow(0 10px 24px rgba(0,0,0,0.5));
        ">MONK PLUSH VR</h1>

        <div style="
          margin-top: 6px;
          font-size: clamp(0.98rem, 2.2vw, 1.22rem);
          font-weight: 800;
          color: #7ef9ff;
          letter-spacing: 0.04em;
          text-shadow: 0 2px 8px rgba(0,0,0,0.6);
        ">
          No Legs. All Arms. Total Mayhem. 🐵💪
        </div>

        <!-- Persistent Records & Career Stats Strip -->
        <div id="menu-records-strip" style="
          margin-top: 10px;
          display: inline-flex; flex-wrap: wrap; justify-content: center; gap: 8px 14px;
          padding: 6px 16px; border-radius: 999px;
          background: rgba(15, 23, 42, 0.72);
          border: 2px solid rgba(56, 189, 248, 0.45);
          font-size: 0.78rem; font-weight: 800; color: #e0f2fe;
        ">
          <span>🏔️ Best Lv <b style="color:#ffeb3b;">${this.records.highestLevel}</b></span>
          <span>🧟 Best Wave <b style="color:#76ff03;">${this.records.bestWave}</b></span>
          <span>👑 Bosses <b style="color:#ea80fc;">${this.records.bossVictories}</b></span>
          <span>☠ Total KOs <b style="color:#ffab40;">${this.records.totalKills}</b></span>
          <span>🐵 Skins <b style="color:#7ef9ff;">${this.records.unlockedSkinsCount}/6</b></span>
        </div>

        <!-- Primary Launch Buttons -->
        <div style="
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
          gap: 14px;
          margin-top: 20px;
        ">
          <button id="btn-enter-vr" class="monk-btn vr" style="
            font-size: 1.12rem;
            padding: 16px 20px;
            display: flex; flex-direction: column; align-items: center; gap: 3px;
          ">
            <span>🥽 ENTER VR (META QUEST 3)</span>
            <span style="font-size: 0.76rem; font-weight: 700; opacity: 0.92;">
              Gorilla-Tag Palm Locomotion • Full WebXR
            </span>
          </button>

          <button id="btn-play-desktop" class="monk-btn secondary" style="
            font-size: 1.12rem;
            padding: 16px 20px;
            display: flex; flex-direction: column; align-items: center; gap: 3px;
          ">
            <span>🖥️ PLAY ON DESKTOP</span>
            <span style="font-size: 0.76rem; font-weight: 700; opacity: 0.92;">
              Keyboard & Mouse Preview • Instant Action
            </span>
          </button>
        </div>

        <div id="vr-status-line" style="
          margin-top: 10px;
          font-size: 0.82rem;
          font-weight: 700;
          color: #bae6fd;
          min-height: 20px;
        "></div>

        <!-- Mode Selector -->
        <div style="margin-top: 16px; text-align: left;">
          <div style="
            font-size: 0.78rem; font-weight: 900; letter-spacing: 0.06em;
            color: #94a3b8; text-transform: uppercase; margin-bottom: 8px;
          ">Choose Starting Arena (1-Click Jump):</div>
          <div style="display: flex; flex-wrap: wrap; gap: 10px;">
            ${modePills}
          </div>
        </div>

        <!-- Quick Controls Bar -->
        <div style="
          margin-top: 16px;
          padding: 10px 14px;
          border-radius: 14px;
          background: rgba(15, 23, 42, 0.65);
          border: 2px solid rgba(255, 255, 255, 0.12);
          display: flex; flex-wrap: wrap; justify-content: center; gap: 10px 18px;
          font-size: 0.78rem; color: #cbd5e1; font-weight: 700;
        ">
          <span>🙌 <b>VR:</b> Arms Only (Push Hard = Fly Far!) • Right Stick Click: Gun ↔ Hand • Both Middle-Finger Grips: Grab & Climb • Right Stick: Snap-Turn • Trigger: Shoot</span>
          <span>⌨️ <b>Desktop:</b> WASD + Space + Shift Slap-Dash • H Gun ↔ Hand • LMB Shoot • F Pet Scout • G/RMB Grenade • Q Smoke • E Interact</span>
        </div>
      </div>
    `;

    this.vrStatusEl = this.container.querySelector('#vr-status-line');
    this.vrBtnEl = this.container.querySelector('#btn-enter-vr');

    this.vrBtnEl?.addEventListener('click', () => {
      this.callbacks.onEnterVR(this.selectedMode);
    });

    this.container
      .querySelector('#btn-play-desktop')
      ?.addEventListener('click', () => {
        this.callbacks.onPlayDesktop(this.selectedMode);
      });

    this.container.querySelectorAll('button[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mode') as GameMode;
        if (mode) {
          this.selectedMode = mode;
          this.render();
          this.updateVRStatusUI();
        }
      });
    });

    this.updateVRStatusUI();
  }
}
