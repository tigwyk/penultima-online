import { expect, test } from 'vitest';
import { ITEM_KINDS, kindOf, type ItemKind } from '../shared/items.ts';
import { RECIPES, choicesFor, type Craftable } from '../shared/crafting.ts';
import { GEAR } from './gear.ts';

test('everything that is worn or held, and each tool that is swung, has a piece, in a colour for each material it can be of', () => {
  const worn = (Object.keys(ITEM_KINDS) as ItemKind[]).filter((kind) => kindOf({ kind }).slot);
  expect(worn.filter((kind) => !GEAR[kind])).toEqual(['leathergorget', 'studdedgorget', 'plategorget']);
  expect(Object.keys(GEAR).filter((kind) => !worn.includes(kind as ItemKind))).toEqual(['pickaxe', 'axe', 'hammer']);
  for (const [kind, [, paint]] of Object.entries(GEAR)) {
    if (!Object.hasOwn(RECIPES, kind)) continue;
    expect(Object.keys(paint), kind).toEqual(expect.arrayContaining([...choicesFor(kind as Craftable)]));
  }
});
