import { nameOf, type ItemKind, type ItemView } from './items.ts';
import type { Material } from './materials.ts';

interface KindOfSet {
  name: string;
  material: Material;
  pieces: readonly ItemKind[];
  /** The share of what the undead do that it keeps off, of what the armour lets through. */
  ward?: number;
  /** The share of the time between blows or shots that it saves. */
  haste?: number;
}

/** Armour pieces of one material that do more for whoever wears them all. No two can be worn at once: each needs the head, chest and legs. */
export const SETS = {
  gravewatch: { name: 'Gravewatch', material: 'silver', pieces: ['chaincoif', 'chaintunic', 'chainleggings'], ward: 0.15 },
  bearskin: {
    name: 'Bearskin', material: 'thick', haste: 0.1,
    pieces: ['leathercap', 'studdedgorget', 'studdedtunic', 'studdedsleeves', 'studdedgloves', 'studdedleggings'],
  },
} as const satisfies Record<string, KindOfSet>;
export type SetKind = keyof typeof SETS;
const ALL = Object.keys(SETS) as SetKind[];

/** What decides whether a thing is part of a set: neither who made it nor how good it is. */
type Piece = { kind: ItemKind; material?: Material | null };

export function kindOfSet(set: SetKind): KindOfSet {
  return SETS[set];
}

/** The set that a thing is part of, if any. */
export function setOf({ kind, material }: Piece): SetKind | null {
  return ALL.find((set) => kindOfSet(set).material === material && kindOfSet(set).pieces.includes(kind)) ?? null;
}

function missing(set: SetKind, worn: readonly Piece[]): ItemKind[] {
  return kindOfSet(set).pieces.filter((piece) => !worn.some((one) => one.kind === piece && setOf(one) === set));
}

/** The set of which someone wears every piece, if any. */
export function wornSet(worn: readonly Piece[]): SetKind | null {
  return ALL.find((set) => missing(set, worn).length === 0) ?? null;
}

/** What a complete set does for its wearer. */
export function bonusOf(set: SetKind): string {
  const { ward, haste } = kindOfSet(set);
  return ward ? `the undead do ${Math.round(ward * 100)}% less damage to you` : `your blows and shots take ${Math.round(haste! * 100)}% less time`;
}

/** How far someone is with a set: its bonus, or which pieces are missing. */
export function progressOf(set: SetKind, worn: readonly Piece[]): string {
  const { name, pieces, material } = kindOfSet(set);
  const left = missing(set, worn);
  if (left.length === 0) return `${name}, complete: ${bonusOf(set)}`;
  return `${name}, ${pieces.length - left.length} of ${pieces.length} worn. Missing: ${left.map((kind) => nameOf({ kind, material }).replace(/^pair of /, '')).join(', ')}`;
}

/** What a player should know about the set that a thing is part of, in lines, or null when there is none. */
export function setDetails(thing: Pick<ItemView, 'kind' | 'material'>, worn: readonly Piece[]): string | null {
  const set = setOf(thing);
  if (!set) return null;
  return `Part of ${progressOf(set, worn)}${wornSet(worn) === set ? '' : `.\nComplete: ${bonusOf(set)}`}`;
}

/** Which sets the window with what is worn tells about: those with at least two pieces on. */
export function begunSets(worn: readonly Piece[]): SetKind[] {
  return ALL.filter((set) => kindOfSet(set).pieces.length - missing(set, worn).length >= 2);
}
