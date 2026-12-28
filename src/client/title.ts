/**
 * The title screen, painted in code: first as smooth shapes on a small canvas, then reduced to
 * few colours with a dot pattern so that it looks like pixel art. Nothing here needs a picture file.
 */
type Color = readonly [r: number, g: number, b: number];
type Shader = (x: number, y: number) => Color;
type Spot = readonly [x: number, y: number];
type Context = CanvasRenderingContext2D;

const WIDTH = 640;
const HEIGHT = 360;
const LOGO_HEIGHT = 330;
const HORIZON = 128;
const FRAME_MS = 110;

const LANTERN = [207, 45] as const;
const WAND = [517, 262] as const;
const CHICKEN = [421, 309] as const;
const NOSTRIL = [309, 113] as const;

/** Shows the moving title screen. Returns a function that removes it. */
export function showTitle(): () => void {
  const scene = document.querySelector<HTMLCanvasElement>('#scene')!;
  const logo = document.querySelector<HTMLCanvasElement>('#logo')!;
  const paintedScene = (backdrop ??= paintScene());
  const paintedLogo = (emblem ??= paintLogo());
  const sceneContext = sized(scene, HEIGHT);
  const logoContext = sized(logo, LOGO_HEIGHT);
  scene.hidden = logo.hidden = false;

  const draw = (frame: number) => {
    sceneContext.globalCompositeOperation = 'source-over';
    sceneContext.drawImage(paintedScene, 0, 0);
    animateScene(sceneContext, frame);
    logoContext.globalCompositeOperation = 'source-over';
    logoContext.clearRect(0, 0, WIDTH, LOGO_HEIGHT);
    logoContext.drawImage(paintedLogo, 0, 0);
    animateLogo(logoContext, frame);
  };
  let frame = 0;
  draw(frame);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timer = still ? undefined : setInterval(() => draw(++frame), FRAME_MS);
  return () => {
    clearInterval(timer);
    scene.hidden = logo.hidden = true;
  };
}

let backdrop: HTMLCanvasElement | undefined;
let emblem: HTMLCanvasElement | undefined;

function sized(canvas: HTMLCanvasElement, height: number): Context {
  canvas.width = WIDTH;
  canvas.height = height;
  return canvas.getContext('2d')!;
}

// ---- Movement ----

function animateScene(c: Context, frame: number): void {
  c.globalCompositeOperation = 'lighter';
  const pulse = 0.75 + 0.25 * Math.sin(frame / 6);
  glow(c, LANTERN, 46 * pulse + 12, `rgba(255,120,40,${0.5 * pulse})`);
  // Light on the water below the tower, and glints elsewhere.
  for (let i = 0; i < 46; i++) {
    const x = 20 + random(i, frame >> 2) * 330;
    const y = HORIZON + 8 + random(i + 99, frame >> 2) * 96;
    const lit = Math.abs(x - LANTERN[0]) < 26;
    c.fillStyle = lit ? 'rgba(255,140,70,.35)' : 'rgba(150,190,200,.16)';
    if (c.isPointInPath(SEA, x, y)) c.fillRect(x | 0, y | 0, 3 + random(i, 7) * 6, 1);
  }
  // The wizard has had enough of that chicken.
  const beat = frame % 34;
  if (beat < 9 && beat !== 4) {
    glow(c, WAND, 20, 'rgba(120,180,255,.8)');
    glow(c, CHICKEN, 16, 'rgba(120,180,255,.5)');
    bolt(c, WAND, [CHICKEN[0] + 5, CHICKEN[1] - 7], frame);
  } else {
    glow(c, WAND, 7 + (beat % 3), 'rgba(120,180,255,.6)');
  }
  // Far lightning.
  if (frame % 71 < 2) {
    glow(c, [84, 30], 90, 'rgba(150,170,220,.35)');
    bolt(c, [84, 34], [66, HORIZON - 24], frame >> 1);
  }
}

function animateLogo(c: Context, frame: number): void {
  c.globalCompositeOperation = 'lighter';
  const beat = frame % 58;
  const [x, y] = NOSTRIL;
  if (beat < 22) {
    const strength = Math.min(1, beat / 5, (22 - beat) / 6);
    for (let i = 0; i < 34; i++) {
      const along = random(i, frame);
      const spread = (random(i + 50, frame) - 0.5) * along * 34;
      const size = 2 + along * 9 * strength;
      c.fillStyle = along < 0.35 ? 'rgba(255,240,170,.5)' : along < 0.7 ? 'rgba(255,150,40,.4)' : 'rgba(200,50,20,.35)';
      c.fillRect((x - along * 74 * strength) | 0, (y + along * 26 + spread) | 0, size | 0, size | 0);
    }
  } else {
    // A thread of smoke between breaths.
    for (let i = 0; i < 4; i++) {
      const rise = (frame * 1.5 + i * 9) % 36;
      c.fillStyle = `rgba(120,120,130,${0.3 - rise / 130})`;
      c.fillRect((x - 2 + Math.sin(rise / 5) * 3) | 0, (y - rise) | 0, 2, 2);
    }
  }
}

