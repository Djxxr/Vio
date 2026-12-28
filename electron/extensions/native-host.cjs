'use strict';

const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// chrome.runtime.connectNative: an extension talks to an app on the computer, which registered itself
// for Chrome and named the extensions it trusts. Replaces the version of electron-chrome-extensions,
// which found no app on a Windows in another language and broke messages with letters beyond ASCII or
// longer than one chunk.

const NAME = /^[a-z0-9_]+(\.[a-z0-9_]+)*$/;
const MAX_FROM_HOST = 1024 * 1024;

/** One message on the pipe: its length in bytes, then JSON. */
function encode(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}

/** Collects chunks and calls `onMessage` for each whole message. False: this is not the protocol. */
function decoder(onMessage) {
  let rest = Buffer.alloc(0);
  return (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    while (rest.length >= 4) {
      const size = rest.readUInt32LE(0);
      if (size > MAX_FROM_HOST) return false;
      if (rest.length < 4 + size) return true;
      const text = rest.subarray(4, 4 + size).toString('utf8');
      rest = rest.subarray(4 + size);
      try {
        onMessage(JSON.parse(text));
      } catch {
        return false;
      }
    }
    return true;
  };
}

// The name of the default value is translated ("(Domyślna)"), its type is not.
const defaultValue = (output) => /\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(output)?.[1] || null;

function fromRegistry(name) {
  const read = (root, view) =>
    new Promise((resolve) => {
      const args = ['query', `${root}\\NativeMessagingHosts\\${name}`, '/ve', ...view];
      execFile('reg', args, { windowsHide: true }, (err, out) =>
        resolve(err ? null : defaultValue(out)),
      );
    });
  const roots = ['Software\\Google\\Chrome', 'Software\\Microsoft\\Edge', 'Software\\Chromium'];
  return Promise.all(
    roots.flatMap((r) => [
      read(`HKCU\\${r}`, []),
      read(`HKLM\\${r}`, ['/reg:64']),
      read(`HKLM\\${r}`, ['/reg:32']),
    ]),
  );
}

async function manifestFiles(name) {
  if (process.platform === 'win32') return (await fromRegistry(name)).filter(Boolean);
  const config = path.join(os.homedir(), '.config');
  return [
    path.join(config, 'google-chrome', 'NativeMessagingHosts'),
    path.join(config, 'chromium', 'NativeMessagingHosts'),
    path.join(config, 'BraveSoftware', 'Brave-Browser', 'NativeMessagingHosts'),
    '/etc/opt/chrome/native-messaging-hosts',
    '/etc/chromium/native-messaging-hosts',
  ].map((dir) => path.join(dir, `${name}.json`));
}

async function findHost(name, extensionId) {
  if (!NAME.test(name)) return { error: 'Invalid native messaging host name specified.' };
  for (const file of await manifestFiles(name)) {
    let config;
    try {
      config = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      continue;
    }
    if (config?.name !== name || config.type !== 'stdio' || typeof config.path !== 'string')
      continue;
    const origin = `chrome-extension://${extensionId}/`;
    if (!Array.isArray(config.allowed_origins) || !config.allowed_origins.includes(origin))
      return { error: 'Access to the specified native messaging host is forbidden.' };
    return { program: path.resolve(path.dirname(file), config.path), origin };
  }
  return { error: 'Specified native messaging host not found.' };
}

function start({ program, origin }) {
  const options = {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    cwd: path.dirname(program),
  };
  if (process.platform === 'win32' && /\.(bat|cmd)$/i.test(program)) {
    // Batch files run only in cmd. The address has nothing that cmd would take for an order.
    if (/["%]/.test(program)) throw new Error('Unsupported path of the native messaging host.');
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${program}" ${origin}"`], {
      ...options,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(program, [origin], options);
}

/** Runs the app and passes messages until either side is done. */
async function open(name, extensionId, { onMessage, onClose }) {
  const host = await findHost(name, extensionId);
  if (host.error) throw new Error(host.error);
  const child = start(host);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    child.stdin.end();
    // An app that does not leave when its input closes is stopped.
    setTimeout(() => child.kill(), 2000).unref();
    onClose();
  };
  const take = decoder(onMessage);
  child.stdout.on('data', (chunk) => {
    if (!closed && !take(chunk)) close();
  });
  child.stdin.on('error', close);
  child.on('error', close);
  child.on('exit', close);
  return { send: (message) => !closed && child.stdin.write(encode(message)), close };
}

/** Takes the place of the handlers of electron-chrome-extensions; its page side stays. */
function register({ handle }) {
  const permission = { permission: 'nativeMessaging' };
  const ports = new Map();
  handle(
    'runtime.connectNative',
    async ({ extension, sender }, connectionId, name) => {
      const channel = `crx-native-msg-${connectionId}`;
      const waiting = [];
      let port = null;
      const receive = (_event, message) => (port ? port.send(message) : waiting.push(message));
      const tell = (...args) => {
        if (!sender.isDestroyed?.()) sender.send(...args);
      };
      const onClose = () => {
        ports.delete(connectionId);
        sender.ipc?.off(channel, receive);
        tell(`${channel}-disconnect`);
      };
      sender.ipc.on(channel, receive);
      try {
        port = await open(String(name), extension.id, {
          onMessage: (message) => tell(channel, message),
          onClose,
        });
      } catch (err) {
        console.warn('[ext] native host', name, err.message);
        onClose();
        return;
      }
      ports.set(connectionId, { port, extensionId: extension.id });
      sender.once?.('destroyed', () => port.close());
      waiting.forEach((message) => port.send(message));
    },
    permission,
  );
  handle(
    'runtime.disconnectNative',
    ({ extension }, connectionId) => {
      const entry = ports.get(connectionId);
      if (entry?.extensionId === extension.id) entry.port.close();
    },
    permission,
  );
  handle(
    'runtime.sendNativeMessage',
    ({ extension }, name, message) =>
      new Promise((resolve, reject) => {
        let answered = false;
        open(String(name), extension.id, {
          onMessage: (value) => {
            answered = true;
            resolve(value);
            port?.close();
          },
          onClose: () => answered || reject(new Error('Native host has exited.')),
        }).then((opened) => {
          port = opened;
          port.send(message);
        }, reject);
        let port = null;
      }),
    permission,
  );
  return {
    forget: (extensionId) => {
      for (const { port, extensionId: id } of [...ports.values()])
        if (id === extensionId) port.close();
    },
    closeAll: () => [...ports.values()].forEach(({ port }) => port.close()),
  };
}

module.exports = { register, encode, decoder, defaultValue, NAME };
