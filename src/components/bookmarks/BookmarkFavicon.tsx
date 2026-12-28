import { hostnameOf } from '../../lib/favicon';
import { useSiteIcon } from '../../lib/siteIcons';

export function BookmarkFavicon({ url, size = 16 }: { url: string; size?: number }) {
  const src = useSiteIcon(url);
  if (src) {
    return (
      <img
        className="bookmarks-bar-fav"
        src={src}
        alt=""
        width={size}
        height={size}
        draggable={false}
      />
    );
  }
  return (
    <span className="bookmarks-bar-fav-letter" style={{ width: size, height: size }} aria-hidden>
      {(hostnameOf(url).charAt(0) || '?').toUpperCase()}
    </span>
  );
}