function glow(c: Context, [x, y]: Spot, radius: number, color: string): void {
  const gradient = c.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  c.fillStyle = gradient;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function bolt(c: Context, from: Spot, to: Spot, seed: number): void {
  for (const [width, color] of [[3, 'rgba(90,140,255,.5)'], [1, '#eaf4ff']] as const) {
    c.beginPath();
    c.moveTo(...from);
    for (let i = 1; i < 9; i++) {
      const wobble = (random(i, seed) - 0.5) * 15;
      c.lineTo(from[0] + ((to[0] - from[0]) * i) / 9 + wobble / 3, from[1] + ((to[1] - from[1]) * i) / 9 + wobble);
    }
    c.lineTo(...to);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
}

// ---- The scene ----

const SEA = new Path2D(`M0 ${HORIZON}H640V300H0Z`);

function paintScene(): HTMLCanvasElement {
  const c = canvas(HEIGHT);
  paint(c, new Path2D('M0 0H640V200H0Z'), (x, y) => {
    const cloud = fbm(x / 95 + 3, y / 34) + 0.35 * fbm(x / 30, y / 13);
    const lit = clamp((cloud - fbm(x / 95 + 3, (y + 7) / 34) - 0.35 * fbm(x / 30, (y + 7) / 13)) * 2.6 + 0.4);
    const sky = ramp(['#141b29', '#27354a', '#4d5663', '#94786a', '#c98e60'], (y / HORIZON) ** 1.5);
    return mix(sky, ramp(['#12161f', '#2b3342', '#6a6163', '#b08268'], lit), clamp(cloud * 2.3 - 0.95) * 0.85);
  });
  // A mountain that is not quite asleep.
  glowOn(c, [612, 20], 120, 'rgba(230,80,30,.65)');
  paint(c, land([[0, 92], [40, 74], [78, 88], [112, 62], [150, 92], [190, 108], [260, 118], [330, 126]], 7), haze('#1d2f38', '#4c6166', 16));
  paint(c, land([[300, 126], [370, 116], [420, 104], [470, 110], [520, 96], [640, 100]], 6), haze('#2f3133', '#80695a', 14));

  paint(c, SEA, (x, y) => {
    const depth = (y - HORIZON) / 170;
    const size = 2 + depth * 9;
    const wave = fbm(x / (size * 5), y / size) - fbm(x / (size * 5), (y + 1 + depth * 2) / size);
    return ramp(['#0c1c26', '#17333f', '#28525c', '#5f8d8e', '#cfe0d4'], clamp(0.3 + wave * 2.7 - depth * 0.08));
  });

  // Islands, and the tower with the light.
  boulders(c, land([[60, 168], [82, 157], [110, 153], [140, 160], [156, 168]], 3, 171), 14, TEAL_ROCK);
  for (const [x, y, h] of [[84, 159, 21], [95, 156, 27], [107, 155, 22], [122, 157, 17], [134, 160, 13]] as const) pine(c, x, y, h);
  foam(c, 58, 158, 171);
  boulders(c, land([[158, 176], [170, 155], [188, 143], [226, 142], [246, 154], [262, 177]], 4, 182), 17, ORANGE_ROCK);
  foam(c, 155, 265, 181);
  tower(c);
  ship(c, 92, 206);

  // The castle on its cliff.
  castle(c);
  boulders(c, land([[396, 262], [408, 214], [428, 196], [440, 160], [462, 146], [476, 112], [520, 104], [580, 108], [640, 100]], 7, 330), 31, ORANGE_ROCK);
  foam(c, 372, 408, 258);

  // The near shore, the village and its trees.
  boulders(c, land([[0, 246], [50, 238], [120, 246], [190, 256], [250, 276], [320, 286], [380, 272], [440, 280], [640, 262]], 5), 30, BROWN_ROCK);
  for (const [x, y, h] of [[12, 256, 48], [30, 250, 36], [218, 268, 34], [236, 276, 26]] as const) pine(c, x, y, h);
  cottage(c, 150, 292, 0.85);
  cottage(c, 44, 300, 1.05);
  cottage(c, 102, 338, 1.35);
  cottage(c, 205, 332, 0.95);
  boulders(c, land([[380, 372], [408, 324], [440, 313], [478, 318], [506, 304], [560, 298], [610, 308], [640, 294]], 6), 34, ORANGE_ROCK);
  boulders(c, land([[0, 344], [40, 340], [90, 356], [160, 364]], 5), 26, BROWN_ROCK);
  chicken(c, ...CHICKEN);
  wizard(c, 536, 301);
  return posterize(c);
}

const ORANGE_ROCK = ['#1a0f14', '#40201f', '#7c3c28', '#b9623a', '#e79c5e'];
const BROWN_ROCK = ['#0f0d10', '#261a1b', '#4a2f27', '#76492f', '#a87146'];
const GRASS = ['#0d1410', '#1d2b1a', '#374a24', '#5f7031', '#93934a'];
const TEAL_ROCK = ['#0d1a1c', '#1c3230', '#385044', '#6a7355', '#9c9468'];

function tower(c: Context): void {
  paint(c, new Path2D('M190 146L199 62H215L225 146Z'), stone(['#15131b', '#2c2830', '#55474a', '#8a6a5c'], 208, 15, 5));
  paint(c, new Path2D('M184 149L188 134H227L231 149ZM194 101L195 96H219L220 101ZM195 63L193 57H221L219 63Z'), stone(['#1d1419', '#5a2a26', '#97492f', '#cf7c4c'], 208, 20, 4));
  fill(c, '#ffd46b', 'M200 57V38H214V57Z');
  fill(c, '#ff7a2c', 'M200 57V50H214V57Z');
  fill(c, '#1b1218', 'M196 39L207 22L218 39ZM203 38H204V57H203ZM210 38H211V57H210Z');
  for (const y of [74, 86, 112, 124]) fill(c, '#f2963e', `M206 ${y}h3v5h-3z`);
}

function ship(c: Context, x: number, y: number): void {
  c.save();
  c.translate(x, y);
  fill(c, '#2a1713', 'M-25 0Q-22 11 -10 12H12Q24 11 28 -4Q20 3 0 3Q-18 3 -25 0ZM0 3V-33H1.6V3Z');
  fill(c, '#7a4326', 'M-22 4Q0 9 24 2L22 5Q0 11 -20 6Z');
  fill(c, '#c9b48c', 'M-15 -29H17Q23 -14 15 -3Q0 -7 -15 -3Q-9 -15 -15 -29Z');
  fill(c, '#a83a28', 'M-9 -29H-3Q2 -15 -3 -5.5L-9 -4.4Q-3 -15 -9 -29ZM5 -29H11Q17 -15 10 -4.6L4 -5.6Q10 -15 5 -29Z');
  c.restore();
  foam(c, x - 28, x + 30, y + 13);
}

function castle(c: Context): void {
  const wall = stone(['#191820', '#33313a', '#5f5658', '#94806e'], 0, 0, 6);
  const keep = (x: number, top: number, width: number, bottom = 140) => {
    let path = `M${x} ${bottom}V${top}`;
    for (let i = 0; i < width; i += 6) path += `h3v-4h${Math.min(3, width - i)}v4`;
    const round = stone(['#191820', '#33313a', '#66595a', '#a5886f'], x + width / 2, width / 2, 5);
    paint(c, new Path2D(`${path}V${bottom}Z`), round);
  };
  const roof = (x: number, base: number, width: number, height: number) => {
    paint(c, new Path2D(`M${x - 4} ${base}L${x + width / 2} ${base - height}L${x + width + 4} ${base}Z`), (px, py) =>
      ramp(['#1b1421', '#43273a', '#7a3d3f', '#b4644a'], clamp(0.75 - (px - x) / width * 0.75 + noise(px / 2, py / 2) * 0.2)));
  };
  keep(560, 38, 40);
  keep(536, 66, 24);
  keep(614, 50, 26);
  paint(c, new Path2D('M488 140V86h5v-4h5v4h5v-4h5v4h5v-4h5v4h5v-4h5v4h5v-4h5v4H640V140Z'), wall);
  keep(478, 60, 20);
  roof(478, 57, 20, 34);
  keep(566, 18, 16, 60);
  roof(566, 15, 16, 30);
  roof(614, 47, 26, 32);
  const windows = [[487, 72], [571, 28], [570, 52], [586, 52], [578, 70], [546, 78], [624, 62], [632, 76], [512, 98], [600, 98]];
  for (const [x, y] of windows) fill(c, '#f6a848', `M${x} ${y}h3v6h-3z`);
  fill(c, '#0e0c12', 'M540 118v-14q8 -10 16 0v14z');
}

function cottage(c: Context, x: number, y: number, scale: number): void {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  const straw = (dark: number): Shader => (px, py) => ramp(
    ['#1d1311', '#4a2f1e', '#805a30', '#bd8c4a', '#e5bd72'],
    clamp(0.78 - dark + (noise(px * 0.9 + py * 0.25, py / 7) - 0.5) * 0.7 - (py - y) * 0.004),
  );
  const plaster = (dark: number): Shader => (px, py) =>
    ramp(['#1c1416', '#4d3a32', '#8f755b', '#c9ae83'], clamp(0.72 - dark + (noise(px / 3, py / 3) - 0.5) * 0.4));
  // Front gable on the left, long side on the right.
  paint(c, new Path2D('M-22 0V-15L-10 -33L2 -15V0Z'), plaster(0));
  paint(c, new Path2D('M2 0V-15H36V-1Z'), plaster(0.3));
  fill(c, '#2c1a14', 'M-22 0V-16h2V0ZM0 0V-16h2V0ZM-22 -15H2v1.6H-22ZM-11 -15V-31h1.6V-15ZM18 0V-15h1.6V0ZM34 0V-15h1.6V0Z');
  paint(c, new Path2D('M-10 -39L25 -37L41 -12L4 -13Z'), straw(0.08));
  paint(c, new Path2D('M-10 -39L-28 -11L-22 -10L-9 -30L2 -11L6 -13Z'), straw(-0.12));
  paint(c, new Path2D('M20 -34V-46H27V-34Z'), stone(['#1c1416', '#5c3328', '#955239', '#c07a52'], 23, 5, 3));
  fill(c, '#ffc65c', 'M-7 -12h5v6h-5zM8 -11h6v5h-6zM24 -11h6v5h-6z');
  fill(c, '#6b3a1c', 'M-5 -12h1v6h-1zM10.5 -11h1v5h-1zM26.5 -11h1v5h-1zM-18 0V-11h7V0Z');
  c.restore();
}

function pine(c: Context, x: number, base: number, height: number): void {
  let path = `M${x} ${base - height}`;
  const layers = 6;
  for (let i = 1; i <= layers; i++) {
    const y = base - height + (height * i) / layers;
    path += `L${x + (height * 0.25 * i) / layers} ${y}L${x + (height * 0.1 * i) / layers} ${y - 1}`;
  }
  for (let i = layers; i >= 1; i--) {
    const y = base - height + (height * i) / layers;
    path += `L${x - (height * 0.1 * i) / layers} ${y - 1}L${x - (height * 0.25 * i) / layers} ${y}`;
  }
  paint(c, new Path2D(`${path}Z`), (px, py) =>
    ramp(['#071210', '#12261f', '#24402b', '#4a6238'], clamp(0.5 - (px - x) / height * 1.6 + (noise(px / 2, py / 2) - 0.5) * 0.8)));
}

function wizard(c: Context, x: number, y: number): void {
  c.save();
  c.translate(x, y);
  // He faces left, one arm out with the wand and the other flung back.
  paint(c, new Path2D('M-9 0Q-7 -20 -4 -30H5Q12 -16 17 0Q4 3 -9 0Z'), (px, py) =>
    ramp(['#0d1230', '#1d2b66', '#3553a6', '#7da0dc'], clamp(0.75 - (px - x + 9) / 28 + Math.sin((px - x) * 1.1 + (py - y) * 0.12) * 0.16)));
  fill(c, '#3553a6', 'M-3 -29L-17 -36L-16 -30L-3 -21Z');
  fill(c, '#1d2b66', 'M5 -28L18 -34L20 -27L7 -19Z');
  fill(c, '#e0a37a', 'M-20 -38h4v4h-4zM18 -35h3v4h-3zM-5 -36h8v7h-8z');
  fill(c, '#5a3a20', 'M-20 -39.500L-18 -32L-17 -32L-18.500 -40Z');
  fill(c, '#e8e6ea', 'M-6 -31H2Q1 -20 -5 -14Q-7 -22 -6 -31Z');
  fill(c, '#b0b2c4', 'M-1 -30H2Q1 -21 -4 -15Q-1 -22 -1 -30Z');
  fill(c, '#1d2b66', 'M-12 -35Q-1 -38 10 -34Q5 -41 9 -54Q-2 -50 -6 -37Z');
  fill(c, '#4a6cc0', 'M-12 -35Q-3 -37.500 3 -36.500Q1 -46 9 -54Q-2 -50 -6 -37Z');
  fill(c, '#f0c04a', 'M-6 -39L5 -38.500V-36.500L-7 -36.500Z');
  c.restore();
}

function chicken(c: Context, x: number, y: number): void {
  c.save();
  c.translate(x, y);
  fill(c, '#f3ead8', 'M-9 -13Q-5 -6 0 -7Q3 -8 3 -14Q7 -17 9 -12Q10 -2 2 0H-4Q-10 -3 -9 -13Z');
  fill(c, '#bba88c', 'M-6 -4Q-1 -1 5 -3Q2 0 -3 0ZM-4 -6L2 -6L-2 -3Z');
  fill(c, '#d8392c', 'M3 -15h1.500v-2h1.500v1h1.500v-1h1.500v4H3ZM8 -9h2v3h-2z');
  fill(c, '#f0a030', 'M9 -12L13 -10L9 -9ZM-2 0h1v4h-1zM2 0h1v4h-1z');
  fill(c, '#1a1014', 'M6 -13h1.500v1.500H6z');
  c.restore();
}

/** A line of broken white water where the sea meets something. */
function foam(c: Context, from: number, to: number, y: number): void {
  for (let x = from; x < to; x += 2) {
    const wash = noise(x / 5, y) * 5;
    fill(c, `rgba(205,222,212,${0.25 + noise(x, y) * 0.5})`, `M${x} ${y + wash - 3}h3v1.500h-3z`);
  }
}

// ---- The logo ----

/** Paths a broad pen follows, in letters one unit high; `width` is the room the letter takes. */
const LETTERS: Record<string, { width: number; strokes: Spot[][] }> = {
  P: { width: 0.72, strokes: [[[0.14, 0], [0.18, 0.5], [0.14, 1.16]], [[-0.02, 0.14], [0.2, -0.02], [0.52, 0.08], [0.56, 0.36], [0.36, 0.58], [0.14, 0.56]]] },
  E: { width: 0.7, strokes: [[[0.62, 0.12], [0.38, 0], [0.12, 0.22], [0.08, 0.62], [0.28, 0.96], [0.5, 0.98], [0.66, 0.84]], [[0.1, 0.52], [0.34, 0.5], [0.58, 0.44]]] },
  N: { width: 0.82, strokes: [[[0.02, 0.06], [0.14, 0.04], [0.16, 0.5], [0.12, 1]], [[0.16, 0.24], [0.36, 0], [0.58, 0.1], [0.62, 0.5], [0.6, 0.86], [0.76, 0.98]]] },
  U: { width: 0.86, strokes: [[[0, 0.06], [0.12, 0.04], [0.12, 0.5], [0.16, 0.86], [0.38, 0.98], [0.6, 0.78]], [[0.62, 0], [0.62, 0.5], [0.62, 0.88], [0.78, 0.98]]] },
  L: { width: 0.56, strokes: [[[0.04, -0.3], [0.16, -0.26], [0.16, 0.3], [0.14, 0.84], [0.3, 0.98], [0.52, 0.86]]] },
  T: { width: 0.66, strokes: [[[-0.02, 0.16], [0.14, 0.02], [0.42, 0.06], [0.66, -0.02]], [[0.32, 0.06], [0.26, 0.5], [0.3, 0.88], [0.46, 0.98], [0.62, 0.86]]] },
  I: { width: 0.36, strokes: [[[0.02, 0.08], [0.14, 0.03], [0.16, 0.5], [0.14, 0.88], [0.3, 0.98]]] },
  M: { width: 1.06, strokes: [[[0.02, 0.06], [0.14, 0.04], [0.16, 0.5], [0.12, 1]], [[0.16, 0.24], [0.32, 0], [0.48, 0.1], [0.52, 0.5], [0.5, 1]], [[0.52, 0.24], [0.68, 0], [0.84, 0.1], [0.88, 0.5], [0.86, 0.86], [1, 0.98]]] },
  A: { width: 0.78, strokes: [[[0.12, 0.98], [0.2, 0.5], [0.4, -0.04]], [[0.36, -0.04], [0.5, 0.4], [0.56, 0.84], [0.74, 0.98]], [[0.12, 0.66], [0.34, 0.6], [0.56, 0.62]]] },
  O: { width: 0.78, strokes: [[[0.38, 0], [0.12, 0.2], [0.08, 0.6], [0.36, 1], [0.64, 0.78], [0.68, 0.36], [0.38, 0]]] },
};

function paintLogo(): HTMLCanvasElement {
  const c = canvas(LOGO_HEIGHT);
  dragon(c);
  const letters = canvas(LOGO_HEIGHT);
  write(letters, 'PENULTIMA', WIDTH / 2, 164, 76, 11.5);
  write(letters, 'ONLINE', WIDTH / 2, 268, 42, 6.5);
  const mask = alphaOf(letters);

  // Dark edge, then a hot rim, then metal that is lit as if it bulged.
  const rim = blur(mask, 3);
  const wide = blur(blur(mask, 7), 5);
  const bulge = blur(mask, 2);
  const image = c.getImageData(0, 0, WIDTH, LOGO_HEIGHT);
  const at = (values: Float32Array, x: number, y: number) =>
    values[clamp(y, 0, LOGO_HEIGHT - 1) * WIDTH + clamp(x, 0, WIDTH - 1)]!;
  for (let y = 0; y < LOGO_HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      const put = (color: Color, alpha: number) => blend(image.data, i * 4, color, alpha);
      put([10, 6, 10], clamp(at(wide, x - 3, y - 4) * 2.2));
      put(ramp(['#7a1f10', '#e0661e', '#ffd873'], clamp(rim[i]! * 1.7)), clamp(rim[i]! * 4 - 0.35));
      const light = (at(bulge, x + 1, y + 1) - at(bulge, x - 1, y - 1)) * 1.5;
      const [top, size] = y < 256 ? [164, 76] : [268, 42];
      const height = clamp((y - top) / size);
      const sheen = height < 0.52 ? 0.86 - height * 0.5 : 0.34 + (height - 0.52) * 0.85;
      put(ramp(['#16181f', '#4a4f5e', '#8e95a5', '#d5dbe4', '#ffffff'], clamp(sheen * 0.8 + light + (noise(x / 9, y / 2) - 0.5) * 0.12)), mask[i]!);
    }
  }
  c.putImageData(image, 0, 0);
  return posterize(c);
}

function write(c: Context, text: string, center: number, top: number, size: number, nib: number): void {
  const total = [...text].reduce((sum, letter) => sum + LETTERS[letter]!.width, 0) * size;
  let x = center - total / 2;
  const [nx, ny] = [Math.cos(-0.62) * nib / 2, Math.sin(-0.62) * nib / 2];
  c.fillStyle = c.strokeStyle = '#fff';
  c.lineWidth = nib * 0.24;
  c.lineJoin = 'round';
  for (const letter of text) {
    for (const stroke of LETTERS[letter]!.strokes) {
      const points = curve(stroke.map(([px, py]) => [x + px * size, top + py * size]));
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1]!;
        const [bx, by] = points[i]!;
        c.beginPath();
        c.moveTo(ax - nx, ay - ny);
        c.lineTo(ax + nx, ay + ny);
        c.lineTo(bx + nx, by + ny);
        c.lineTo(bx - nx, by - ny);
        c.closePath();
        c.fill();
        c.stroke();
      }
    }
    x += LETTERS[letter]!.width * size;
  }
}

