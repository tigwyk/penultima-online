import { WAVES, type AltarState } from '../shared/altar.ts';
import { isLawless } from '../shared/lawless.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, type WorldMap } from '../shared/world-map.ts';

/** What plays where, by the names of the files that `scripts/copy-music.ts` makes. */
export const PIECES = {
  title: ['kingdoms-of-eternity'],
  town: ['countryside-village', 'rivershore-town'],
  fields: ['across-the-lands', 'elysian-above'],
  forest: ['twilight-forest'],
  crags: ['cavern-of-reflection'],
  lawless: ['dark-forest'],
  mere: ['province-of-kira'],
  crypt: ['the-endless-dungeon'],
  altar: ['corrupt-sanctum'],
  king: ['battle-for-the-king'],
} satisfies Record<string, string[]>;
export type Place = keyof typeof PIECES;

const REGIONS: Record<string, Place> = {
  'Emberwood': 'forest', 'The Hushwood': 'forest', 'Greymantle Crags': 'crags', 'Kingsrest': 'crags', 'Hollow Mere': 'mere', 'Kingsrest Crypt': 'crypt',
};

export const QUIET_MS = { least: 60_000, most: 180_000 };
/** How long someone must be in another place before its music begins. */
export const SETTLE_MS = 10_000;
export const FADE_MS = 3_000;
const BREATH_MS = 2_000;
const TICK_MS = 100;
const KEY = 'music';

export function placeAt(map: WorldMap, tile: Point, altar: AltarState | null): Place {
  if (altar && altar.wave > 0) return altar.wave > WAVES.length && altar.left > 0 ? 'king' : 'altar';
  if (map.town && contains(map.town, tile)) return 'town';
  return REGIONS[map.regionAt(tile) ?? ''] ?? (isLawless(map, tile) ? 'lawless' : 'fields');
}

type Player = Pick<HTMLAudioElement, 'src' | 'volume' | 'play' | 'pause' | 'removeAttribute' | 'load'>;

/** Plays a piece that fits the place, then is quiet for a while, as in Ultima Online. */
export class Music {
  on = true;
  /** From 0 to 1. */
  volume = 0.4;
  private place: Place = 'title';
  private wanted: Place = 'title';
  private wantedSince = 0;
  private playing: string | null = null;
  /** The last piece, which is not chosen again where there is another. */
  private last = '';
  private nextAt = 0;
  private fadingSince: number | null = null;
  /** The browser allows no music before the first click or key. */
  private blocked = false;
  private hidden = false;
  /** One for the whole visit, because Safari allows each one only after a click. */
  private readonly player: Player;
  private readonly random: () => number;

  constructor(player: Player, stored: string | null = null, random = Math.random) {
    this.player = player;
    this.random = random;
    try {
      const { on, volume } = JSON.parse(stored ?? '{}') as Partial<Music>;
      if (typeof on === 'boolean') this.on = on;
      if (typeof volume === 'number' && volume >= 0 && volume <= 1) this.volume = volume;
    } catch { /* as if nothing was stored */ }
  }

  get stored(): string {
    return JSON.stringify({ on: this.on, volume: this.volume });
  }

  go(place: Place, now: number): void {
    if (place === this.wanted) return;
    this.wanted = place;
    this.wantedSince = now;
  }

  set(on: boolean, volume: number, now: number): void {
    if (on !== this.on) {
      this.stop(now);
      this.nextAt = now;
    }
    this.on = on;
    this.volume = volume;
    this.step(now);
  }

  /** While the tab is hidden, the music waits. */
  hide(hidden: boolean): void {
    this.hidden = hidden;
    if (!this.playing) return;
    if (hidden) this.player.pause();
    else this.play();
  }

  /** To be called on a click or key, in case the browser was waiting for one. */
  pressed(): void {
    if (this.blocked && this.playing && !this.hidden) this.play();
  }

  /** The piece came to its end, or could not be played. */
  ended(now: number): void {
    if (!this.playing) return;
    this.stop(now);
    const goesOn = this.place === 'altar' || this.place === 'king';
    this.nextAt = now + (goesOn ? BREATH_MS : QUIET_MS.least + this.random() * (QUIET_MS.most - QUIET_MS.least));
  }

