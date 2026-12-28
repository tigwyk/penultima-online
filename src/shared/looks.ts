/** What a player can choose for the looks of a character. The names are saved, so never rename or remove one. */
export const LOOKS = {
  skin: { pale: 0xf7d6bd, fair: 0xf0c3a0, tan: 0xd9a27a, olive: 0xb98d62, brown: 0x9a6442, dark: 0x6e4630 },
  hair: ['bald', 'short', 'swept', 'shoulder', 'long', 'wild'],
  hairColour: {
    black: 0x3a3232, brown: 0x7a4e2a, chestnut: 0xa0603a, red: 0xd0582a, blond: 0xe0b85c, straw: 0xf2dc9c, grey: 0xa8a8a8, white: 0xffffff,
  },
  beard: ['none', 'full'],
  top: ['tunic', 'shirt', 'coat', 'robe'],
  legs: ['trousers', 'wide'],
  dye: {
    red: 0xc84a40, rust: 0xc87840, ochre: 0xd8b04a, olive: 0x98a050, green: 0x5a9a5a, teal: 0x4a9a9a,
    blue: 0x5a7ac8, purple: 0x9060b0, rose: 0xd88aa0, brown: 0x8a6444, black: 0x4a4a50, white: 0xf4f0e4,
  },
} as const;

export interface Looks {
  skin: keyof typeof LOOKS.skin;
  hair: (typeof LOOKS.hair)[number];
  /** Also that of the beard. */
  hairColour: keyof typeof LOOKS.hairColour;
  beard: (typeof LOOKS.beard)[number];
  top: (typeof LOOKS.top)[number];
  topDye: keyof typeof LOOKS.dye;
  legs: (typeof LOOKS.legs)[number];
  legsDye: keyof typeof LOOKS.dye;
}

const names = (options: readonly string[] | Record<string, number>): readonly string[] => Array.isArray(options) ? options : Object.keys(options);

/** The names to choose from, for each part. */
export const LOOK_OPTIONS: Record<keyof Looks, readonly string[]> = {
  skin: names(LOOKS.skin), hair: LOOKS.hair, hairColour: names(LOOKS.hairColour), beard: LOOKS.beard,
  top: LOOKS.top, topDye: names(LOOKS.dye), legs: LOOKS.legs, legsDye: names(LOOKS.dye),
};
const PARTS = Object.keys(LOOK_OPTIONS) as (keyof Looks)[];

/** The looks in what a player sent, without anything else in it, or null if a part is missing or unknown. */
export function parseLooks(value: unknown): Looks | null {
  if (typeof value !== 'object' || value === null) return null;
  const chosen = value as Record<string, unknown>;
  if (!PARTS.every((part) => LOOK_OPTIONS[part].includes(chosen[part] as string))) return null;
  return Object.fromEntries(PARTS.map((part) => [part, chosen[part]])) as unknown as Looks;
}

export function randomLooks(random = Math.random): Looks {
  return Object.fromEntries(PARTS.map((part) => [part, LOOK_OPTIONS[part][Math.floor(random() * LOOK_OPTIONS[part].length)]])) as unknown as Looks;
}

/** One dye for every sixth of the colour wheel. */
const HUES = ['red', 'ochre', 'green', 'teal', 'blue', 'purple'] as const;

/** The looks of a character who has not chosen any: like the figure everyone once had, in the colour, a hue in degrees, it had then. */
export function looksFrom(tint: number): Looks {
  return {
    skin: 'fair', hair: 'swept', hairColour: 'red', beard: 'none', top: 'tunic', topDye: HUES[Math.round(tint / 60) % HUES.length]!, legs: 'trousers', legsDye: 'olive',
  };
}