function dragon(c: Context): void {
  wing(c, [446, 128], [486, 40], [[590, 8], [632, 58], [622, 112], [566, 142]], 0.2);
  // The tail goes behind the letters and comes back up.
  tube(c, [[500, 150], [556, 172], [604, 158], [620, 122], [600, 100]], [15, 11, 7, 4, 2]);
  fill(c, '#d9a441', 'M600 104L590 94L596 82L606 88L608 98Z');
  tube(c, [[424, 128], [462, 130], [505, 152]], [19, 24, 20]);
  tube(c, [[500, 148], [520, 166], [500, 184]], [17, 11, 7]);
  tube(c, [[430, 138], [414, 158], [424, 182]], [11, 8, 6]);
  spikes(c, [[372, 60], [398, 76], [416, 106], [450, 105], [490, 124], [530, 150]], 10);
  tube(c, [[430, 132], [408, 104], [388, 78], [362, 74], [348, 88]], [19, 14, 11, 10, 10]);
  wing(c, [432, 116], [404, 32], [[296, 8], [252, 46], [270, 92], [334, 58]], 0);
  // Head, looking down along the letters.
  tube(c, [[352, 84], [338, 96], [316, 110]], [12, 10, 6]);
  tube(c, [[346, 100], [334, 110], [322, 119]], [6, 4, 3]);
  fill(c, '#f0dcae', 'M350 76Q364 62 382 62Q368 70 360 84ZM344 76Q350 58 366 50Q356 64 354 80ZM318 114l1 5l3 -5zM325 110l1 5l3 -5z');
  fill(c, '#1a0d10', 'M330 92L341 88L340 94L333 96ZM311 107h3v2h-3z');
  fill(c, '#ffd84a', 'M333 92.500L339 90.500L338 93.500Z');
  for (const x of [414, 421, 428, 494, 501, 508]) fill(c, '#f0dcae', `M${x} 182l3 9l3 -9z`);
}

