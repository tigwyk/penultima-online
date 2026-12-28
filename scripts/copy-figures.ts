import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createGunzip, deflateSync, inflateSync, crc32 } from 'node:zlib';

/** The movements that the game shows. In the last one people shoot. */
const SHEETS = ['Idle', 'Walk', 'Run', 'Attack1', 'Die', 'Attack3'];
/** The pieces of the character creator that the game draws people with. */
const PIECES = [
  'Shadow', 'NakedBody', 'Shoes2', 'Legs1', 'Legs3', 'Chest9', 'Chest10', 'Chest13', 'Chest14', 'Head2', 'Head9', 'Head10', 'Head12', 'Head23', 'Head24',
];
/** What is in their hands: a bow to shoot with, otherwise a sword and a shield. */
const HELD = { Shield1: SHEETS.slice(0, -1), Melee5: SHEETS.slice(0, -1), Ranged7: SHEETS.slice(-1) };
const [FRAME, WIDTH, HEIGHT] = [128, 1920, 1024];
/** Every browser can show a picture this high. */
const ATLAS = { width: 2048, most: 4096 };
const GAP = 1;
/** The pack draws shadows almost black. */
const SHADOW_ALPHA = 0.4;

/** Files in a tar archive, one after the other. */
async function* filesIn(archive: AsyncIterable<Buffer>): AsyncGenerator<{ name: string; data: Buffer }> {
  let chunks: Buffer[] = [];
  let held = 0;
  const source = archive[Symbol.asyncIterator]();
  const take = async (size: number): Promise<Buffer | null> => {
    while (held < size) {
      const { done, value } = await source.next();
      if (done) return null;
      chunks.push(value);
      held += value.length;
    }
    const all = Buffer.concat(chunks);
    chunks = [all.subarray(size)];
    held -= size;
    return all.subarray(0, size);
  };
  for (let header = await take(512); header && header[0] !== 0; header = await take(512)) {
    const text = (from: number, to: number) => header!.toString('utf8', from, to).replace(/\0.*$/s, '');
    const size = parseInt(text(124, 136), 8) || 0;
    const data = await take(Math.ceil(size / 512) * 512);
    if (!data) throw new Error('The package ends too early');
    yield { name: text(0, 100), data: data.subarray(0, size) };
  }
}

/** The four channels of a PNG as this pack saves them: 8 bits each, not interlaced. */
function decode(png: Buffer): Buffer {
  if (png.readUInt32BE(16) !== WIDTH || png.readUInt32BE(20) !== HEIGHT || png.readUInt32BE(24) !== 0x08060000 || png[28] !== 0) {
    throw new Error('A sheet is not the kind of picture that was expected');
  }
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const row = WIDTH * 4;
  const pixels = Buffer.alloc(row * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const filter = raw[y * (row + 1)]!;
    for (let x = 0; x < row; x++) {
      const left = x < 4 ? 0 : pixels[y * row + x - 4]!;
      const up = y === 0 ? 0 : pixels[(y - 1) * row + x]!;
      const corner = x < 4 || y === 0 ? 0 : pixels[(y - 1) * row + x - 4]!;
      pixels[y * row + x] = raw[y * (row + 1) + 1 + x]! + [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter]!;
    }
  }
  return pixels;
}

function paeth(left: number, up: number, corner: number): number {
  const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

function encode(pixels: Buffer, width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The part of a frame that is not empty. */
function boxOf(pixels: Buffer, x0: number, y0: number) {
  let [left, top, right, bottom] = [FRAME, FRAME, -1, -1];
  for (let y = 0; y < FRAME; y++) {
    for (let x = 0; x < FRAME; x++) {
      if (pixels[((y0 + y) * WIDTH + x0 + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  return right < 0 ? { left: 0, top: 0, width: 0, height: 0 } : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * Gathers the pieces from the Unity package of the character creator into one picture without their empty borders, `pieces.png`.
 * `pieces.json` says where each frame is: x, y, width and height there, and left and top in its frame of 128 pixels.
 */
export async function copyFigures(unityPackage: string, target: string): Promise<void> {
  const wanted = new Map([...PIECES.map((piece) => [piece, SHEETS] as const), ...Object.entries(HELD)].flatMap(([piece, sheets]) => sheets.map((sheet) => [`/spritesheets/${piece}/${sheet}.png`, { piece, sheet }] as const)));
  const frames: { piece: string; sheet: string; index: number; pixels: Buffer; box: ReturnType<typeof boxOf> }[] = [];
  let asset: Buffer | null = null;
  // In a package every file is a folder: first `asset`, its content, and later `pathname`.
  for await (const { name, data } of filesIn(createReadStream(unityPackage).pipe(createGunzip()))) {
    if (name.endsWith('/asset')) asset = Buffer.from(data);
    if (!name.endsWith('/pathname')) continue;
    const file = data.toString('utf8').split('\n')[0]!;
    const key = [...wanted.keys()].find((end) => file.endsWith(end));
    if (key && asset) {
      const { piece, sheet } = wanted.get(key)!;
      wanted.delete(key);
      const pixels = decode(asset);
      if (piece === 'Shadow') for (let i = 3; i < pixels.length; i += 4) pixels[i] = Math.round(pixels[i]! * SHADOW_ALPHA);
      for (let index = 0; index < (WIDTH / FRAME) * (HEIGHT / FRAME); index++) {
        const [x, y] = [(index % (WIDTH / FRAME)) * FRAME, Math.floor(index / (WIDTH / FRAME)) * FRAME];
        const box = boxOf(pixels, x, y);
        // Only what is inside the box is kept, or all sheets together would take a gigabyte.
        const rows = Buffer.concat(Array.from({ length: box.height }, (_, i) => {
          const at = ((y + box.top + i) * WIDTH + x + box.left) * 4;
          return pixels.subarray(at, at + box.width * 4);
        }));
        frames.push({ piece, sheet, index, pixels: rows, box });
      }
    }
    asset = null;
  }
  if (wanted.size > 0) throw new Error(`The package lacks ${[...wanted.keys()].join(', ')}`);

  let [x, y, rowHeight] = [0, 0, 0];
  const places: Record<string, Record<string, number[][]>> = {};
  const placed = frames.sort((a, b) => b.box.height - a.box.height).map(({ piece, sheet, index, pixels, box }) => {
    if (x + box.width > ATLAS.width) {
      [x, y, rowHeight] = [0, y + rowHeight + GAP, 0];
    }
    ((places[piece] ??= {})[sheet] ??= [])[index] = [x, y, box.width, box.height, box.left, box.top];
    const place = { x, y, box, pixels };
    x += box.width + GAP;
    rowHeight = Math.max(rowHeight, box.height);
    return place;
  });
  const height = y + rowHeight;
  if (height > ATLAS.most) throw new Error(`The pieces need a picture ${height} pixels high, which some browsers cannot show`);
  const atlas = Buffer.alloc(ATLAS.width * height * 4);
  for (const { x: left, y: top, box, pixels } of placed) {
    for (let row = 0; row < box.height; row++) pixels.copy(atlas, ((top + row) * ATLAS.width + left) * 4, row * box.width * 4, (row + 1) * box.width * 4);
  }
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, 'pieces.png'), encode(atlas, ATLAS.width, height));
  await writeFile(path.join(target, 'pieces.json'), JSON.stringify(places));
  console.log(`Gathered ${frames.length} frames of people in a picture of ${ATLAS.width} x ${height}`);
}
