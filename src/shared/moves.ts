interface KindOfMove {
  name: string;
  /** The share of the damage that the blow does in addition. */
  adds?: number;
  /** The share of its damage that a second blow does, at once. */
  repeats?: number;
  /** The share of the damage that the monster loses again, bit by bit. */
  rends?: number;
  /** For how long the monster neither strikes nor moves. */
  stunMs?: number;
  /** Never misses. */
  sure?: boolean;
}

/** What the weapons can do besides ordinary blows and shots. Only monsters suffer them. */
export const MOVES = {
  rend: { name: 'Rend', rends: 0.75 },
  doublestrike: { name: 'Double Strike', repeats: 0.75 },
  crushingblow: { name: 'Crushing Blow', adds: 0.75 },
  stunningblow: { name: 'Stunning Blow', stunMs: 3_000 },
  aimedshot: { name: 'Aimed Shot', adds: 0.25, sure: true },
} as const satisfies Record<string, KindOfMove>;
export type Move = keyof typeof MOVES;

/** What each of them takes: mana, skill with the weapon in tenths of a point, and time until the next. */
export const MOVE_MANA = 10;
export const MOVE_SKILL = 600;
export const MOVE_REST_MS = 10_000;
/** How what a monster loses to a Rend is spread. */
export const REND = { times: 4, everyMs: 2_000 };

export function kindOfMove(move: Move): KindOfMove {
  return MOVES[move];
}

/** What the blow of a move does at once. `second` is what another blow would do. */
export function damageOfMove(move: Move, damage: number, second: number): number {
  const { adds = 0, repeats = 0 } = kindOfMove(move);
  return Math.round(damage * (1 + adds)) + Math.round(second * repeats);
}

/** What a move does, in words. */
export function effectOf(move: Move): string {
  const { adds, repeats, rends, stunMs, sure } = kindOfMove(move);
  const percent = (share: number) => `${share * 100}%`;
  if (rends) return `the monster loses another ${percent(rends)} of the damage over ${REND.times * REND.everyMs / 1_000} seconds`;
  if (repeats) return `a second blow follows at once, for ${percent(repeats)} of its damage`;
  if (stunMs) return `the monster neither strikes nor moves for ${stunMs / 1_000} seconds`;
  return `${sure ? 'never misses, and does ' : ''}${percent(adds!)} more damage`;
}
