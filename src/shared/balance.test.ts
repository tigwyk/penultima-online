/** How often each weapon beats each creature. The numbers are for the balance, so they are printed. */
import { expect, test } from 'vitest';
import { SUITS, dexterityCost } from './armour.ts';
import { WEAPONS, blockChance, damageBonus, damageOf, hitChance, protectionOf, swingMs, type Made } from './combat.ts';
import { kindOf, type ItemKind } from './items.ts';
import type { Material } from './materials.ts';
import { MONSTERS, slainAs, type MonsterKind } from './monsters.ts';
import { MOVE_MANA, MOVE_REST_MS, REND, damageOfMove, kindOfMove } from './moves.ts';
import type { Properties } from './properties.ts';
import { kindOfSet, wornSet } from './sets.ts';
import { maxHealth, noSkills } from './skills.ts';
import { manaMs } from './spells.ts';
import { WALK_MS } from './world.ts';

/** Skills in points. `skill` is Parrying too, except for a new character. `armour` is what the suit alone keeps off; leather, which is to come, stands for light armour. */
const STAGES = {
  New: { skill: 50, tactics: 40, strength: 45, dexterity: 25, armour: 0 },
  Middling: { skill: 70, tactics: 70, strength: 70, dexterity: 50, armour: 0.14 },
  High: { skill: 90, tactics: 90, strength: 90, dexterity: 80 - SUITS.plate.dexterity, armour: SUITS.plate.protection },
};
const DUELS = 4_000;

interface Gear { weapon: Made; shield: Made; worn: Made[] }

/** All stand still and strike until one side is dead, one foe after the other, without bandages. One-handed weapons go with a shield. Bows and crossbows get nothing for their range. With `gear`, that is what is worn instead of the stage's suit. */
function wins(kind: ItemKind, monster: MonsterKind, count: number, stage: keyof typeof STAGES, lumberjacking: number, gear?: Gear): number {
  const { skill, tactics, strength } = STAGES[stage];
  let { dexterity, armour } = STAGES[stage];
  const weapon = WEAPONS[kind]!;
  const foe = MONSTERS[monster];
  const set = gear && wornSet(gear.worn);
  const { ward = 0, haste = 0 } = set ? kindOfSet(set) : {};
  if (gear) {
    dexterity += (stage === 'High' ? SUITS.plate.dexterity : 0) - dexterityCost(gear.worn);
    armour = gear.worn.reduce((sum, piece) => sum + protectionOf(piece), 0);
    if (foe.undead) armour += (1 - armour) * ward;
  }
  const own = { strength, tactics: tactics * 10, bonus: damageBonus(gear?.weapon ?? { kind }, slainAs(monster), { ...noSkills(), lumberjacking: lumberjacking * 10 }) };
  const blocks = kindOf({ kind }).bothHands ? 0 : blockChance(gear?.shield ?? { kind: 'shield' }, stage === 'New' ? 0 : skill * 10);
  const pace = { own: swingMs(weapon, dexterity, gear?.weapon.material, gear?.weapon.properties) * (1 - haste), foe: swingMs({ seconds: 3 }, foe.dexterity) };
  let won = 0;
  for (let i = 0; i < DUELS; i++) {
    let [health, left, next, struck, foes] = [maxHealth({ strength, dexterity, intelligence: 10 }), foe.health, 0, 0, count];
    while (health > 0 && foes > 0) {
      if (next <= struck) {
        if (Math.random() < hitChance(skill * 10, foe.skill, gear?.weapon.properties)) left -= damageOf(weapon, own, foe.armour, Math.random());
        if (left <= 0) [foes, left] = [foes - 1, foe.health];
        next += pace.own;
      } else {
        for (let one = 0; one < foes; one++) if (Math.random() < hitChance(foe.skill, skill * 10) && Math.random() >= blocks) health -= damageOf(foe, foe, armour, Math.random());
        struck += pace.foe;
      }
    }
    if (health > 0) won++;
  }
  return won / DUELS;
}

test('nobody beats the champion of the altar alone', () => {
  for (const kind of Object.keys(WEAPONS) as ItemKind[]) expect(wins(kind, 'king', 1, 'High', 100), kind).toBe(0);
});

