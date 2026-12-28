'use strict';

const { net } = require('electron');

/**
 * Pages opened from the disk. Electron lets a file:// page read every file of the user, so a saved or
 * downloaded page could send them away. Here such a page gets an origin of its own and cannot load
 * other files as data: its pictures, styles and scripts still work.
 */
const LOCAL_PAGE_CSP = [
  'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock',
  "connect-src http: https: ws: wss: data: blob:",
  'frame-src http: https: data: blob:',
  "object-src 'none'",
  'worker-src data: blob:',
].join('; ');

async function serveLocalFile(request, fetch = net.fetch) {
  const headers = new Headers();
  // Seeking in a video asks for parts of the file.
  const range = request.headers.get('range');
  if (range) headers.set('range', range);
  let res;
  try {
    res = await fetch(request.url, { bypassCustomProtocolHandlers: true, headers });
  } catch {
    return new Response('', { status: 404 });
  }
  const out = new Headers(res.headers);
  out.set('content-security-policy', LOCAL_PAGE_CSP);
  return new Response(res.body, { status: res.status, headers: out });
}

/** For sessions that show web pages. The window of Vio itself uses the default session. */
function guardLocalPages(ses) {
  try {
    if (!ses.protocol.isProtocolHandled('file')) ses.protocol.handle('file', (r) => serveLocalFile(r));
  } catch (err) {
    console.warn('[local-pages]', err && err.message);
  }
}

module.exports = { guardLocalPages, serveLocalFile, LOCAL_PAGE_CSP };
