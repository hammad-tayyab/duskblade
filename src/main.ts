import './style.css';
import { loadGameData } from './data';
import { BootScene } from './scenes/boot';

function showFatalError(container: HTMLElement, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  container.dataset.bootError = 'true';
  const wrapper = document.createElement('section');
  wrapper.className = 'boot-error';
  wrapper.setAttribute('role', 'alert');

  const inner = document.createElement('div');
  const title = document.createElement('h1');
  title.textContent = 'Failed to start 3D test scene';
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

let activeScene: BootScene | null = null;

async function boot(): Promise<void> {
  loadGameData();
  const scene = new BootScene({
    container: container as HTMLElement,
    shadowsEnabled: true,
    bloomEnabled: true,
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
