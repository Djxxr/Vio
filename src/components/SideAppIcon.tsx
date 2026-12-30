import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { SideApp } from '../store';
import { SiteGlyph } from './SiteGlyph';

export function SideAppIcon({ app, size = 18 }: { app: SideApp; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (app.id === 'messenger') return;
    let cancelled = false;
    void (async () => {
      const found =
        (await window.shell?.faviconCacheGet?.(app.url)) ||
        (await window.shell?.faviconCachePut?.(app.url, ''));
      if (!cancelled) setSrc(found || null);
    })();
    return () => {
      cancelled = true;
    };
  }, [app.id, app.url]);

  if (app.id === 'messenger') return <MessageCircle size={size} strokeWidth={1.75} />;
  if (src) return <img src={src} alt="" width={size} height={size} onError={() => setSrc(null)} />;
  return (
    <span className="side-rail-letter">
      <SiteGlyph url={app.url} label={app.label} size={size} />
    </span>
  );
}
