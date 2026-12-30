import type { SensorProps, SensorOptions } from '@dnd-kit/core';
import type { DragEvent as ReactDragEvent } from 'react';
import { TAB_TYPE } from '../../lib/tabTearOff';

/** Far outside: the strip then treats the tab as torn off. */
const OUTSIDE = { x: -10_000, y: -10_000 };

let image: HTMLElement | null = null;

/** The picture under the pointer has to be painted before the drag starts, so it is made on the press. */
export function prepareDragImage(tab: { title: string; favicon?: string }, thumb: string | null) {
  image?.remove();
  image = document.createElement('div');
  image.className = 'tab-drag-ghost is-image';
  const meta = document.createElement('div');
  meta.className = 'tab-drag-ghost-meta';
  const title = document.createElement('span');
  title.textContent = tab.title;
  const picture = (src: string, className: string) => {
    const el = document.createElement('img');
    el.src = src;
    el.className = className;
    return el;
  };
  if (thumb) image.append(picture(thumb, 'tab-drag-ghost-thumb'));
  if (tab.favicon) meta.append(picture(tab.favicon, 'tab-drag-ghost-icon'));
  meta.append(title);
  image.append(meta);
  document.body.append(image);
}

export function dropDragImage() {
  image?.remove();
  image = null;
}

/**
 * A tab dragged by the system itself, for Wayland: no program knows there where its windows are, and only
 * the system can carry the picture of the tab across screens and hand the tab to the window under it.
 */
export class SystemDragSensor {
  static activators = [
    {
      eventName: 'onDragStartCapture' as const,
      handler: (event: ReactDragEvent, _options: SensorOptions) => {
        const data = event.nativeEvent.dataTransfer;
        if (!data) return false;
        data.setData(TAB_TYPE, '1');
        data.effectAllowed = 'move';
        if (image) data.setDragImage(image, -12, -12);
        return true;
      },
    },
  ];
  autoScrollEnabled = false;

  constructor(props: SensorProps<SensorOptions>) {
    const start = props.event as DragEvent;
    let inside = true;
    let over = false;
    const stop = new AbortController();
    const on = (name: 'dragover' | 'dragleave' | 'drop' | 'dragend', fn: (e: DragEvent) => void) =>
      window.addEventListener(name, fn, { capture: true, signal: stop.signal });
    const finish = (dropped: boolean) => {
      if (over) return;
      over = true;
      stop.abort();
      dropDragImage();
      if (dropped) props.onEnd();
      else props.onCancel();
    };
    on('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      inside = true;
      props.onMove({ x: e.clientX, y: e.clientY });
    });
    on('dragleave', (e) => {
      if (e.relatedTarget) return;
      inside = false;
      props.onMove(OUTSIDE);
    });
    on('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      finish(true);
    });
    // Inside without a drop is Escape.
    on('dragend', () => finish(!inside));
    void window.shell?.tabDrag?.(true);
    props.onStart({ x: start.clientX, y: start.clientY });
  }
}
