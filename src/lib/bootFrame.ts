import { applyThemeToDom, useStore } from '../store';

/**
 * Building the whole window blocks the page for a while. The theme and an empty frame (tabs, toolbar,
 * address field) reach the screen before that, in the right colours.
 */
export function afterBootFrame(start: () => void) {
  applyThemeToDom(useStore.getState().settings, window.shell?.windowKind);
  const boot = document.createElement('div');
  boot.id = 'boot';
  boot.innerHTML = '<i></i><i></i>';
  document.body.append(boot);
  requestAnimationFrame(() => setTimeout(start));
}

export function removeBootFrame() {
  document.getElementById('boot')?.remove();
}

export const isBootFrameUp = () => Boolean(document.getElementById('boot'));
