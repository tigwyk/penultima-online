/**
 * Usage: node scripts/draw-drake.ts
 * Draws the drake into `public/drake/`. It is made of balls and skins and seen from eight sides, like the figures of the
 * purchased packs, but it is our own, so its pictures are in Git. x is forward, y to its left and z up, in pixels.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

type Vector = [x: number, y: number, z: number];
type Colour = Vector;
type Bead = [x: number, y: number, z: number, radius: number];
interface Shape { balls: { at: Vector; radius: number; colour: Colour }[]; skins: [Vector, Vector, Vector][] }

const HIDE: Colour = [116, 76, 46], BELLY: Colour = [164, 126, 84], HORN: Colour = [178, 164, 136], SKIN: Colour = [112, 52, 36];
const EYE: Colour = [255, 214, 60], CLAW: Colour = [58, 44, 38];
const SHEETS = { Idle: 'idle', Walk: 'walk', Attack1: 'strike', Breath: 'breathe', Die: 'die' } as const;
type Movement = (typeof SHEETS)[keyof typeof SHEETS];
/** As in the purchased sheets. */
const FRAMES = 15, SIDES = 8;
/** The size of a frame, and how far down in it the feet are. */
const FRAME = 176, FOOT = 122;
/** The frame in which the fire comes out. */
const FIRE = 11;
/** Each pixel is drawn from so many, across and down. */
const FINE = 3;

const { sin, cos, PI, hypot, max, min, floor, ceil } = Math;
const mix = <T extends number[]>(a: T, b: T, share: number) => a.map((value, i) => value + (b[i]! - value) * share) as T;

