'use strict';

// Pages that open a file from the disk and save it back (drawing, code and photo editors). Electron
// knows only "always" or "never" here, so the page asks through Vio and the answer holds while it is open.

const path = require('node:path');

const allowed = new WeakMap();
const waiting = new WeakMap();

const listOf = (map, ses, origin) => {
  let origins = map.get(ses);
  if (!origins) map.set(ses, (origins = new Map()));
  let list = origins.get(origin);
  if (!list) origins.set(origin, (list = new Map()));
  return list;
};

const isInside = (file, dir) => {
  const way = path.relative(dir, file);
  return way !== '' && !way.startsWith('..') && !path.isAbsolute(way);
};

/** Called for every read and every save. What is refused waits for the question of the page. */
function check(ses, origin, details) {
  const file = String(details?.filePath || '');
  if (!file) return false;
  const files = listOf(allowed, ses, origin);
  if (files.has(file)) return true;
  for (const [dir, isDirectory] of files) if (isDirectory && isInside(file, dir)) return true;
  const list = listOf(waiting, ses, origin);
  if (list.size < 200) list.set(file, details.isDirectory === true);
  return false;
}

/** true or false as the person answered, null when nobody was asked or the page went away. */
async function request(wc, origin, ask) {
  const list = listOf(waiting, wc.session, origin);
  const files = [...list];
  list.clear();
  if (!files.length) return null;
  const answer = await ask(files.map(([file]) => path.basename(file) || file));
  if (!answer) return answer;
  for (const [file, isDirectory] of files) {
    listOf(allowed, wc.session, origin).set(file, isDirectory);
  }
  return true;
}

/** Until the page is closed or left, like the other answers that are not remembered. */
function forget(wc, origin) {
  allowed.get(wc.session)?.delete(origin);
  waiting.get(wc.session)?.delete(origin);
}

module.exports = { check, request, forget };
