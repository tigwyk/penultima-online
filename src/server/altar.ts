import { CALLED, CHAMPION_MS, GIVE_UP_MS, REST_MS, RISE_MS, WAVES, middleOf } from '../shared/altar.ts';
import { MONSTERS, type MonsterKind } from '../shared/monsters.ts';
import type { Rect } from '../shared/world-map.ts';
import type { Monster, Monsters } from './monsters.ts';

const CHAMPION = WAVES.length + 1;

/** The altar where the dead rise in waves, and then their champion. Never saved: after a restart it begins with the first wave. */
export class Altar {
  readonly area: Rect;
  /** Of `WAVES` from 1 on, `CHAMPION`, or 0 while the altar rests. */
  wave = 1;
  /** How many of the wave are to be killed. Of the champion, none until he has risen. */
  left = 0;
  private readonly monsters: Monsters;
  private readonly random: () => number;
  /** Those of the wave that have not risen yet. */
  private waiting: MonsterKind[] = [];
  /** When the next may rise, one for each that may still be there at once, the first first. */
  private rises: number[] = [];
  private readonly risen = new Set<Monster>();
  private champion: Monster | null = null;
  private called = 0;
  /** What each has done to those who fell, by the id of the character. */
  private damage = new Map<number, number>();
  /** When something last fell here or the champion was fought, or when he comes, or when the rest ends. */
  private since = 0;

  constructor(area: Rect, monsters: Monsters, random: () => number) {
    this.area = area;
    this.monsters = monsters;
    this.random = random;
    this.begin(1, -RISE_MS);
  }

  /** Lets rise what is due. Says so when it is the champion. */
  tick(now: number): 'risen' | null {
    const { champion } = this;
    if (this.wave === 0) {
      if (now >= this.since) this.begin(1, now);
    } else if (champion) {
      if (champion.damage.size > 0) this.since = now;
      else if (now - this.since >= GIVE_UP_MS) this.giveUp(now);
      this.callKnights(champion);
    } else if (this.wave === CHAMPION) {
      if (now < this.since) return null;
      this.champion = this.monsters.raise('king', this.area, null, middleOf(this.area));
      if (!this.champion) return null;
      this.risen.add(this.champion);
      [this.since, this.left, this.called] = [now, 1, 0];
      return 'risen';
    } else if (this.damage.size > 0 && now - this.since >= GIVE_UP_MS) this.giveUp(now);
    else {
      while (this.waiting.length > 0 && this.rises.length > 0 && now >= this.rises[0]!) {
        const one = this.monsters.raise(this.waiting.at(-1)!, this.area, null);
        if (!one) break;
        this.risen.add(one);
        this.waiting.pop();
        this.rises.shift();
      }
    }
    return null;
  }

  /** Takes note of a monster that fell, if it is one of these. Says so when it was the champion. */
  died(monster: Monster, now: number): 'fallen' | null {
    if (!this.risen.delete(monster)) return null;
    for (const [{ id }, done] of monster.damage) this.damage.set(id, (this.damage.get(id) ?? 0) + done);
    if (this.champion) {
      if (monster !== this.champion) return null;
      this.clear();
      const [least, most] = REST_MS;
      [this.wave, this.left, this.since] = [0, 0, now + least + this.random() * (most - least)];
      return 'fallen';
    }
    this.since = now;
    this.left--;
    this.rises.push(now + RISE_MS);
    if (this.left === 0) this.begin(this.wave + 1, now);
    return null;
  }

  /** The damage of everyone since the first wave, which is forgotten with this. */
  takeDamage(): ReadonlyMap<number, number> {
    const { damage } = this;
    this.damage = new Map();
    return damage;
  }

  private begin(wave: number, now: number): void {
    this.wave = wave;
    this.since = now;
    if (wave === CHAMPION) {
      this.since = now + CHAMPION_MS;
      return;
    }
    const { monsters, atOnce } = WAVES[wave - 1]!;
    this.waiting = (Object.entries(monsters) as [MonsterKind, number][]).flatMap(([kind, count]) => new Array<MonsterKind>(count).fill(kind));
    for (let i = this.waiting.length - 1; i > 0; i--) {
      const other = Math.floor(this.random() * (i + 1));
      [this.waiting[i], this.waiting[other]] = [this.waiting[other]!, this.waiting[i]!];
    }
    this.left = this.waiting.length;
    this.rises = new Array<number>(atOnce).fill(now + RISE_MS);
  }

  private giveUp(now: number): void {
    this.clear();
    this.damage.clear();
    this.begin(1, now);
  }

  private clear(): void {
    for (const monster of this.risen) this.monsters.dismiss(monster);
    this.risen.clear();
    this.champion = null;
  }

  /** At two thirds and at one third of his health. Once he is as good as new, he can call them again. */
  private callKnights(champion: Monster): void {
    if (champion !== this.champion) return; // gone a moment ago
    const { health } = MONSTERS.king;
    if (champion.health >= health) this.called = 0;
    if (this.called === 2 || champion.health > health * (1 - (this.called + 1) / 3)) return;
    this.called++;
    for (let i = 0; i < CALLED.each && this.risen.size <= CALLED.most; i++) {
      const knight = this.monsters.raise('knight', this.area, champion.target, champion.tile);
      if (knight) this.risen.add(knight);
    }
  }
}
