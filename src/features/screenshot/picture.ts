export type Rect = { x: number; y: number; w: number; h: number };
export type Mark = Rect & { kind: 'blur' | 'arrow' | 'frame' };

/** The longest side a canvas can have in Chromium is 32 767. */
const MAX_SIDE = 30_000;

export function canvasOf(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

export async function join(shot: {
  parts: { y: number; png: Uint8Array<ArrayBuffer> }[];
  width: number;
  height: number;
}) {
  const scale = Math.min(1, MAX_SIDE / shot.height);
  const canvas = canvasOf(shot.width * scale, shot.height * scale);
  const ctx = canvas.getContext('2d')!;
  for (const { y, png } of shot.parts) {
    const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
    ctx.drawImage(image, 0, y * scale, image.width * scale, image.height * scale);
    image.close();
  }
  return canvas;
}

export function cut(from: HTMLCanvasElement, r: Rect) {
  const canvas = canvasOf(r.w, r.h);
  canvas.getContext('2d')!.drawImage(from, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** A drag may go in any direction. */
export const upright = ({ x, y, w, h }: Rect): Rect => ({
  x: Math.min(x, x + w),
  y: Math.min(y, y + h),
  w: Math.abs(w),
  h: Math.abs(h),
});

/** Nothing of the text may be left: a few blocks of its mean colour, each moved by a random step. A finer
 *  mosaic can be compared with rendered letters until they match. */
function blur(ctx: CanvasRenderingContext2D, mark: Mark) {
  const { canvas } = ctx;
  const r = upright(mark);
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const w = Math.min(canvas.width, Math.ceil(r.x + r.w)) - x;
  const h = Math.min(canvas.height, Math.ceil(r.y + r.h)) - y;
  if (w < 1 || h < 1) return;
  const block = Math.max(28, h / 2, w / 24);
  const small = canvasOf(Math.ceil(w / block), Math.ceil(h / block));
  const c = small.getContext('2d', { willReadFrequently: true })!;
  c.imageSmoothingQuality = 'high';
  c.drawImage(canvas, x, y, w, h, 0, 0, small.width, small.height);
  const image = c.getImageData(0, 0, small.width, small.height);
  const noise = crypto.getRandomValues(new Uint8Array(image.data.length / 4));
  noise.forEach((n, i) => {
    for (let k = 0; k < 3; k++) image.data[i * 4 + k] += (n / 255 - 0.5) * 48;
    image.data[i * 4 + 3] = 255;
  });
  c.putImageData(image, 0, 0);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#888';
  ctx.fillRect(x, y, w, h);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, x, y, small.width * block, small.height * block);
  ctx.restore();
}

function outline(ctx: CanvasRenderingContext2D, line: number, draw: () => void) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = line * 1.8;
  draw();
  ctx.strokeStyle = '#e5352b';
  ctx.lineWidth = line;
  draw();
  ctx.restore();
}

function arrow(ctx: CanvasRenderingContext2D, { x, y, w, h }: Mark, line: number) {
  const angle = Math.atan2(h, w);
  const head = Math.min(line * 5, Math.hypot(w, h) / 2);
  const tip = (turn: number) =>
    [x + w - head * Math.cos(angle + turn), y + h - head * Math.sin(angle + turn)] as const;
  outline(ctx, line, () => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.moveTo(...tip(0.5));
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(...tip(-0.5));
    ctx.stroke();
  });
}

export function draw(ctx: CanvasRenderingContext2D, mark: Mark, line: number) {
  if (mark.kind === 'blur') blur(ctx, mark);
  else if (mark.kind === 'arrow') arrow(ctx, mark, line);
  else {
    const r = upright(mark);
    outline(ctx, line, () => ctx.strokeRect(r.x, r.y, r.w, r.h));
  }
}

export const toPng = async (canvas: HTMLCanvasElement) => {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('empty picture');
  return new Uint8Array(await blob.arrayBuffer());
};
