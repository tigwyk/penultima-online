/** How often each weapon beats each creature. The numbers are for the balance, so they are printed. */
import { expect, test } from 'vitest';
import { SUITS, dexterityCost } from './armour.ts';
import { WEAPONS, blockChance, damageBonus, damageOf, hitChance, protectionOf, swingMs, type Made } from './combat.ts';
import { kindOf, type ItemKind } from './items.ts';
import type { Material } from './materials.ts';
import { MONSTERS, type MonsterKind } from './monsters.ts';
import { kindOfSet, wornSet } from './sets.ts';
import { maxHealth, noSkills } from './skills.ts';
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
  const own = { strength, tactics: tactics * 10, bonus: damageBonus(gear?.weapon ?? { kind }, foe.undead, { ...noSkills(), lumberjacking: lumberjacking * 10 }) };
  const blocks = kindOf({ kind }).bothHands ? 0 : blockChance(gear?.shield ?? { kind: 'shield' }, stage === 'New' ? 0 : skill * 10);
  const pace = { own: swingMs(weapon, dexterity, gear?.weapon.material) * (1 - haste), foe: swingMs({ seconds: 3 }, foe.dexterity) };
  let won = 0;
  for (let i = 0; i < DUELS; i++) {
    let [health, left, next, struck, foes] = [maxHealth({ strength, dexterity, intelligence: 10 }), foe.health, 0, 0, count];
    while (health > 0 && foes > 0) {
      if (next <= struck) {
        if (Math.random() < hitChance(skill * 10, foe.skill)) left -= damageOf(weapon, own, foe.armour, Math.random());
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
});

const made = (material: Material, ...kinds: ItemKind[]): Made[] => kinds.map((kind) => ({ kind, material, maker: 'Ann' }));
const plate = (...parts: string[]) => made('steelstone', ...parts.map((part) => `plate${part}` as ItemKind));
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
