/**
 * Copies the purchased art that the game uses into public/placeholder, which Git ignores.
 *
 * Usage: node scripts/copy-art.ts "<folder of the 2D Fantasy tileset>" ["<folder of the projectiles pack>" ["<folder of the cursors>" ["<folder of the animals pack>" ["<.unitypackage of the character creator>" ["<folder of the 2D Fantasy Dungeon pack>" ["<folder of the HD Enemy pack 1>" ["<folder of Top-down Demons>"]]]]]]]
 * Without the second, arrows and spells are drawn in code; without the third, the mouse has the browser's own pointers; without the fourth,
 * animals are plain shapes; without the fifth, so are people; without the sixth, so is the crypt; without the seventh, so are bandits; without the eighth, so are demons. "" stands for one that is left out.
 */
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { copyFigures } from './copy-figures.ts';
import type { TiledTileset } from '../src/shared/world-map.ts';

const [pack, projectiles, cursors, animals, creator, dungeon, enemies, demons] = process.argv.slice(2);
if (!pack) throw new Error('Give the folder that contains "Environment" and "Characters"');
const target = path.join(import.meta.dirname, '../public/placeholder');
await mkdir(path.join(target, 'tiles'), { recursive: true });

const tileset: TiledTileset = JSON.parse(
  await readFile(path.join(import.meta.dirname, '../maps/tiles.tsj'), 'utf8'),
);
const tiles = tileset.tiles.map(({ image }) => image).filter((image) => image.includes('/placeholder/tiles/'));
for (const image of tiles) {
  const name = path.basename(image);
  await copyFile(path.join(pack, 'Environment', name), path.join(target, 'tiles', name));
}
/** The folder of each flame. Every other picture is enough. */
const FLAMES = { torch: 'Torch 1', campfire: 'Fire2' };
await mkdir(path.join(target, 'flames'), { recursive: true });
for (const [name, folder] of Object.entries(FLAMES)) {
  for (let i = 0; i < 8; i++) {
    await copyFile(path.join(pack, 'Animations/Props', folder, `${String(i * 4 + 1).padStart(4, '0')}.png`), path.join(target, 'flames', `${name}-${i}.png`));
  }
}
/** The folder of each way to go to pieces. Every other picture is enough. */
const WRECKS = {
  tree: 'Destructible tiles/Tree Green Explosion', autumn: 'Destructible tiles/Tree Yellow Explosion',
  rock: 'Destructible tiles/stone explosion large', barrel: 'Props/Barrel 1', crate: 'Destructible tiles/wood explosion large',
  pot: 'Destructible tiles/Clay explosion', hay: 'Destructible tiles/straw explosion', wall: 'Destructible tiles/Wall wood+stone explosion',
  logs: 'Destructible tiles/Wall Wood explotion Large', roof: 'Destructible tiles/Wood roof explosion',
};
await mkdir(path.join(target, 'wrecks'), { recursive: true });
for (const [name, folder] of Object.entries(WRECKS)) {
  for (let i = 0; i < 8; i++) {
    await copyFile(path.join(pack, 'Animations', folder, `${String(i * 4 + 3).padStart(4, '0')}.png`), path.join(target, 'wrecks', `${name}-${i}.png`));
  }
}
const SHEETS = {
  skeleton: ['Enemy 1', 'Idle', 'Walk', 'Attack1', 'Die'],
  alchemist: ['Enemy 2', 'Idle', 'Walk', 'Attack1', 'Die'],
  knight: ['Enemy 3', 'Idle', 'Walk', 'Attack1', 'Die'],
  shopkeeper: ['NPC1', 'Idle'],
  healer: ['NPC2', 'Idle'],
  banker: ['NPC3', 'Idle'],
};
for (const [who, [folder, ...sheets]] of Object.entries(SHEETS)) {
  await mkdir(path.join(target, who), { recursive: true });
  for (const sheet of sheets) {
    await copyFile(path.join(pack, 'Characters', folder!, `${sheet}.png`), path.join(target, who, `${sheet}.png`));
  }
}
/** The folder of what flies with each spell. */
const SPELLS = { firedart: 'Arrows/FireArrow', chill: 'Spells/IceSpell', fireball: 'Spells/FireSpell' };
if (projectiles) {
  await copyFile(path.join(projectiles, 'Arrows/Arrow/0021.png'), path.join(target, 'arrow.png'));
  await mkdir(path.join(target, 'spells'), { recursive: true });
  for (const [spell, folder] of Object.entries(SPELLS)) await copyFile(path.join(projectiles, folder, '0021.png'), path.join(target, 'spells', `${spell}.png`));
}
/** What the game calls each pointer, and its picture. */
const CURSORS = {
  arrow: 'cursor_7', point: 'pointer_armor_generic_1', bones: 'pointer_hand_monster_5',
  grab: 'body_gesture_threequarter_right_glove_1', hold: 'armor_gesture_3', look: 'tool_magnifier_1', heavy: 'ui_no',
  attack: 'weapon_sword_2', shoot: 'weapon_crossbow_1', aim: 'ui_reticle_red_simple_4',
  mine: 'tool_pickaxe_1', chop: 'tool_axe_1', smelt: 'magic_flame_4', heal: 'body_gesture_open_palm_1', cast: 'magic_wand_1',
  smith: 'tool_hammer_2', shop: 'economy_coin_pouch_2', trade: 'economy_scales_1',
};
if (cursors) {
  await mkdir(path.join(target, 'cursors'), { recursive: true });
  for (const [name, file] of Object.entries(CURSORS)) {
    await copyFile(path.join(cursors, 'Content', `${file}.png`), path.join(target, 'cursors', `${name}.png`));
  }
}
/**
 * The folder and sheets of each animal. Boars and wolves only run: the pack has no walking wolf, and its walking boar always faces
 * right. So does the dying deer, the chicken vanishes in a cloud and the dead sheep seems to stand, so those three get a picture without a shadow to lay down.
 */