/** Skin between fingers that spread from the wrist; the last finger's skin runs back to the shoulder. */
function wing(c: Context, shoulder: Spot, wrist: Spot, tips: Spot[], dark: number): void {
  let path = `M${shoulder}L${wrist}L${tips[0]}`;
  const edge = [...tips, shoulder];
  for (let i = 1; i < edge.length; i++) {
    const [a, b] = [edge[i - 1]!, edge[i]!];
    const inward = [(a[0] + b[0]) / 2 * 0.7 + wrist[0] * 0.3, (a[1] + b[1]) / 2 * 0.7 + wrist[1] * 0.3];
    path += `Q${inward} ${b}`;
  }
  paint(c, new Path2D(`${path}Z`), (x, y) => {
    const angle = Math.atan2(y - wrist[1], x - wrist[0]);
    const far = Math.hypot(x - wrist[0], y - wrist[1]) / 130;
    const folds = Math.sin(angle * 17) * 0.13 + (noise(angle * 30, far * 5) - 0.5) * 0.3;
    return ramp(['#2a0d1c', '#6d1d2c', '#b7432f', '#e88a3c', '#ffcf73'], clamp(0.78 - dark - far * 0.42 + folds));
  });
  for (const tip of tips) {
    const bend: Spot = [(wrist[0] + tip[0]) / 2, (wrist[1] + tip[1]) / 2 - 7];
    tube(c, [wrist, bend, tip], [3.4, 2.6, 0.8]);
  }
  tube(c, [shoulder, [(shoulder[0] + wrist[0]) / 2 + 5, (shoulder[1] + wrist[1]) / 2], wrist], [9, 6, 4]);
  fill(c, '#f0dcae', `M${wrist[0] - 3} ${wrist[1]}l3 -13l3 13z`);
}

