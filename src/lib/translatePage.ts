/** Google can translate only pages it can open itself: public ones, without a login. */
export function canTranslate(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return (
    /^https?:$/.test(protocol) &&
    hostname.includes('.') &&
    !/^[\d.]+$|^\[/.test(hostname) &&
    !/(^|\.)(translate\.goog|translate\.google\.com)$/.test(hostname)
  );
}

export const translatedUrl = (url: string, lang: string) =>
  `https://translate.google.com/translate?sl=auto&tl=${lang}&u=${encodeURIComponent(url)}`;
