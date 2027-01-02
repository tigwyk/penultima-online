import type Phaser from 'phaser';
import { WEAPONS } from '../shared/combat.ts';
import type { Worn } from '../shared/items.ts';
import type { MonsterKind } from '../shared/monsters.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { TILE_WIDTH } from '../shared/tiles.ts';
import { VIEW_RANGE } from '../shared/world.ts';
import { wireSwitch } from './music.ts';

/** What can be heard, and how many versions there are of it. The files are made by `scripts/copy-sounds.ts`. */
export const SOUNDS = {
  miss: 3, blade: 3, blunt: 3, fist: 3, block: 3, bow: 1, arrow: 1, special: 1, breath: 1, falls: 2, youdie: 1, poisoned: 1,
  casting: 1, fizzle: 1, heal: 1, greaterheal: 1, cure: 1, firedart: 1, fireball: 1, chill: 1, lightning: 1, poison: 1,
  cast: 1, bite: 1, haul: 1,
  mine: 3, chop: 3, anvil: 3, workbench: 3, forge: 1, smash: 2, made: 1, fails: 1,
  gold: 2, bag: 2, chest: 1, lock: 1, breaks: 2, bandage: 2, potion: 1, map: 2, dug: 1, found: 1, tenth: 1,
};
export type Sound = keyof typeof SOUNDS;
export const fileOf = (sound: Sound, version: number) => `${sound}-${version}`;
export const FILES = (Object.keys(SOUNDS) as Sound[]).flatMap((sound) => Array.from({ length: SOUNDS[sound] }, (_, i) => fileOf(sound, i + 1)));

/** So many at once at most. */
export const MOST = 12;
/** The same sound twice within this time is heard as one. */
const MOMENT_MS = 50;
/** How far up or down the pitch may differ, in hundredths of a semitone. */
const DETUNE = 100;
/** From this far to the side, in pixels of the world, a sound comes from there alone. */
const ASIDE = 10 * TILE_WIDTH;
const KEY = 'sounds';

export interface Speaker {
  /** Fetches all files that are not there yet. */
  load(): void;
  /** Returns what stops it, or null if it cannot be played. The delay is in seconds. */
  start(file: string, how: { volume: number; pan: number; detune: number; delay: number }, end: () => void): (() => void) | null;
}

export interface Where {
  /** How many tiles away. */
  away?: number;
  /** How far to the right, in pixels of the world. */
  side?: number;
  /** In so many milliseconds, such as when the arrow arrives. */
  wait?: number;
  /** Done by or to the player, so it goes before the sounds of others. */
  own?: boolean;
}

/** Plays what happens in view: the nearer, the louder, and never more than can be told apart. */
export class Sounds {
  on = true;
  /** From 0 to 1. */
  volume = 0.5;
  hidden = false;
  private speaker: Speaker | null = null;
  private readonly playing = new Set<{ sound: Sound; at: number; rank: number; stop: () => void }>();
  private readonly random: () => number;

  constructor(stored: string | null = null, random = Math.random) {
    this.random = random;
    try {
      const { on, volume } = JSON.parse(stored ?? '{}') as Partial<Sounds>;
      if (typeof on === 'boolean') this.on = on;
      if (typeof volume === 'number' && volume >= 0 && volume <= 1) this.volume = volume;
    } catch { /* as if nothing was stored */ }
  }

  get stored(): string {
    return JSON.stringify({ on: this.on, volume: this.volume });
  }

  /** Each visit to the world has its own speaker, and there is none outside it. */
  attach(speaker: Speaker | null): void {
    this.playing.clear();
    this.speaker = speaker;
    if (this.on) speaker?.load();
  }

  set(on: boolean, volume: number): void {
    if (on && !this.on) this.speaker?.load();
    this.on = on;
    this.volume = volume;
    if (!on) for (const one of this.playing) this.end(one);
  }