/** A round, scaly limb along a curve. */
function tube(c: Context, spine: Spot[], radii: number[]): void {
  const points = curve(spine);
  const steps = points.length - 1;
  const spots = points.map(([x, y], i) => {
    const place = (i / steps) * (radii.length - 1);
    const from = Math.min(radii.length - 2, Math.floor(place));
    return { x, y, r: radii[from]! + (radii[from + 1]! - radii[from]!) * (place - from) };
  });
  const outline = new Path2D();
  for (const { x, y, r } of spots) {
    outline.moveTo(x + r, y);
    outline.arc(x, y, r, 0, Math.PI * 2);
  }
  c.strokeStyle = '#08120f';
  c.lineWidth = 2;
  c.stroke(outline);
  paint(c, outline, (x, y) => {
    let best = spots[0]!;
    let closest = Infinity;
    for (const spot of spots) {
      const d = Math.hypot(x - spot.x, y - spot.y) / spot.r;
      if (d < closest) [closest, best] = [d, spot];
    }
    const light = 0.5 - ((x - best.x) * 0.5 + (y - best.y) * 0.85) / best.r * 0.52;
    const scales = best.r > 5 ? Math.abs(Math.sin((x + y) * 0.9) * Math.sin((x - y) * 0.9)) * 0.2 - 0.08 : 0;
    return ramp(['#071a18', '#0f3f36', '#1d7553', '#55b063', '#c9ec8d'], clamp(light + scales));
  });
}

