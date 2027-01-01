import { beforeEach, describe, expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { WAVES } from '../shared/altar.ts';
import { FADE_MS, Music, PIECES, placeAt, QUIET_MS, SETTLE_MS } from './music.ts';

class Player {
  src = '';
  volume = 1;
  isPlaying = false;
  begun: string[] = [];
  refuses = false;
  play() {
    if (this.refuses) return Promise.reject(Object.assign(new Error(), { name: 'NotAllowedError' }));
    if (!this.isPlaying) this.begun.push(this.src.replace('/placeholder/music/', '').replace('.mp3', ''));
    this.isPlaying = true;
    return Promise.resolve();
  }
  pause() { this.isPlaying = false; }
  removeAttribute() { this.src = ''; }
  load() {}
}

let player: Player;
let music: Music;
let now: number;
/** Lets time pass as the page does, a tenth of a second at a time. */
const wait = (ms: number) => { for (const end = now + ms; now < end;) music.step(now += 100); };
const enter = (place: keyof typeof PIECES) => { music.go(place, now); wait(FADE_MS + 3_000); };
beforeEach(() => {
  player = new Player();
  music = new Music(player, null, () => 0);
  now = 1_000;
  music.step(now);
});

describe('the place', async () => {
  const map = await loadMap();
  const inside = (name: string) => {
    const { x, y, width, height } = map.regions.find((region) => region.name === name)!;
    return { x: x + (width >> 1), y: y + (height >> 1) };
  };

  test('each region has its own music', () => {
    const places = Object.fromEntries(map.regions.map(({ name }) => [name, placeAt(map, inside(name), null)]));
    expect(places).toMatchObject({
      'Emberwood': 'forest', 'The Hushwood': 'forest', 'Greymantle Crags': 'crags', 'Kingsrest': 'crags',
      'The Withered Wood': 'lawless', 'Old Varrow': 'lawless', 'Hollow Mere': 'mere', 'Kingsrest Crypt': 'crypt',
    });
    expect(placeAt(map, map.spawn, null)).toBe('town');
    expect(placeAt(map, { x: map.town!.x - 3, y: map.town!.y + 20 }, null)).toBe('fields');
  });

  test('so have the altar while waves come, and its king', () => {
    const at = { x: map.altar!.x + 5, y: map.altar!.y + 5 };
    expect([[0, 0], [1, 64], [WAVES.length, 1], [WAVES.length + 1, 0], [WAVES.length + 1, 1]].map(([wave, left]) => placeAt(map, at, { wave: wave!, left: left! })))
      .toEqual(['lawless', 'altar', 'altar', 'altar', 'king']);
  });
});

test('it is quiet after a piece, and then another of the place begins', () => {
  enter('town');
  expect(player.begun).toEqual(['kingdoms-of-eternity', 'countryside-village']);
  music.ended(now);
  wait(QUIET_MS.least - 1_000);
  expect([player.isPlaying, player.src]).toEqual([false, '']);
  wait(2_000);
  expect(player.begun.slice(2)).toEqual(['rivershore-town']);
});

test('only after a while in another place the music fades and changes, so a border can be crossed back and forth', () => {
  enter('town');
  for (let i = 0; i < 5; i++) {
    music.go('fields', now);
    wait(SETTLE_MS - 1_000);
    music.go('town', now);
    wait(SETTLE_MS - 1_000);
  }
  expect([player.begun.length, player.volume]).toEqual([2, music.volume]);
  music.go('fields', now);
  wait(SETTLE_MS + FADE_MS / 2);
  expect(player.volume).toBeGreaterThan(0);
  expect(player.volume).toBeLessThan(music.volume * 0.7);
  wait(FADE_MS + 2_000);
  expect([player.begun.slice(2), player.volume]).toEqual([['across-the-lands'], music.volume]);
});

test('at the altar there is no quiet, and the king changes the music at once', () => {
  enter('lawless');
  enter('altar');
  expect(player.begun.at(-1)).toBe('corrupt-sanctum');
  music.ended(now);
  wait(3_000);
  expect(player.begun.slice(-2)).toEqual(['corrupt-sanctum', 'corrupt-sanctum']);
  enter('king');
  expect(player.begun.at(-1)).toBe('battle-for-the-king');
});

test('off is silent and loads nothing, and on begins at once', () => {
  music.set(false, 0.5, now);
  expect([player.isPlaying, player.src]).toEqual([false, '']);
  enter('town');
  wait(QUIET_MS.most);
  expect(player.begun).toHaveLength(1);
  music.set(true, 0.5, now);
  expect([player.begun.at(-1), player.volume]).toEqual(['countryside-village', 0.5]);
});

test('the choice is remembered, and nonsense in its place does no harm', () => {
  music.set(false, 0.25, now);
  expect(new Music(player, music.stored)).toMatchObject({ on: false, volume: 0.25 });
  for (const stored of ['{', 'null', '{"on":1,"volume":7}']) expect(new Music(player, stored)).toMatchObject({ on: true, volume: 0.4 });
});

test('it waits for the first click where the browser wants one, and while the tab is hidden', async () => {
  player = new Player();
  player.refuses = true;
  music = new Music(player);
  music.step(now);
  await Promise.resolve();
  wait(1_000);
  expect(player.isPlaying).toBe(false);
  player.refuses = false;
  music.pressed();
  expect(player.isPlaying).toBe(true);
  music.hide(true);
  music.pressed();
  wait(1_000);
  expect(player.isPlaying).toBe(false);
  music.hide(false);
  expect(player.isPlaying).toBe(true);
});
