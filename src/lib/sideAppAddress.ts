/** What a person types as the address of a side app: "web.whatsapp.com" or a whole address. */
export function sideAppFrom(typed: string, name = ''): { label: string; url: string } | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
  const parts = url.hostname.replace(/^(www|web|app|m)\./, '').split('.');
  const word = parts.length > 1 ? parts[0] : url.hostname;
  return { label: name.trim() || word.charAt(0).toUpperCase() + word.slice(1), url: url.href };
}
