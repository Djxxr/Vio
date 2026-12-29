import { partnerOf, shownSplit, useStore } from '../store';
import { recordVisitFromTab } from '../features/tabs/TabWebview';
import { tabHasDirtyForm } from './tabDiscard';

/** Opens a link on the other side. A page there gives way (Back returns to it), unless someone has
 *  written something on it. */
export async function openBeside(url: string, second = false) {
  const { activeId } = useStore.getState();
  const split = shownSplit(useStore.getState());
  const other = split ? partnerOf([split], activeId) : null;
  if (other && !(await tabHasDirtyForm(other))) {
    const st = useStore.getState();
    const tab = st.tabs.find((t) => t.id === other);
    const el = document.querySelector(`webview[data-tab-id="${CSS.escape(other)}"]`);
    if (tab && el && Boolean(tab.second) === second) {
      recordVisitFromTab(tab, url, '');
      (el as unknown as { src: string }).src = url;
      st.setActive(other);
      return;
    }
  }
  const st = useStore.getState();
  const before = new Set(st.tabs.map((t) => t.id));
  st.newTab(url, { besideId: activeId, background: true, second });
  const opened = useStore.getState().tabs.find((t) => !before.has(t.id));
  if (!opened) return;
  const side = split && split.right === activeId ? 'left' : 'right';
  if (!st.openSplit(opened.id, side, activeId)) st.setActive(opened.id);
}
