'use strict';

/** Runs in the page. A device that the page picked itself always wins. */
module.exports = function preferDevices(chosen) {
  const proto = globalThis.MediaDevices?.prototype;
  if (!proto) return;
  const { getUserMedia, enumerateDevices } = proto;
  const KINDS = { audio: 'audioinput', video: 'videoinput' };

  const isDefault = (id) =>
    id === undefined ||
    id === '' ||
    id === 'default' ||
    (typeof id === 'object' && id !== null && isDefault(id.exact ?? id.ideal ?? ''));
  const isOpen = (c) =>
    c === true ||
    (typeof c === 'object' &&
      c !== null &&
      isDefault(c.deviceId) &&
      !('groupId' in c || 'facingMode' in c || 'mandatory' in c || 'optional' in c));

  /** The same request for the chosen devices, or null while their names are not known here. */
  const narrow = async (devices, constraints, kinds) => {
    const list = await enumerateDevices.call(devices);
    const next = { ...constraints };
    let found = false;
    for (const kind of kinds) {
      const device = list.find((d) => d.kind === KINDS[kind] && d.label === chosen[kind]);
      if (!device) continue;
      found = true;
      next[kind] = { ...(constraints[kind] === true ? {} : constraints[kind]) };
      // "ideal" changes nothing in Electron.
      next[kind].deviceId = { exact: device.deviceId };
    }
    return found ? next : null;
  };

  /** A device that the page names without insisting: Electron would give the first one. */
  const insist = (constraints) => {
    const next = { ...constraints };
    let changed = false;
    for (const kind of Object.keys(KINDS)) {
      const id = constraints?.[kind]?.deviceId;
      const named = typeof id === 'string' ? id : id?.ideal;
      if (typeof named !== 'string' || isDefault(id) || id?.exact) continue;
      next[kind] = { ...constraints[kind], deviceId: { exact: named } };
      changed = true;
    }
    return changed ? next : null;
  };

  const ask = async (devices, wanted) => {
    const insisted = insist(wanted);
    if (insisted) {
      return ask(devices, insisted).catch(() => getUserMedia.call(devices, wanted));
    }
    return askChosen(devices, wanted);
  };

  const askChosen = async (devices, constraints) => {
    const kinds = Object.keys(KINDS).filter((k) => chosen[k] && isOpen(constraints?.[k]));
    if (!kinds.length) return getUserMedia.call(devices, constraints);
    const known = await narrow(devices, constraints, kinds).catch(() => null);
    if (known) {
      // Taken by another program, or too weak for what the page wants.
      return getUserMedia.call(devices, known).catch(() => getUserMedia.call(devices, constraints));
    }
    // Names are hidden until the person allows the site.
    const stream = await getUserMedia.call(devices, constraints);
    if (stream.getTracks().every((t) => !kinds.includes(t.kind) || t.label === chosen[t.kind])) {
      return stream;
    }
    try {
      const now = await narrow(devices, constraints, kinds);
      if (!now) return stream;
      const better = await getUserMedia.call(devices, now);
      stream.getTracks().forEach((t) => t.stop());
      return better;
    } catch {
      return stream;
    }
  };

  proto.getUserMedia = new Proxy(getUserMedia, {
    apply: (_target, self, args) => ask(self, args[0]),
  });
};