test('no weapon is far behind the others against any creature at any stage', () => {
  const rows = [...(Object.keys(WEAPONS) as ItemKind[]).map((kind) => [kind, 0] as const), ['waraxe', 100] as const];
  const report: Record<string, Record<string, string>> = {};
  for (const stage of Object.keys(STAGES) as (keyof typeof STAGES)[]) {
    for (const [monster, count] of [...(Object.keys(MONSTERS) as MonsterKind[]).map((kind) => [kind, 1] as const), ['wolf', 3] as const]) {
      const shares = rows.map(([kind, lumberjacking]) => {
        const share = wins(kind, monster, count, stage, lumberjacking);
        (report[kindOf({ kind }).one + (lumberjacking ? `, Lumberjacking ${lumberjacking}` : '')] ??= {})[`${stage}, ${count > 1 ? `${count} ` : ''}${monster}`] = `${Math.round(share * 100)}%`;
        return share;
      });
      const behind = (kind: ItemKind) => Math.max(...shares) - shares[rows.findIndex(([other]) => other === kind)]!;
      // An archer can shoot at a bear for longer than here, because it is slower than someone who walks.
      const ranged = MONSTERS[monster].strideMs > WALK_MS ? 0.45 : 0.35;
      for (const [kind] of rows) expect(behind(kind), `${kind}: ${stage}, ${count} ${monster}`).toBeLessThan(WEAPONS[kind]!.range > 1 ? ranged : count > 1 ? 0.25 : 0.2);
    }
  }
  console.table(report);
}, 30_000);

const made = (material: Material, ...kinds: ItemKind[]): Made[] => kinds.map((kind) => ({ kind, material, maker: 'Ann' }));
const plateOf = (material: Material, ...parts: string[]) => made(material, ...parts.map((part) => `plate${part}` as ItemKind));
const plate = (...parts: string[]) => plateOf('steelstone', ...parts);
/** All of it exceptional. What a new character is strong enough for is ringmail; chainmail comes later. */
const SETS_AND_BEST: Record<keyof typeof STAGES, Record<string, Made[]>> = {
  New: { 'Best ordinary': [...made('steelstone', 'ringtunic', 'ringleggings', 'ringsleeves', 'ringgloves'), ...made('thick', 'leathercap', 'studdedgorget')] },
  Middling: {}, High: {},
};
for (const stage of ['Middling', 'High'] as const) {
  SETS_AND_BEST[stage] = {
    'Best ordinary': plate('tunic', 'leggings', 'sleeves', 'helm', 'gloves', 'gorget'),
    'Gravewatch, else plate': [...made('silver', ...kindOfSet('gravewatch').pieces), ...plate('sleeves', 'gloves', 'gorget')],
  };
}
for (const suits of Object.values(SETS_AND_BEST)) suits['Bearskin'] = made('thick', ...kindOfSet('bearskin').pieces);

test('no set is ahead of the best ordinary armour against both the undead and animals', () => {
  const report: Record<string, Record<string, string>> = {};
  for (const [stage, suits] of Object.entries(SETS_AND_BEST) as [keyof typeof STAGES, Record<string, Made[]>][]) {
    const shares = (worn: Made[], name: string) => ([['skeleton', 3], ['knight', 1], ['knight', 2], ['wolf', 3], ['wolf', 5], ['bear', 1], ['bear', 2]] as const).map(([monster, count]) => {
      // Silver is the best against the undead.
      const [weapon] = made(MONSTERS[monster].undead ? 'silver' : 'steelstone', 'sword');
      const share = wins('sword', monster, count, stage, 0, { weapon: weapon!, shield: made('steelstone', 'shield')[0]!, worn });
      (report[`${stage}: ${name}`] ??= {})[`${count} ${monster}`] = `${Math.round(share * 100)}%`;
      return { undead: Boolean(MONSTERS[monster].undead), share };
    });
    const all = Object.fromEntries(Object.entries(suits).map(([name, worn]) => [name, shares(worn, name)]));
    if (stage !== 'High') continue;
    const best = all['Best ordinary']!;
    for (const [name, own] of Object.entries(all)) {
      if (name === 'Best ordinary') continue;
      const ahead = (undead: boolean) => Math.max(...own.map((one, i) => (one.undead === undead ? one.share - best[i]!.share : -1)));
      expect(Math.min(ahead(true), ahead(false)), name).toBeLessThan(0.03); // what chance alone can do
    }
  }
  console.table(report);
});

