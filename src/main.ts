import './style.css';
import './pixel-ui.css';
import { loadGameData } from './data';
import { GameScene } from './scenes/game';
import { loadSaveData } from './systems/storage';

function showFatalError(container: HTMLElement, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  container.dataset.bootError = 'true';
  const wrapper = document.createElement('section');
  wrapper.className = 'boot-error';
  wrapper.setAttribute('role', 'alert');

  const inner = document.createElement('div');
  const title = document.createElement('h1');
  title.textContent = 'Failed to start game scene';
  const body = document.createElement('p');
  body.textContent = message;

  inner.append(title, body);
  wrapper.append(inner);
  container.replaceChildren(wrapper);
}

const container = document.getElementById('app');
if (!container) {
  throw new Error('Missing root #app container element.');
}

let activeScene: GameScene | null = null;

async function boot(): Promise<void> {
  const gameData = loadGameData();
  const saved = loadSaveData();
  const params = new URLSearchParams(window.location.search);
  const shadowsEnabled =
    params.has('shadows') ? params.get('shadows') !== '0' : saved.settings.shadows;
  const bloomEnabled =
    params.has('bloom') ? params.get('bloom') !== '0' : saved.settings.bloom;
  const autoStart = params.get('play') === '1';

  const scene = new GameScene({
    container: container as HTMLElement,
    gameData,
    shadowsEnabled,
    bloomEnabled,
    initialSettings: {
      ...saved.settings,
      shadows: shadowsEnabled,
      bloom: bloomEnabled,
    },
    autoStart,
  });
  activeScene = scene;
  await scene.start();
}

window.addEventListener('beforeunload', () => {
  activeScene?.dispose();
  activeScene = null;
});

boot().catch((error: unknown) => {
  console.error('Boot failed:', error);
  showFatalError(container, error);
});
