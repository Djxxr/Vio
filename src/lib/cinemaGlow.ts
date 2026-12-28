import type { Tab } from '../store/types';

/** Page code: light of the film around it in the theater mode of YouTube. It lies over the page, has a
 *  hole where the film is, and takes no clicks. */
function glow(on: boolean): void {
  type Glow = { stop: () => void };
  const w = window as unknown as { __vioGlow?: Glow };
  w.__vioGlow?.stop();
  delete w.__vioGlow;
  if (!on) return;

  const REACH = 150;
  const EVERY_MS = 125;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 18;
  const paint = canvas.getContext('2d', { alpha: false });
  if (!paint) return;
  Object.assign(canvas.style, {
    position: 'absolute',
    zIndex: '2000',
    pointerEvents: 'none',
    mixBlendMode: 'screen',
    filter: 'blur(36px) saturate(1.4)',
    opacity: '0',
    transition: 'opacity 600ms',
  });
  let last = '';

  const step = () => {
    const video = document.querySelector<HTMLVideoElement>('video.html5-main-video');
    const theater = document.querySelector('ytd-watch-flexy[theater]');
    const r = video?.getBoundingClientRect();
    if (
      !video ||
      !r ||
      !theater ||
      document.fullscreenElement ||
      document.hidden ||
      r.width < 200
    ) {
      canvas.style.opacity = '0';
      return;
    }
    if (!canvas.isConnected) document.documentElement.append(canvas);
    const left = Math.max(0, r.left - REACH);
    const right = Math.min(document.documentElement.clientWidth, r.right + REACH);
    const top = r.top + scrollY;
    const box = [left, right, top, r.left, r.right, r.height].map(Math.round).join();
    if (box !== last) {
      last = box;
      const x1 = r.left - left;
      const x2 = r.right - left;
      const edge = Math.max(1, x1);
      Object.assign(canvas.style, {
        left: `${left + scrollX}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${r.height + REACH}px`,
        clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x1}px 0, ${x2}px 0, ${x2}px ${r.height}px, ${x1}px ${r.height}px, ${x1}px 0)`,
        maskImage: `linear-gradient(#000 ${r.height * 0.8}px, transparent), linear-gradient(90deg, transparent, #000 ${edge}px calc(100% - ${edge}px), transparent)`,
        maskComposite: 'intersect',
      });
    }
    canvas.style.opacity = '0.75';
    if (video.readyState > 1 && !video.seeking) {
      try {
        paint.drawImage(video, 0, 0, 32, 18);
      } catch {}
    }
  };
  const timer = setInterval(step, EVERY_MS);
  step();
  w.__vioGlow = {
    stop: () => {
      clearInterval(timer);
      canvas.remove();
    },
  };
}

const isYouTube = (url: string) => /^https:\/\/(www\.)?youtube\.com\//.test(url);

export function applyCinemaGlow(
  view: { getURL: () => string; executeJavaScript: (code: string) => Promise<unknown> },
  tab: Tab,
  on: boolean,
): void {
  try {
    if (tab.mode === 'tor' || !isYouTube(view.getURL())) return;
    void view.executeJavaScript(`(${glow.toString()})(${on})`).catch(() => {});
  } catch {}
}
