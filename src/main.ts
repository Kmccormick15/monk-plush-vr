import './style.css';
import { GameApp } from './game/GameApp';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

  if (!canvas || !uiRoot) {
    throw new Error('MONK PLUSH VR: Missing #game-canvas or #ui-root mount elements!');
  }

  new GameApp(canvas, uiRoot);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