function spikes(c: Context, spine: Spot[], size: number): void {
  const points = curve(spine);
  for (let i = 0; i < points.length - 5; i += 5) {
    const [x, y] = points[i]!;
    const [x2, y2] = points[i + 5]!;
    fill(c, i % 2 ? '#d9a441' : '#f0c868', `M${x} ${y + 4}L${(x + x2) / 2 + 3} ${(y + y2) / 2 - size}L${x2} ${y2 + 4}Z`);
  }
}

// ---- Brushes ----

function canvas(height: number): Context {
  const element = document.createElement('canvas');
  element.width = WIDTH;
  element.height = height;
  return element.getContext('2d', { willReadFrequently: true })!;
}

function fill(c: Context, color: string, path: string): void {
  c.fillStyle = color;
  c.fill(new Path2D(path));
}

function glowOn(c: Context, at: Spot, radius: number, color: string): void {
  c.globalCompositeOperation = 'lighter';
  glow(c, at, radius, color);
  c.globalCompositeOperation = 'source-over';
}

/** Fills a path with a colour chosen for every pixel. */
function paint(c: Context, path: Path2D, shader: Shader): void {
  const { height } = c.canvas;
  const stencil = canvas(height);
  stencil.setTransform(c.getTransform());
  stencil.fill(path);
  const mask = stencil.getImageData(0, 0, WIDTH, height).data;
  const image = c.getImageData(0, 0, WIDTH, height);
  for (let i = 0; i < mask.length; i += 4) {
    const alpha = mask[i + 3]!;
    if (alpha > 0) blend(image.data, i, shader((i / 4) % WIDTH, Math.floor(i / 4 / WIDTH)), alpha / 255);
  }
  c.putImageData(image, 0, 0);
}

