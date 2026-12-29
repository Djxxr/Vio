const CODECS = {
  'H.264': 'video/mp4; codecs="avc1.640033"',
  VP9: 'video/webm; codecs="vp09.00.51.08"',
  AV1: 'video/mp4; codecs="av01.0.13M.08"',
};

/** Kinds of 4K film that the graphics card decodes here. The others are work for the processor. */
export async function cardDecodes(): Promise<string[]> {
  const found = await Promise.all(
    Object.entries(CODECS).map(async ([name, contentType]) => {
      const info = await navigator.mediaCapabilities
        .decodingInfo({
          type: 'media-source',
          video: { contentType, width: 3840, height: 2160, bitrate: 25_000_000, framerate: 60 },
        })
        .catch(() => null);
      return info?.supported && info.powerEfficient ? name : '';
    }),
  );
  return found.filter(Boolean);
}

/** Would films in AV1 fall on the processor, while the card can play the same ones in VP9? */
export async function av1BurdensProcessor(): Promise<boolean> {
  const kinds = await cardDecodes();
  return kinds.includes('VP9') && !kinds.includes('AV1');
}
