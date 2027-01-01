export type Kind = 'clear' | 'rain' | 'fog' | 'snow';
export type Strengths = Record<Exclude<Kind, 'clear'>, number>;

/** How long the weather of a region stays the same at least, and how long it takes to come and go. */
export const STRETCH_MS = 20 * 60_000;
export const BUILD_MS = 2 * 60_000;

const WOODS = { rain: 20, fog: 15, snow: 0 };
const NORTH = { rain: 10, fog: 5, snow: 25 };
const WASTES = { rain: 15, fog: 30, snow: 0 };
/** Out of 100 stretches of time, how many have which weather. The rest are clear, and so is every other region. */
export const CHANCES: Record<string, Strengths> = {
  'Fallowmead': { rain: 20, fog: 5, snow: 0 },
  'Emberwood': WOODS, 'The Hushwood': WOODS,
  'Greymantle Crags': NORTH, 'Kingsrest': NORTH,
  'The Withered Wood': WASTES, 'Old Varrow': WASTES,
  'Hollow Mere': { rain: 20, fog: 30, snow: 0 },
};

/** The same number from 0 to 1 for the same text, on every computer. */
function chanceOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

function pick(region: string, stretch: number): Kind {
  let left = chanceOf(`${region} ${stretch}`) * 100;
  for (const [kind, chance] of Object.entries(CHANCES[region] ?? {})) {
    left -= chance;
    if (left < 0) return kind as Kind;
  }
  return 'clear';
}

/**
 * The weather of a region at a time in milliseconds since 1970, and how strong each kind is from 0 to 1 while it changes.
 * It follows from these two alone, so everyone sees the same without being told.
 */
export function weatherAt(region: string, time: number): { kind: Kind; strengths: Strengths } {
  // Each region begins its stretches at a minute of its own.
  const since = time + chanceOf(region) * STRETCH_MS;
  const stretch = Math.floor(since / STRETCH_MS);
  const kind = pick(region, stretch);
  const before = pick(region, stretch - 1);
  const built = Math.min(1, (since - stretch * STRETCH_MS) / BUILD_MS);
  const strengths = { rain: 0, fog: 0, snow: 0 };
  if (before !== 'clear') strengths[before] += 1 - built;
  if (kind !== 'clear') strengths[kind] += built;
  return { kind, strengths };
}