function blend(data: Uint8ClampedArray, i: number, color: Color, alpha: number): void {
  const under = data[i + 3]! / 255;
  const result = alpha + under * (1 - alpha);
  if (result === 0) return;
  for (let k = 0; k < 3; k++) data[i + k] = (color[k]! * alpha + data[i + k]! * under * (1 - alpha)) / result;
  data[i + 3] = result * 255;
}

/** The ground below a jagged line through the points, down to `bottom`. */
function land(points: Spot[], rough: number, bottom = HEIGHT): Path2D {
  const path = new Path2D();
  path.moveTo(points[0]![0], bottom);
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    for (let x = ax; x <= bx; x += 2) {
      const y = ay + ((by - ay) * (x - ax)) / (bx - ax);
      path.lineTo(x, Math.min(bottom, y + (fbm(x / 9, ay + 40) - 0.5) * rough * 2));
    }
  }
  path.lineTo(points.at(-1)![0], bottom);
  path.closePath();
  return path;
}

/** Rounded rocks lit from the upper left, with cracks between them. */
function boulders(c: Context, path: Path2D, size: number, colors: string[]): void {
  paint(c, path, (px, py) => {
    const x = px / size + fbm(px / 20, py / 20) * 0.7;
    const y = py / (size * 0.72) + fbm(px / 20 + 9, py / 20) * 0.7;
    let first = 9;
    let second = 9;
    let light = 0;
    for (let cy = Math.floor(y) - 1; cy <= y + 1; cy++) {
      for (let cx = Math.floor(x) - 1; cx <= x + 1; cx++) {
        const dx = x - cx - random(cx, cy);
        const dy = y - cy - random(cx + 57, cy);
        const d = Math.hypot(dx, dy);
        if (d < first) {
          second = first;
          first = d;
          light = -(dx * 0.55 + dy * 0.8);
        } else if (d < second) second = d;
      }
    }
    const crack = clamp((second - first) * 5);
    // Grass grows on what faces the sky.
    const grassy = light > 0.12 && fbm(px / 38 + 4, py / 26) > 0.55;
    return ramp(grassy ? GRASS : colors, clamp((0.5 + light * 0.62 + (fbm(px / 5, py / 4) - 0.5) * 0.55) * (0.35 + 0.65 * crack)));
  });
}