test('starmetal is the best against everything but the undead, and never by far', () => {
  const report: Record<string, Record<string, string>> = {};
  for (const [stage, monster, count] of [['Middling', 'knight', 1], ['High', 'knight', 2], ['Middling', 'bear', 1], ['High', 'bear', 2]] as const) {
    const share = (metal: Material, rest: Material) => {
      const won = wins('sword', monster, count, stage, 0, { weapon: made(metal, 'sword')[0]!, shield: made(rest, 'shield')[0]!, worn: plateOf(rest, 'tunic', 'leggings', 'sleeves', 'helm', 'gloves', 'gorget') });
      (report[`Sword of ${metal}, rest of ${rest}`] ??= {})[`${stage}, ${count} ${monster}`] = `${Math.round(won * 100)}%`;
      return won;
    };
    const [star, steel, silver] = [share('starmetal', 'starmetal'), share('steelstone', 'steelstone'), share('silver', 'starmetal')];
    expect(star, `${stage}, ${monster}`).toBeGreaterThan(steel - 0.03); // what chance alone can do
    expect(star, `${stage}, ${monster}`).toBeLessThan(steel + 0.15);
    if (MONSTERS[monster].undead) expect(silver, stage).toBeGreaterThan(star);
  }
  console.table(report);
});

test('scaled leather is at least as good as thick, and behind plain plate', () => {
  const report: Record<string, Record<string, string>> = {};
  for (const [monster, count] of [['knight', 2], ['bear', 2]] as const) {
    const share = (name: string, worn: Made[]) => {
      const won = wins('sword', monster, count, 'High', 0, { weapon: made('steelstone', 'sword')[0]!, shield: made('steelstone', 'shield')[0]!, worn });
      (report[name] ??= {})[`${count} ${monster}`] = `${Math.round(won * 100)}%`;
      return won;
    };
    const parts = ['tunic', 'leggings', 'sleeves', 'gloves'];
    // With a gorget of plain leather in it, thick is no Bearskin, whose bonus is worth more than the material.
    const studded = (material: Material) => made(material, 'leathercap', 'leathergorget', ...parts.map((part) => `studded${part}` as ItemKind));
    const [scaled, thick] = [share('Studded, scaled', studded('scaled')), share('Studded, thick', studded('thick'))];
    const plain = share('Plain plate', ['helm', 'gorget', ...parts].map((part) => ({ kind: `plate${part}` as ItemKind })));
    expect(scaled, monster).toBeGreaterThan(thick - 0.03); // what chance alone can do
    expect(scaled, monster).toBeLessThan(plain);
  }
  console.table(report);
});

test('no magic weapon beats the best that a smith makes, except slayers of animals against those', () => {
  const pairs: Properties[] = [{ damage: 5, speed: 5 }, { damage: 5, accuracy: 5 }, { accuracy: 5, speed: 5 }, { undead: 1, damage: 5 }, { undead: 1, speed: 5 }, { animals: 1, damage: 5 }];
  const report: Record<string, Record<string, string>> = {};
  for (const [stage, monster, count] of [['Middling', 'knight', 1], ['High', 'knight', 2], ['Middling', 'bear', 1], ['High', 'bear', 2]] as const) {
    const { undead } = MONSTERS[monster];
    const share = (weapon: Omit<Made, 'kind'>, name: string) => {
      const won = wins('sword', monster, count, stage, 0, { weapon: { kind: 'sword', ...weapon }, shield: made('steelstone', 'shield')[0]!, worn: plate('tunic', 'leggings', 'sleeves', 'helm', 'gloves', 'gorget') });
      (report[name] ??= {})[`${stage}, ${count} ${monster}`] = `${Math.round(won * 100)}%`;
      return won;
    };
    const best = Math.max(...(['steelstone', 'silver'] as const).map((material) => share({ material, maker: 'Ann' }, `Exceptional ${material}`)));
    const steelstone = share({ material: 'steelstone', maker: 'Ann' }, 'Exceptional steelstone');
    for (const properties of pairs) {
      const won = share({ properties }, Object.entries(properties).map(([property, step]) => `${property} ${step}`).join(', '));
      if (properties.animals && !undead) expect(won, `${stage}, ${monster}`).toBeGreaterThan(best);
      else expect(won, JSON.stringify([stage, monster, properties])).toBeLessThan((properties.undead ? best : steelstone) + 0.05); // what chance alone can do
    }
  }
  console.table(report);
});

