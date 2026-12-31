import type { ItemKind } from '../shared/items.ts';
import type { Material } from '../shared/materials.ts';
import type { SetKind } from '../shared/sets.ts';

/** The colours of a kind of thing. The pieces are grey and multiplied by these. */
type Paint = { plain: number } & Partial<Record<Material, number>>;

const METALS = { copper: 0xf0a070, silver: 0xffffff, steelstone: 0x86a8dc, starmetal: 0xb48cf0 };
const IRON: Paint = { plain: 0xdce0ea, ...METALS };
const RINGS: Paint = { plain: 0xc4c6cc, ...METALS };
const CHAIN: Paint = { plain: 0xaab2c4, ...METALS };
const WOOD: Paint = { plain: 0xb07a48, oak: 0xb8903c, ash: 0xf4e6c0, yew: 0xd8683c };
const LEATHER: Paint = { plain: 0xb87c4c, thick: 0x7c6454, scaled: 0x7a3a2c };
const STUDDED: Paint = { plain: 0x80563a, thick: 0x5c4a40, scaled: 0x5e2a22 };

/** The colour of the pieces of a set while all of it is worn. [default] */
export const SET_COLOURS: Record<SetKind, number> = { gravewatch: 0x9ce8b4, bearskin: 0xa04830 };

/** The piece of the character creator for everything that is worn, held or swung at work. It has none for gorgets and small tools. [default] */
export const GEAR: Partial<Record<ItemKind, [piece: string, paint: Paint]>> = {
  dagger: ['Melee1', IRON], sword: ['Melee5', IRON], rapier: ['Melee8', IRON], katana: ['Melee6', IRON], spear: ['Melee25', IRON],
  waraxe: ['Melee14', IRON], mace: ['Melee12', IRON], warhammer: ['Melee11', IRON],
  staff: ['Melee24', WOOD], bow: ['Ranged7', WOOD], crossbow: ['Ranged5', WOOD],
  pickaxe: ['Melee18', IRON], axe: ['Melee17', IRON], hammer: ['Melee10', IRON],
  buckler: ['Shield1', IRON], shield: ['Shield5', IRON], heater: ['Shield3', IRON], woodenshield: ['Shield7', WOOD],
  leathercap: ['Head16', LEATHER], leathertunic: ['Chest4', LEATHER], leatherleggings: ['Legs6', LEATHER],
  leathersleeves: ['Hands3', LEATHER], leathergloves: ['Hands1', LEATHER],
  studdedtunic: ['Chest17', STUDDED], studdedleggings: ['Legs5', STUDDED], studdedsleeves: ['Hands3', STUDDED], studdedgloves: ['Hands1', STUDDED],
  ringtunic: ['Chest16', RINGS], ringleggings: ['Legs6', RINGS], ringsleeves: ['Hands3', RINGS], ringgloves: ['Hands1', RINGS],
  chaincoif: ['Head22', CHAIN], chaintunic: ['Chest15', CHAIN], chainleggings: ['Legs4', CHAIN],
  platehelm: ['Head13', IRON], platetunic: ['Chest5', IRON], plateleggings: ['Legs7', IRON], platesleeves: ['Hands3', IRON], plategloves: ['Hands4', IRON],
};