/** Rows of bricks, on a round wall when `radius` is given. */
function stone(colors: string[], middle: number, radius: number, brick: number): Shader {
  return (x, y) => {
    const row = Math.floor(y / brick);
    const along = x + (row % 2) * brick;
    const joint = y % brick < 1 || along % (brick * 2) < 1 ? 0.2 : 0;
    const round = radius ? 0.68 - (x - middle) / radius * 0.4 : 0.55;
    return ramp(colors, clamp(round - joint + (random(Math.floor(along / brick / 2), row) - 0.5) * 0.25));
  };
}

function haze(dark: string, light: string, size: number): Shader {
  return (x, y) => ramp([dark, light], clamp(
    0.5 + (fbm(x / size, y / size) - fbm((x - 3) / size, (y - 3) / size)) * -3 + (y - 60) / 200,
  ));
}

/** Fewer colours, with a regular dot pattern in between. */
function posterize(c: Context): HTMLCanvasElement {
  const image = c.getImageData(0, 0, WIDTH, c.canvas.height);
  const { data } = image;
  const pattern = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const step = 14;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % WIDTH;
    const y = Math.floor(i / 4 / WIDTH);
    const nudge = (pattern[(y % 4) * 4 + (x % 4)]! + 0.5) / 16;
    for (let k = 0; k < 3; k++) data[i + k] = Math.floor(data[i + k]! / step + nudge) * step;
    data[i + 3] = data[i + 3]! / 255 > nudge ? 255 : 0;
  }
  c.putImageData(image, 0, 0);
  return c.canvas;
}

function alphaOf(c: Context): Float32Array {
  const { data } = c.getImageData(0, 0, WIDTH, c.canvas.height);
  return Float32Array.from({ length: data.length / 4 }, (_, i) => data[i * 4 + 3]! / 255);
}

function blur(values: Float32Array, radius: number): Float32Array {
  let from = values;
  for (const stride of [1, WIDTH]) {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += from[i + k * stride] ?? 0;
      to[i] = sum / (radius * 2 + 1);
    }
    from = to;
  }
  return from;
}

/** A smooth line through all the points. */
function curve(points: Spot[]): Spot[] {
  const result: Spot[] = [];
  const at = (i: number) => points[clamp(i, 0, points.length - 1)]!;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, d, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 12; k++) {
      const t = k / 12;
      const along = (n: 0 | 1) => 0.5 * (2 * b[n] + (d[n] - a[n]) * t
        + (2 * a[n] - 5 * b[n] + 4 * d[n] - e[n]) * t * t + (3 * b[n] - a[n] - 3 * d[n] + e[n]) * t ** 3);
      result.push([along(0), along(1)]);
    }
  }
  result.push(points.at(-1)!);
  return result;
}

// ---- Numbers ----

function clamp(value: number, low = 0, high = 1): number {
  return Math.max(low, Math.min(high, value));
}

const parsed = new Map<string, Color>();
function parse(hex: string): Color {
  let color = parsed.get(hex);
  if (!color) {
    const n = parseInt(hex.slice(1), 16);
    color = [n >> 16, (n >> 8) & 255, n & 255];
    parsed.set(hex, color);
  }
  return color;
}

function mix(a: Color, b: Color, t: number): Color {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function ramp(colors: string[], t: number): Color {
  const place = t * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(place));
  return mix(parse(colors[i]!), parse(colors[i + 1]!), place - i);
}

/** Always the same number for the same place, so the picture never changes. */
function random(x: number, y: number): number {
  let n = Math.imul(Math.floor(x) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.floor(y) + 0x7f4a7c15, 0xc2b2ae35);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return ((n ^ (n >>> 15)) >>> 0) / 2 ** 32;
}

function noise(x: number, y: number): number {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [tx, ty] = [smooth(x - x0), smooth(y - y0)];
  const top = random(x0, y0) + (random(x0 + 1, y0) - random(x0, y0)) * tx;
  const bottom = random(x0, y0 + 1) + (random(x0 + 1, y0 + 1) - random(x0, y0 + 1)) * tx;
  return top + (bottom - top) * ty;
}

function fbm(x: number, y: number): number {
  return noise(x, y) * 0.53 + noise(x * 2.1 + 7, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 5) * 0.2;
}
