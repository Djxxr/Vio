'use strict';

/**
 * Password CSV files of other browsers and managers. Columns are found by name, so one parser
 * reads Chrome, Edge, Brave, Firefox, Bitwarden, LastPass, 1Password, KeePassXC, Dashlane and
 * Proton Pass exports.
 */
const COLUMNS = {
  url: ['url', 'login_uri', 'website', 'web site', 'origin', 'hostname', 'uri', 'website address'],
  username: ['username', 'login_username', 'login', 'user', 'user name', 'login name', 'email'],
  password: ['password', 'login_password', 'pass'],
  note: ['note', 'notes', 'extra', 'comment', 'comments'],
  totp: ['totp', 'login_totp', 'otpauth', 'otpsecret', 'otp', 'otp secret'],
};

/** RFC 4180: quotes, doubled quotes, and line breaks inside quotes. */
function parseRows(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.search(/[\r\n]|$/));
  const count = (c) => firstLine.split(c).length;
  const sep = [',', ';', '\t'].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}

/** @returns {{ url: string, username: string, password: string, note: string, totp: string }[] | null} */
function parsePasswords(text) {
  const rows = parseRows(text);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, names]) => [
      key,
      names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1,
    ]),
  );
  if (at.url < 0 || at.password < 0) return null;
  const emailAt = header.indexOf('email');
  return rows.slice(1).map((cells) => {
    const get = (key) => (at[key] >= 0 ? cells[at[key]] || '' : '');
    return {
      url: get('url').trim(),
      username: get('username') || (emailAt >= 0 ? cells[emailAt] || '' : ''),
      password: get('password'),
      note: get('note'),
      totp: get('totp').trim(),
    };
  });
}

function cell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Chrome's columns plus `totp`: opens in every browser and manager above. */
function toCsv(entries) {
  const lines = entries.map((e) =>
    [new URL(e.origin).hostname, e.origin, e.username, e.password, e.note, e.totpSecret]
      .map(cell)
      .join(','),
  );
  return ['name,url,username,password,note,totp', ...lines].join('\r\n');
}

module.exports = { parseRows, parsePasswords, toCsv };