/** The drake in one moment of a movement, `t` from 0 to 1 through it. */
function pose(movement: Movement, t: number): Shape {
  const balls: Shape['balls'] = [];
  const skins: Shape['skins'] = [];
  const limb = (beads: Bead[], colour: Colour) => {
    for (const [i, a] of beads.slice(0, -1).entries()) {
      const b = beads[i + 1]!;
      const count = ceil(hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1.6) + 1;
      for (let k = 0; k <= count; k++) {
        const [x, y, z, radius] = mix(a, b, k / count);
        balls.push({ at: [x, y, z], radius, colour });
      }
    }
  };
  const turn = 2 * PI * t;
  const walks = movement === 'walk';
  const bite = movement === 'strike' ? sin(PI * min(1, t * 1.15)) : 0;
  const fire = FIRE / FRAMES;
  // It rears for as long as it draws breath, and is back down soon after.
  const breath = movement === 'breathe' ? (t < fire ? sin(PI / 2 * t / fire) : max(0, 1 - (t - fire) / (1 - fire))) : 0;
  const calm = movement === 'die' ? 0 : 1;
  const lift = 1 + calm * (walks ? sin(2 * turn) : sin(turn) * 0.5);
  const sway = calm * sin(turn) * (walks ? 3 : 1.5);
  const up = ([x, y, z, radius]: Bead): Bead => [x, y, z + lift, radius];

  limb(([[-17, 0, 24, 8.5], [-4, 0, 23, 10], [12, 0, 26, 10]] as Bead[]).map(up), HIDE);
  // The neck stretches to bite and rears to breathe.
  const [reach, rear] = [bite * 12, breath * 5];
  const neck = ([
    [13, 0, 28, 8], [22 + reach * 0.3 - rear * 0.5, sway * 0.2, 36 - bite * 4, 6.2],
    [25 + reach * 0.7 - rear, sway * 0.5, 47 - bite * 12, 5], [31 + reach - rear, sway * 0.7, 55 - bite * 19, 4.6],
  ] as Bead[]).map(up);
  limb(neck, HIDE);
  const [hx, hy, hz] = neck[3]!;
  const gape = bite * 4 + breath * 4;
  limb([[hx + 2, hy, hz + 1, 5], [hx + 9, hy, hz - 0.5, 3.8], [hx + 16, hy, hz - 1.5, 2.6]], HIDE);
  limb([[hx + 3, hy, hz - 3, 3.2], [hx + 13, hy, hz - 5 - gape, 1.8]], BELLY);

  for (const side of [1, -1]) {
    limb([[hx, hy + side * 3, hz + 4, 1.9], [hx - 6, hy + side * 5, hz + 9, 1.3], [hx - 11, hy + side * 5.5, hz + 11, 0.6]], HORN);
    balls.push({ at: [hx + 6.5, hy + side * 3.3, hz + 2.6], radius: 1.25, colour: EYE });
    const step = (phase: number) => (walks ? [cos(turn + phase) * 7, max(0, sin(turn + phase)) * 5] as const : [0, 0] as const);
    const [fx, fz] = step(side > 0 ? 0 : PI);
    const [bx, bz] = step(side > 0 ? PI : 0);
    limb([[13, side * 8, 24 + lift, 5.4], [9 + fx * 0.4, side * 11, 13 + fz * 0.6, 3.7], [13 + fx, side * 11.5, 3 + fz, 2.6], [18 + fx, side * 12, 1.8 + fz, 2.2]], HIDE);
    limb([[-16, side * 7, 23 + lift, 7.4], [-9 + bx * 0.5, side * 12, 14 + bz * 0.5, 4.8], [-18 + bx, side * 12.5, 7 + bz, 2.9], [-13 + bx, side * 13, 2 + bz, 2.6]], HIDE);
    for (const toe of [-1.7, 0, 1.7]) {
      balls.push({ at: [20.5 + fx, side * 12 + toe, 1.2 + fz], radius: 0.9, colour: CLAW }, { at: [-10 + bx, side * 13 + toe, 1.2 + bz], radius: 0.9, colour: CLAW });
    }

    const flap = calm * (walks ? sin(2 * turn + 0.6) * 3 : sin(turn) * 1.5) - bite * 4 + breath * 7;
    const at = (x: number, y: number, z: number, share = 1): Vector => [x, side * y, z + lift + flap * share];
    const [root, elbow, wrist, hip] = [at(7, 5, 33, 0), at(-1, 17, 52, 0.5), at(7, 27, 66), at(-15, 6, 30, 0)];
    const tips = [at(-13, 47, 65, 1.3), at(-28, 40, 48, 1.1), at(-31, 26, 35, 0.6)] as const;
    limb([[...root, 3], [...elbow, 2.1], [...wrist, 2.2]], HIDE);
    limb([[...wrist, 1.2], [wrist[0] + 5, wrist[1], wrist[2] + 4, 0.5]], HORN);
    for (const tip of tips) limb([[...wrist, 1.4], [...tip, 0.6]], HIDE);
    /** The skin between two fingers, whose edge is hollow. */
    const web = (from: Vector, a: Vector, b: Vector) => {
      let last = a;
      for (let k = 1; k <= 8; k++) {
        const next = mix(mix(a, b, k / 8), from, 0.26 * sin(PI * k / 8));
        skins.push([from, last, next]);
        last = next;
      }
    };
    web(wrist, tips[0], tips[1]);
    web(wrist, tips[1], tips[2]);
    web(elbow, tips[2], hip);
    skins.push([elbow, wrist, tips[2]], [root, elbow, hip]);
  }

  const tail: Bead[] = [[-17, 0, 25 + lift, 7.5], [-29, sway * 0.5, 21, 5.4], [-42, sway * 1.6 + 2, 15, 3.6], [-55, sway * 2.4 + 1, 11, 2.2], [-66, sway * 2.6 - 3, 12, 1]];
  limb(tail, HIDE);
  const end = tail[4]![1];
  limb([[-64, end + 0.5, 12, 1], [-69, end - 1.5, 13, 2.8], [-75, end - 3.5, 14.5, 0.5]], SKIN);
  const ridge: Bead[] = [...neck.toReversed(), [-4, 0, 23 + lift, 10], ...tail];
  for (const [i, a] of ridge.slice(0, -1).entries()) {
    for (let k = 0; k < 3; k++) {
      const [x, y, z, radius] = mix(a, ridge[i + 1]!, k / 3);
      if (radius > 1.5) limb([[x, y, z + radius - 0.5, 1.5], [x - 2.5, y, z + radius + 2.6, 0.4]], SKIN);
    }
  }
  return movement === 'die' ? collapse({ balls, skins }, min(1, t * 1.25)) : { balls, skins };
}

