import type { Task } from './skills.ts';

/** How often someone can try each of hiding, tracking and searching. */
export const TRY_MS = 10_000;
/** How long after a blow or a spell nobody can hide. */
export const CALM_MS = 10_000;
/** How long someone who can be seen again neither strikes nor begins a spell. */
export const ALERT_MS = 1_000;
/** Standing still for so long gives back one step unseen. */
export const STEP_BACK_MS = 1_000;
/** How long a track can be followed. */
export const TRAIL_MS = 60_000;
/** The most that a list of tracks shows. */
export const MOST_TRACKS = 20;

export const HIDE_TASK: Task = { from: 0, sure: 100 };
/** From how many points of Hiding on someone can walk unseen. */
const WALKS_FROM = 30;

/** How many steps someone can walk unseen, with Hiding in tenths of a point. */
export function stepsUnseen(hiding: number, metal: boolean): number {
  return metal || hiding < WALKS_FROM * 10 ? 0 : Math.floor(hiding / 50);
}

/** How many tiles away someone finds tracks, with Tracking in tenths of a point. */
export const trackRange = (tracking: number): number => 10 + Math.floor(tracking / 20);

/** How many tiles away someone finds the hidden. */
export const searchRange = (tracking: number): number => 2 + Math.floor(tracking / 200);

/** The chance that one search finds someone hidden in range. */
export const findChance = (tracking: number, hiding: number): number => Math.min(0.95, Math.max(0.05, 0.5 + (tracking - hiding) / 1_000));