  play(sound: Sound, { away = 0, side = 0, wait = 0, own = false }: Where, now: number): void {
    const near = 1 - away / VIEW_RANGE;
    if (!this.speaker || !this.on || this.hidden || near <= 0) return;
    const rank = near + (own ? 1 : 0);
    const at = now + wait;
    const all = [...this.playing];
    const same = all.find((one) => one.sound === sound && Math.abs(one.at - at) < MOMENT_MS);
    const gives = same ?? (all.length < MOST ? null : all.reduce((least, one) => (one.rank < least.rank ? one : least)));
    if (gives && gives.rank >= rank) return;
    const version = 1 + Math.floor(this.random() * SOUNDS[sound]);
    const detune = (this.random() * 2 - 1) * DETUNE;
    const one = { sound, at, rank, stop: () => {} };
    const stop = this.speaker.start(fileOf(sound, version), {
      volume: this.volume * near ** 2, pan: Math.max(-1, Math.min(1, side / ASIDE)), detune, delay: wait / 1_000,
    }, () => this.playing.delete(one));
    if (!stop) return;
    if (gives) this.end(gives);
    one.stop = stop;
    this.playing.add(one);
  }

  private end(one: { stop: () => void }): void {
    this.playing.delete(one as never);
    one.stop();
  }
}

const ARMED: MonsterKind[] = ['skeleton', 'knight', 'king', 'cutthroat', 'demonspawn', 'demonlord'];

/** How a hit sounds of someone who wears this, or of this monster. */
export function blowOf(worn: Worn, monster?: MonsterKind): 'blade' | 'blunt' | 'fist' {
  if (monster) return ARMED.includes(monster) ? 'blade' : monster === 'chief' ? 'blunt' : 'fist';
  const skill = worn.map(({ kind }) => WEAPONS[kind]?.skill).find((found) => found);
  return !skill ? 'fist' : skill === 'macefighting' ? 'blunt' : 'blade';
}

/** What is heard of a blow or a shot, and after how many milliseconds. What monsters shoot is fire. */
export function strokeOf(
  { damage, shot, blocked, move }: Pick<Extract<ServerMessage, { type: 'swing' }>, 'damage' | 'shot' | 'blocked' | 'move'>, blow: Sound, wait: number, monster?: MonsterKind,
): [Sound, number][] {
  const hit = !shot ? blow : monster ? 'fireball' : 'arrow';
  return [
    ...(shot && !monster ? [['bow', 0] as [Sound, number]] : []),
    [damage > 0 ? hit : blocked ? 'block' : 'miss', wait],
    ...(move ? [['special', wait] as [Sound, number]] : []),
  ];
}

/** Plays through the scene, for as long as that is there. */
export function speakerOf(scene: Phaser.Scene): Speaker {
  const manager = scene.sound;
  // Or what is asked for while another window has the focus would all be heard at once afterwards.
  manager.pauseOnBlur = false;
  return {
    load() {
      for (const file of FILES) if (!scene.cache.audio.exists(file)) scene.load.audio(file, `placeholder/sounds/${file}.mp3`);
      scene.load.start();
    },
    start(file, how, end) {
      if (manager.locked || !scene.cache.audio.exists(file)) return null; // locked until the first click or key
      const sound = manager.add(file);
      const over = () => {
        end();
        sound.destroy();
      };
      sound.once('complete', over);
      sound.play(how);
      return over;
    },
  };
}

export interface SoundControls {
  readonly sounds: Sounds;
  /** Makes the switch and the volume in a window work. */
  fill(content: HTMLElement, signal: AbortSignal): void;
}

/** The sounds of this visit. */
export function startSounds(): SoundControls {
  const sounds = new Sounds(localStorage.getItem(KEY));
  const hide = () => { sounds.hidden = document.hidden; };
  document.addEventListener('visibilitychange', hide);
  hide();
  return {
    sounds,
    fill: (content, signal) => {
      wireSwitch(content, sounds, (on, volume) => {
        sounds.set(on, volume);
        localStorage.setItem(KEY, sounds.stored);
      }, signal);
    },
  };
}