  step(now: number): void {
    if (!this.on || this.hidden) return;
    const atOnce = [this.place, this.wanted].includes('title') || this.wanted === 'altar' || this.wanted === 'king';
    if (this.wanted !== this.place && (atOnce || now - this.wantedSince >= SETTLE_MS)) {
      this.place = this.wanted;
      if (this.playing) this.fadingSince ??= now;
      else this.nextAt = now;
    }
    if (this.playing) {
      const left = this.fadingSince === null ? 1 : 1 - (now - this.fadingSince) / FADE_MS;
      if (left <= 0) this.stop(now);
      else this.player.volume = this.volume * left;
    } else if (now >= this.nextAt) this.start();
  }

  private start(): void {
    const pieces: string[] = PIECES[this.place];
    const others = pieces.filter((piece) => pieces.length === 1 || piece !== this.last);
    this.playing = this.last = others[Math.floor(this.random() * others.length)]!;
    this.player.src = `/placeholder/music/${this.playing}.mp3`;
    this.player.volume = this.volume;
    this.play();
  }

  private play(): void {
    this.blocked = false;
    // What is missing or broken also ends by the event `error`.
    this.player.play().catch((error: Error) => { if (error.name === 'NotAllowedError') this.blocked = true; });
  }

  /** Ends the piece, and its download too. */
  private stop(now: number): void {
    if (!this.playing) return;
    this.playing = this.fadingSince = null;
    this.blocked = false;
    this.nextAt = now + BREATH_MS;
    this.player.pause();
    this.player.removeAttribute('src');
    this.player.load();
  }
}

/** The music of this visit, with its button on the title page. */
export function startMusic(): MusicControls {
  const player = new Audio();
  player.preload = 'none';
  const music = new Music(player, localStorage.getItem(KEY));
  const now = () => performance.now();
  for (const end of ['ended', 'error']) player.addEventListener(end, () => music.ended(now()));
  for (const press of ['click', 'keydown']) window.addEventListener(press, () => music.pressed());
  document.addEventListener('visibilitychange', () => music.hide(document.hidden));
  music.hide(document.hidden);
  setInterval(() => music.step(now()), TICK_MS);

  const button = document.querySelector<HTMLButtonElement>('#title-music')!;
  const watchers = new Set<() => void>();
  const show = () => {
    button.textContent = `Music: ${music.on ? 'on' : 'off'}`;
    for (const watcher of watchers) watcher();
  };
  const set = (on: boolean, volume: number) => {
    music.set(on, volume, now());
    localStorage.setItem(KEY, music.stored);
    show();
  };
  button.addEventListener('click', () => set(!music.on, music.volume));
  show();
  return {
    go: (place) => music.go(place, now()),
    fill(content, signal) {
      const read = wireSwitch(content, music, set, signal);
      watchers.add(read);
      signal.addEventListener('abort', () => watchers.delete(read));
    },
  };
}

/** Makes a switch and a volume in a window work. Returns what shows them anew. */
export function wireSwitch(content: HTMLElement, state: { readonly on: boolean; readonly volume: number }, set: (on: boolean, volume: number) => void, signal: AbortSignal): () => void {
  const [on, volume] = content.querySelectorAll('input') as unknown as [HTMLInputElement, HTMLInputElement];
  const read = () => {
    on.checked = state.on;
    volume.value = String(Math.round(state.volume * 100));
    volume.disabled = !state.on;
  };
  const write = () => {
    set(on.checked, volume.valueAsNumber / 100);
    read();
  };
  on.addEventListener('change', write);
  volume.addEventListener('input', write);
  // After the mouse, the keys belong to the game again.
  window.addEventListener('pointerup', () => { for (const input of [on, volume]) input.blur(); }, { signal });
  read();
  return read;
}

export interface MusicControls {
  /** Says where the player is now. */
  go(place: Place): void;
  /** Makes the switch and the volume in a window work. */
  fill(content: HTMLElement, signal: AbortSignal): void;
}
