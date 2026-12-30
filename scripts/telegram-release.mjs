// Posts the Polish notes of a version from CHANGELOG.md to a Telegram group topic.
//   node scripts/telegram-release.mjs [version]
// TELEGRAM_BOT_TOKEN: token of the bot. TELEGRAM_TOPIC_LINK: link copied from the topic or a message in it.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const REPO = 'https://github.com/Djxxr/Vio';

export function parseTopicLink(link) {
  const m = /^https:\/\/t\.me\/(?:c\/(\d+)|([A-Za-z]\w+))(?:\/(\d+))?(?:\/\d+)?\/?(?:\?.*)?$/.exec(
    String(link || '').trim(),
  );
  if (!m) return null;
  const thread = Number(m[3] || 0);
  // Topic 1 is "General": Telegram wants no topic id there.
  return { chat: m[1] ? `-100${m[1]}` : `@${m[2]}`, thread: thread > 1 ? thread : undefined };
}

export function polishNotes(changelog, version) {
  const part = changelog.replace(/\r/g, '').split(`## ${version}\n`)[1]?.split('\n## ')[0] || '';
  const list = part.split('### PL\n')[1]?.split('\n### ')[0] || '';
  return list
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).trim());
}

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function buildMessage(version, notes) {
  return [
    `<b>Vio ${version}</b>`,
    '',
    'Co nowego:',
    ...notes.map((n) => `• ${escape(n)}`),
    '',
    `<a href="${REPO}/releases/tag/v${version}">Pobierz</a>`,
    `Repo: ${REPO}`,
  ].join('\n');
}

/** Only when nothing left this computer. After any other error the message may have arrived already. */
export function neverConnected(err) {
  const cause = err?.cause;
  const all = cause?.errors?.length ? cause.errors : [cause];
  return all.every(
    (e) =>
      e?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
      e?.syscall === 'connect' ||
      e?.syscall === 'getaddrinfo',
  );
}

async function send(url, options, pause = 20_000) {
  for (let left = 4; ; left -= 1) {
    try {
      return await fetch(url, options);
    } catch (err) {
      // The address holds the token, so only the reason is written down.
      if (!left || !neverConnected(err))
        throw new Error(`Telegram: ${err.cause?.code || err.name}`);
      console.log('No connection with Telegram, trying again');
      await new Promise((r) => setTimeout(r, pause));
    }
  }
}

async function main() {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_TOPIC_LINK: link } = process.env;
  if (!token || !link) {
    console.log('Telegram is not set up, nothing sent');
    return;
  }
  const target = parseTopicLink(link);
  if (!target) throw new Error('TELEGRAM_TOPIC_LINK is not a t.me link');
  const version = process.argv[2] || JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  const notes = polishNotes(fs.readFileSync('CHANGELOG.md', 'utf8'), version);
  if (!notes.length) throw new Error(`No Polish notes for ${version}`);
  const res = await send(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: target.chat,
      message_thread_id: target.thread,
      text: fs.readFileSync('scripts/tabela.html', 'utf8'),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.ok) throw new Error(`Telegram: ${body.description || res.status}`);
  console.log(`Sent table ${body.result?.message_id ? 'ok' : ''}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
