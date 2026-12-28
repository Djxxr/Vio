import { useSiteIcon } from '../../lib/siteIcons';
import { SiteGlyph } from '../SiteGlyph';

export function SiteIcon({ url, label }: { url: string; label: string }) {
  const src = useSiteIcon(url);
  return (
    <span className={`pg-fav${src ? '' : ' letter'}`} aria-hidden>
      {src ? <img src={src} alt="" /> : <SiteGlyph url={url} label={label} size={12} />}
    </span>
  );
}