/** The share of fights won like in `wins`, in plain gear, by someone who uses the move of the weapon whenever that is possible. Without `intelligence`, never. */
function winsWithMoves(kind: ItemKind, monster: MonsterKind, count: number, stage: keyof typeof STAGES, intelligence = 0): number {
  const { skill, tactics, strength, dexterity, armour } = STAGES[stage];
  const weapon = WEAPONS[kind]!;
  const foe = MONSTERS[monster];
  const move = weapon.move!;
  const { rends = 0, stunMs = 0, sure } = kindOfMove(move);
  const own = { strength, tactics: tactics * 10 };
  const blocks = kindOf({ kind }).bothHands ? 0 : blockChance({ kind: 'shield' }, skill * 10);
  const pace = { own: swingMs(weapon, dexterity), foe: swingMs({ seconds: 3 }, foe.dexterity) };
  const blow = () => damageOf(weapon, own, foe.armour, Math.random());
  let won = 0;
  for (let i = 0; i < DUELS; i++) {
    let [health, left, next, ready, mana, since] = [maxHealth({ strength, dexterity, intelligence }), foe.health, 0, 0, intelligence, 0];
    const strikes = Array<number>(count).fill(0);
    let torn: { at: number; damage: number }[] = [];
    const lose = (damage: number) => {
      left -= damage;
      if (left > 0) return;
      strikes.shift();
      [left, torn] = [foe.health, []];
    };
    while (health > 0 && strikes.length > 0) {
      const struck = Math.min(...strikes);
      if (torn[0] && torn[0].at <= Math.min(next, struck)) lose(torn.shift()!.damage);
      else if (next <= struck) {
        mana = Math.min(intelligence, mana + (next - since) / manaMs({ meditation: 0, intelligence }, true));
        since = next;
        const uses = intelligence > 0 && mana >= MOVE_MANA && next >= ready;
        if ((uses && sure) || Math.random() < hitChance(skill * 10, foe.skill)) {
          const damage = uses ? damageOfMove(move, blow(), blow()) : blow();
          if (uses) {
            [mana, ready] = [mana - MOVE_MANA, next + MOVE_REST_MS];
            if (stunMs) strikes[0] = Math.max(strikes[0]!, next + stunMs);
            if (rends) torn = Array.from({ length: REND.times }, (_, n) => ({ at: next + (n + 1) * REND.everyMs, damage: damage * rends / REND.times }));
          }
          lose(damage);
        }
        next += pace.own;
      } else {
        if (Math.random() < hitChance(foe.skill, skill * 10) && Math.random() >= blocks) health -= damageOf(foe, foe, armour, Math.random());
        strikes[strikes.indexOf(struck)] = struck + pace.foe;
      }
    }
    if (health > 0) won++;
  }
  return won / DUELS;
}

test('no special move is far better or worse than the others', () => {
  const report: Record<string, Record<string, string>> = {};
  for (const [stage, monster, count] of [['Middling', 'knight', 1], ['Middling', 'bear', 1], ['High', 'knight', 2], ['High', 'bear', 2]] as const) {
    const gains = (Object.keys(WEAPONS) as ItemKind[]).map((kind) => {
      const [without, some, more] = [0, 10, 25].map((intelligence) => winsWithMoves(kind, monster, count, stage, intelligence)) as [number, number, number];
      (report[kindOf({ kind }).one] ??= {})[`${stage}, ${count} ${monster}`] = [without, some, more].map((share) => `${Math.round(share * 100)}%`).join(' > ');
      return { kind, some: some - without, more: more - without };
    });
    for (const { kind, some, more } of gains) {
      expect(some, `${kind}: ${stage}, ${count} ${monster}, Intelligence 10`).toBeLessThan(0.16);
      expect(more, `${kind}: ${stage}, ${count} ${monster}, Intelligence 25`).toBeLessThan(0.36);
      if (monster === 'bear') expect(more, `${kind}: ${stage}, ${count} ${monster}`).toBeGreaterThan(0.04);
    }
  }
  console.table(report);
});