const ANIMALS = {
  chicken: ['Chicken', 'Idle', 'Walk', 'Run', 'Lying'],
  sheep: ['Sheep', 'Idle', 'Walk', 'Run', 'Lying'],
  cow: ['Cow', 'Idle', 'Walk', 'Run', 'Die'],
  deer: ['Stag', 'Idle', 'Walk', 'Run', 'Lying'],
  boar: ['Boar', 'Idle', 'Run', 'Attack1', 'Die'],
  dog: ['Shepherd Dog', 'Idle', 'Walk', 'Run', 'Attack1', 'Die'],
  wolf: ['Grey Wolf', 'Idle', 'Run', 'Attack1', 'Die'],
  bear: ['Grizzly', 'Idle', 'Walk', 'Attack1', 'Die'],
};
if (animals) {
  for (const [who, [folder, ...sheets]] of Object.entries(ANIMALS)) {
    await mkdir(path.join(target, who), { recursive: true });
    for (const sheet of sheets) {
      const file = sheet === 'Lying' ? ['Shadowless', folder!, 'Idle_Shadowless.png'] : ['With shadow', folder!, `${sheet}.png`];
      await copyFile(path.join(animals, 'Spritesheets', ...file), path.join(target, who, `${sheet}.png`));
    }
  }
}
/** The folder of each bandit. */
const BANDITS = { bandit: '8Brawler', cutthroat: '4Assassin', chief: '1Hammer' };
if (enemies) {
  for (const [who, folder] of Object.entries(BANDITS)) {
    await mkdir(path.join(target, who), { recursive: true });
    for (const sheet of ['Idle', 'Walk', 'Run', 'Attack1', 'Die']) {
      await copyFile(path.join(enemies, 'Spritesheets/With shadow', folder, `${sheet}.png`), path.join(target, who, `${sheet}.png`));
    }
  }
}
/** The folder of each demon. */
const DEMONS = { imp: 'Imp 5', demonspawn: 'Demon Spawn 4', winged: 'Demon Beast 4', demonlord: 'Demon Elite 3' };
if (demons) {
  for (const [who, folder] of Object.entries(DEMONS)) {
    await mkdir(path.join(target, who), { recursive: true });
    for (const [sheet, name] of Object.entries({ Idle: 'Idle', Walk: 'Walk', Run: 'Run', Attack1: 'Attack 1', Die: 'Die 1' })) {
      await copyFile(path.join(demons, 'Combined', folder, `${name}.png`), path.join(target, who, `${sheet}.png`));
    }
  }
}
if (dungeon) {
  await mkdir(path.join(target, 'dungeon'), { recursive: true });
  const folder = path.join(dungeon, 'Environment');
  const files = new Map((await readdir(folder, { recursive: true })).map((file) => [path.basename(file), file]));
  for (const { image } of tileset.tiles.filter((tile) => tile.image.includes('/placeholder/dungeon/'))) {
    const name = path.basename(image);
    await copyFile(path.join(folder, files.get(name)!), path.join(target, 'dungeon', name));
  }
}
if (creator) await copyFigures(creator, path.join(target, 'player'));
console.log(`Copied ${tiles.length} tiles and the sheets of ${Object.keys(SHEETS).join(', ')}`);