/** Lets it sink to the ground, on its belly, with its legs and wings spread and its neck stretched out. */
function collapse({ balls, skins }: Shape, t: number): Shape {
  const fallen = t * t * (3 - 2 * t);
  const fall = ([x, y, z]: Vector, radius: number): Vector => [
    x + fallen * max(0, z - 34) * (x > 12 ? 0.45 : -0.1), y * (1 + 0.25 * fallen), max(min(z, radius), z * (1 - 0.78 * fallen)),
  ];
  return {
    balls: balls.map((ball) => ({ ...ball, at: fall(ball.at, ball.radius) })),
    skins: skins.map((skin) => skin.map((corner) => fall(corner, 1)) as Shape['skins'][number]),
  };
}

/** On the screen: from the upper left, towards us. */
const LIGHT: Vector = [-0.45, -0.35, 0.82].map((value) => value / hypot(0.45, 0.35, 0.82)) as Vector;
/** What the ground's depth and the height of things shrink to, as seen by the map. */
const GROUND = 0.5, HEIGHT = 0.866;

/** One frame, facing one of the eight directions of the map. */
function render({ balls, skins }: Shape, direction: number): Uint8Array {
  const size = FRAME * FINE;
  const depth = new Float32Array(size * size).fill(-Infinity);
  const colours = new Float32Array(size * size * 3);
  const shadow = new Uint8Array(size * size);
  const [across, along] = [cos((direction - 1) * PI / 4), sin((direction - 1) * PI / 4)];
  const see = ([x, y, z]: Vector): Vector => {
    const [gx, gy] = [x * across + y * along, x * along - y * across];
    return [(gx + FRAME / 2) * FINE, (gy * GROUND - z * HEIGHT + FOOT) * FINE, (gy * HEIGHT + z * GROUND) * FINE];
  };
  const isInside = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size;
  const put = (x: number, y: number, near: number, colour: Colour, light: number) => {
    const at = y * size + x;
    if (near <= depth[at]!) return;
    depth[at] = near;
    for (let c = 0; c < 3; c++) colours[at * 3 + c] = colour[c]! * light;
  };

  for (const { at, radius, colour } of balls) {
    const [cx, cy, near] = see(at);
    const r = radius * FINE;
    for (let y = floor(cy - r); y <= cy + r; y++) {
      for (let x = floor(cx - r); x <= cx + r; x++) {
        const [nx, ny] = [(x - cx) / r, (y - cy) / r];
        const rest = 1 - nx * nx - ny * ny;
        if (rest < 0) continue;
        if (!isInside(x, y)) throw new Error('The frame is too small');
        const nz = Math.sqrt(rest);
        const light = max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
        const isBelow = colour === HIDE && ny * HEIGHT - nz * GROUND > 0.1;
        const scales = colour === HIDE ? 1 + 0.13 * sin(x / FINE * 2.1 + y / FINE * 1.1) * sin(y / FINE * 2.3 - x / FINE * 0.8) : 1;
        put(x, y, near + nz * r, isBelow ? mix(HIDE, BELLY, 0.45) : colour, (0.36 + 0.84 * light) * scales);
      }
    }
    const [sx, sy] = see([at[0], at[1], 0]);
    for (let y = floor(sy - r * GROUND); y <= sy + r * GROUND; y++) {
      for (let x = floor(sx - r); x <= sx + r; x++) {
        if (isInside(x, y) && ((x - sx) / r) ** 2 + ((y - sy) / r / GROUND) ** 2 <= 1) shadow[y * size + x] = 1;
      }
    }
  }

  const fill = ([a, b, c]: Vector[], draw: (x: number, y: number, near: number, share: number) => void) => {
    const area = (b![0] - a![0]) * (c![1] - a![1]) - (c![0] - a![0]) * (b![1] - a![1]);
    if (Math.abs(area) < 1) return;
    for (let y = max(0, floor(min(a![1], b![1], c![1]))); y <= min(size - 1, max(a![1], b![1], c![1])); y++) {
      for (let x = max(0, floor(min(a![0], b![0], c![0]))); x <= min(size - 1, max(a![0], b![0], c![0])); x++) {
        const u = ((b![0] - x) * (c![1] - y) - (c![0] - x) * (b![1] - y)) / area;
        const v = ((c![0] - x) * (a![1] - y) - (a![0] - x) * (c![1] - y)) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) draw(x, y, u * a![2] + v * b![2] + (1 - u - v) * c![2], u);
      }
    }
  };
  for (const skin of skins) {
    const [a, b, c] = skin.map(see) as [Vector, Vector, Vector];
    const [e, f] = [b, c].map((corner) => corner.map((value, i) => value - a[i]!)) as [Vector, Vector];
    const normal: Vector = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    // Both sides of it are seen.
    const length = (hypot(...normal) || 1) * (normal[2] < 0 ? -1 : 1);
    const light = 0.42 + 0.62 * max(0, normal.reduce((sum, value, i) => sum + value / length * LIGHT[i]!, 0));
    fill([a, b, c], (x, y, near, share) => put(x, y, near, SKIN, light * (0.82 + 0.28 * share)));
    fill(skin.map(([x, y]) => see([x, y, 0])), (x, y) => { shadow[y * size + x] = 1; });
  }

  const out = new Uint8Array(FRAME * FRAME * 4);
  for (let i = 0; i < FRAME * FRAME; i++) {
    const sum = [0, 0, 0];
    let [body, shade] = [0, 0];
    for (let j = 0; j < FINE * FINE; j++) {
      const at = (floor(i / FRAME) * FINE + floor(j / FINE)) * size + (i % FRAME) * FINE + (j % FINE);
      if (depth[at] === -Infinity) {
        shade += shadow[at]!;
        continue;
      }
      body++;
      // Darker where something nearer ends.
      const isEdge = [at - FINE, at + FINE, at - size * FINE, at + size * FINE].some((other) => depth[other]! - depth[at]! > 4.5 * FINE);
      for (let c = 0; c < 3; c++) sum[c]! += colours[at * 3 + c]! * (isEdge ? 0.72 : 1);
    }
    // A few steps of each colour look drawn, and are small.
    if (body * 2 >= FINE * FINE) out.set([...sum.map((value) => min(255, Math.round(value / body / 9) * 9)), 255], i * 4);
    else if (shade * 2 >= FINE * FINE) out[i * 4 + 3] = 90;
  }
  return out;
}

function png(width: number, height: number, pixels: Uint8Array): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync('public/drake', { recursive: true });
for (const [file, movement] of Object.entries(SHEETS)) {
  const width = FRAME * FRAMES;
  const sheet = new Uint8Array(width * FRAME * SIDES * 4);
  for (let frame = 0; frame < FRAMES; frame++) {
    // The last frame of a fall stays; the others go round.
    const shape = pose(movement, movement === 'die' ? frame / (FRAMES - 1) : frame / FRAMES);
    for (let side = 0; side < SIDES; side++) {
      const picture = render(shape, side);
      for (let y = 0; y < FRAME; y++) sheet.set(picture.subarray(y * FRAME * 4, (y + 1) * FRAME * 4), ((side * FRAME + y) * width + frame * FRAME) * 4);
    }
  }
  writeFileSync(`public/drake/${file}.png`, png(width, FRAME * SIDES, sheet));
}
