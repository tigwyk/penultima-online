import Phaser from 'phaser';
import { WEAPONS } from '../shared/combat.ts';
import { CONTRACT, isCraftable, makesOf, recipeOf, recycled } from '../shared/crafting.ts';
import { BANK_ITEMS, ITEM_KINDS, countLabel, itemLabel, kindOf, nameOf, type ItemKind, type ItemView, type Place, type Worn } from '../shared/items.ts';
import { CAST_MS, canCast } from '../shared/fishing.ts';
import { canWorkOn, type Workplace } from '../shared/gathering.ts';
import { LOOKS, looksFrom, type Looks } from '../shared/looks.ts';
import { WAVES, braziersOf, type AltarState } from '../shared/altar.ts';
import { CRIME_MS, MURDERS, isLawless, type Crime } from '../shared/lawless.ts';
import { propertyLines } from '../shared/properties.ts';
import { rankOf } from '../shared/materials.ts';
import { DRINK_MS } from '../shared/potions.ts';
import { MONSTERS, kindOfMonster, strideOf, type MonsterKind } from '../shared/monsters.ts';
import { ORDER_FROM } from '../shared/orders.ts';
import type { ClientMessage, HealingEnd, Herd, Hindrance, Refusal, ServerMessage, TradeEnd } from '../shared/protocol.ts';
import { SHOP_REACH } from '../shared/shop.ts';
import { MOVES, MOVE_MANA, MOVE_SKILL } from '../shared/moves.ts';
import { SPELL_RANGE, SPELLS, isForPeople, kindOfSpell } from '../shared/spells.ts';
import { ATTRIBUTES, LESSON_MOST, SKILLS, type Attribute, type Sheet as Abilities } from '../shared/skills.ts';
import { bonusOf, kindOfSet, wornSet } from '../shared/sets.ts';
import {
  TILE_HEIGHT, TILE_WIDTH, directionToward, screenToTile, tileToScreen, type Direction, type Point,
} from '../shared/tiles.ts';
import type { FirstStep } from '../shared/templates.ts';
import { newsOf, victoryOf } from './guild-window.ts';
import { MOST_MEMBERS, MOST_OFFICERS, MOST_WARS } from '../shared/guilds.ts';
import { dateOf } from './house-windows.ts';
import { Land, MAX_FRIENDS, MOST_WEEKS, NEGLECT_MS, VENDOR_ITEMS, distanceToHouse, doorstepOf, isAtHouse, isOpenTo, landFor, mayUse, signOf, whyNotBuild, type HouseView, type Site, type Vendor } from '../shared/houses.ts';
import { contains, sightOf, tilesIn, type WorldMap } from '../shared/world-map.ts';
import { VIEW_RANGE, canReach, canStep, distance, hasLine, stepDuration, type Terrain } from '../shared/world.ts';
import { ABOVE_ALL, Mist, addFire, createAtmosphere, loadFlames } from './atmosphere.ts';
import { Fishing, HAULS, spotNear } from './fishing.ts';
import { Bursts, type Struck } from './bursts.ts';
import type { Chat } from './chat.ts';
import type { Connection } from './connection.ts';
import { BODY, FRAMES_PER_ROW, PEOPLE, PIECES, PersonSprite, cssOf, cutPieces, drawPerson, type Places } from './figures.ts';
import { GhostPanel, way } from './ghost-panel.ts';
import { HealthBars } from './health.ts';
import { Tracks } from './tracks.ts';
import { Inventory, type Person, type Resident } from './inventory.ts';
import { ART_SIZE, drawItem, EDGE, EDGED_SIZE } from './item-art.ts';
import { ItemWindow } from './item-window.ts';
import { Magic, loadSpells } from './magic.ts';
import { ART_SCALE, MapView } from './map-view.ts';
import { placeAt, type MusicControls } from './music.ts';
import { blowOf, speakerOf, strokeOf, type Sound, type SoundControls } from './sounds.ts';
import { createWrecks, loadWrecks } from './wrecks.ts';
import { buildAtlas, loadTiles } from './tile-atlas.ts';
import { Follower, Walker, type Step } from './walker.ts';
import { Sky, Witness } from './weather.ts';

/** Measured in the pictures, whose frames are `frame` wide and high. */
interface Figure {
  frame: number;
  /** Where its feet meet the ground inside a frame. */
  feet: Point;
  /** How far it reaches up from its feet, and to both sides. */
  up: number;
  side: number;
  /** Instead of the size of its pictures. */
  scale?: number;
  tint?: number;
}
const PERSON: Figure = { frame: 128, feet: { x: 64, y: 83 }, up: 48, side: 14 };
/** Small ones reach a little further than they look, so that they can be clicked. */
const ANIMALS: Partial<Record<Look, Figure>> = {
  chicken: { frame: 64, feet: { x: 32, y: 41 }, up: 14, side: 11 },
  sheep: { frame: 64, feet: { x: 32, y: 41 }, up: 18, side: 14 },
  cow: { frame: 74, feet: { x: 37, y: 48 }, up: 24, side: 21 },
  deer: { frame: 96, feet: { x: 48, y: 60 }, up: 34, side: 20 },
  boar: { frame: 84, feet: { x: 42, y: 54 }, up: 20, side: 17 },
  dog: { frame: 64, feet: { x: 32, y: 41 }, up: 16, side: 14 },
  wolf: { frame: 64, feet: { x: 32, y: 41 }, up: 20, side: 18 },
  bear: { frame: 96, feet: { x: 48, y: 65 }, up: 32, side: 26 },
  drake: { frame: 176, feet: { x: 88, y: 122 }, up: 66, side: 40 },
};
/** In the pictures of the skeleton alchemist. */
const LICH: Figure = { ...PERSON, up: 64, side: 19, scale: 1.35, tint: 0x66ccff };
/** In those of the skeleton knight. */
const KING: Figure = { ...PERSON, up: 72, side: 22, scale: 1.55, tint: 0xffa070 };
/** Their clothes are blue in the pictures, like a uniform. */
const BANDITS: Partial<Record<Look, Figure>> = {
  bandit: { frame: 192, feet: { x: 96, y: 126 }, up: 54, side: 20, scale: 0.85, tint: 0xd8c8a8 },
  cutthroat: { ...PERSON, up: 42, side: 15, tint: 0xd8b080 },
  chief: { frame: 128, feet: { x: 64, y: 91 }, up: 60, side: 17, tint: 0xe0c090 },
};
const DEMONS: Partial<Record<Look, Figure>> = {
  imp: { ...PERSON, up: 34, side: 13 },
  demonspawn: { ...PERSON, feet: { x: 64, y: 85 }, up: 56, side: 18 },
  winged: { ...PERSON, up: 62, side: 22 },
  demonlord: { ...PERSON, up: 62, side: 22 },
};
const figureOf = (look: Look): Figure => ANIMALS[look] ?? BANDITS[look] ?? DEMONS[look] ?? (look === 'lich' ? LICH : look === 'king' ? KING : PERSON);
/** The files of each figure; for players, the sheets of every piece. What one lacks, it shows as walking or striking. One without a death tips over and stays lying. */
const SHEETS = {
  player: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', shoot: 'Attack3', die: 'Die' },
  skeleton: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', die: 'Die' },
  alchemist: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', die: 'Die' },
  knight: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', die: 'Die' },
  lich: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', die: 'Die' },
  king: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', die: 'Die' },
  bandit: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  cutthroat: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  chief: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  imp: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  demonspawn: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  winged: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  demonlord: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  chicken: { idle: 'Idle', walk: 'Walk', run: 'Run', lie: 'Lying' },
  sheep: { idle: 'Idle', walk: 'Walk', run: 'Run', lie: 'Lying' },
  cow: { idle: 'Idle', walk: 'Walk', run: 'Run', die: 'Die' },
  deer: { idle: 'Idle', walk: 'Walk', run: 'Run', lie: 'Lying' },
  boar: { idle: 'Idle', walk: 'Run', strike: 'Attack1', die: 'Die' },
  dog: { idle: 'Idle', walk: 'Walk', run: 'Run', strike: 'Attack1', die: 'Die' },
  wolf: { idle: 'Idle', walk: 'Run', strike: 'Attack1', die: 'Die' },
  bear: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', die: 'Die' },
  drake: { idle: 'Idle', walk: 'Walk', strike: 'Attack1', shoot: 'Breath', die: 'Die' },
  shopkeeper: { idle: 'Idle' },
  healer: { idle: 'Idle' },
  banker: { idle: 'Idle' },
} as const;
type Look = keyof typeof SHEETS;
type Sheet = 'idle' | 'walk' | 'run' | 'strike' | 'shoot' | 'die' | 'lie';
/** Working is striking again and again. */
type Action = Sheet | 'work';
const FRAME_RATES: Record<Action, number> = { idle: 8, walk: 19, run: 25, work: 9, strike: 14, shoot: 16, die: 15, lie: 1 };
/** An animal strikes with its whole body, in more frames. */
const LUNGE = { rate: 24, frames: [2, 14] } as const;
/** The drake breathes for as long as the server says it draws breath, up to the frame in which `scripts/draw-drake.ts` lets the fire out. */
const BREATH_RATE = 11_000 / MONSTERS.drake.breath.drawMs;
/** How far above its feet its mouth is, compared with those who throw fire by hand. */
const MOUTH = 30;
const TIP_MS = 350;
/** The frames that follow in these sheets have a slash or ring drawn in. */
const FRAMES: Partial<Record<Action, [first: number, last: number]>> = { work: [0, 6], strike: [0, 6], shoot: [1, 8] };
/** From here on the slash or ring is gone again, and the figure recovers from its blow. */
const RECOVERY = { strike: 13, shoot: 14 } as const;
const UNDEAD_RECOVERY = 10;
const WORK_PAUSE_MS = 220;
/** The frame of working, counted from 1, in which the tool lands. */
const HIT_FRAME = 6;
const ARROW_MS = 180;
const STROKES: Record<Struck, Sound> = { rock: 'mine', tree: 'chop', anvil: 'anvil', workbench: 'workbench', forge: 'forge' };
/** How far from its corpse a figure may still be drawn when it dies, in pixels of the world. */
const FALL_RANGE = 140;
/** The part of the arrow's picture with the arrow, its point to the right, and the streak behind it. */
const ARROW_CUT = { x: 256, y: 3, width: 60, height: 14 };
/** Someone without a bow is told from here on that a target is far away. */
const FAR = WEAPONS.bow!.range;
/** The first blow after this long is told in words, also for those who do not see the numbers. */
const CALM_MS = 10_000;
/** The breath of the drake is told in words no more often than this. */
const WARN_MS = 60_000;
/** The flames at the altar while it rests. */
const RESTING = 0x6aa8ff;
/** The server may still send whoever steps over the border back. */
const CROSS_MS = 700;
/** Whoever runs against the border as a criminal is told no more often than this. */
const BARRED_MS = 5_000;
/** Below this share of its health a character is badly hurt. */
const LOW_HEALTH = 1 / 3;
const TARGET_TINT = 0xff9a8a;
const POISON_TINT = 0x9be070;
/** Also brightens, or brown fur would only get darker. */
const GOLDEN_TINT = 0xffe050, GOLDEN_GLOW = 0x504400;
const gild = (image: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite) =>
  image.setTint(GOLDEN_TINT).setTint2(GOLDEN_GLOW).setTintMode(Phaser.TintModes.MULTIPLY_ADD);
const GHOST_ALPHA = 0.55;
/** A longer gap between frames, as in a hidden tab, does not count as walking time. */
const MAX_FRAME_MS = 250;
/** Characters are drawn about 43 pixels tall, which is small on a modern screen. */
const ZOOM = 2;
/** Where words appear above a character's feet, just over the head. */
const HEAD_HEIGHT = PERSON.up;
const FORESTER: Looks = {
  skin: 'tan', hair: 'shoulder', hairColour: 'grey', beard: 'full', top: 'coat', topDye: 'green', legs: 'trousers', legsDye: 'brown',
};
const HERMIT: Looks = {
  skin: 'fair', hair: 'long', hairColour: 'white', beard: 'full', top: 'robe', topDye: 'brown', legs: 'trousers', legsDye: 'brown',
};
const GUARD: Worn = (['platehelm', 'platetunic', 'plateleggings', 'platesleeves', 'plategloves', 'spear'] as const).map((kind) => ({ kind }));
const HERDS: Record<Herd, (where: string) => string> = {
  plenty: (where) => `The woods, ${where}, are full of deer.`,
  scarce: (where) => `Deer are getting scarce in the woods, ${where}. Too many hunters.`,
  gone: (where) => `The deer are nearly gone from the woods, ${where}. Leave them be, and they will come back.`,
};
/** The same while the wolves of that wood are hungry. */
const HUNGRY: typeof HERDS = {
  ...HERDS,
  scarce: (where) => `The deer are coming back to the woods, ${where}, but the wolves are still hungry.`,
  gone: (where) => `The deer are nearly gone from the woods, ${where}, and the wolves are hungry. They roam where the deer were. Leave the deer be, or thin the wolves.`,
};
const WOLVES: Record<(ServerMessage & { type: 'wolves' })['are'], string> = {
  hungry: 'There are hardly any deer left here. The wolves are hungry, and roam where the deer were.',
  calm: 'The wolves are no longer hungry, and go back to where they live.',
  near: 'Wolves howl close by. They sound hungry.',
};
const REFUSALS: Record<Refusal, string> = {
  gone: 'That is no longer there.',
  far: 'That is too far away.',
  full: 'There is no room for that.',
  bankFull: `There is no room for that. Your bank box holds ${BANK_ITEMS} items, counting what is inside bags.`,
  busy: 'You are moving things too fast.',
  inside: 'A bag cannot go inside itself.',
  deep: 'There are too many bags inside each other already.',
  worn: 'You must take off what you wear or hold there first.',
  unwearable: 'You cannot wear that.',
  weak: 'You are not strong enough to wear that. Point at it to see what it needs.',
  poor: 'You do not have enough gold in your backpack.',
  unwanted: 'The shopkeeper does not want that.',
  untaught: `The shopkeeper only teaches what you do not know yet, up to ${LESSON_MOST / 10}.`,
  unwilling: 'That skill is not set to rise. Change its mark in the Skills window first.',
  capped: 'Your skills add up to the limit. Set enough of another to fall in the Skills window first.',
  locked: 'That is offered in your trade. Take it back first.',
  trading: 'One of you is already trading.',
  restarting: 'The world is about to restart, so no new trade can begin.',
  absent: 'That player is not here any more.',
  soon: 'You just asked someone. Wait a moment.',
  over: 'That trade is over.',
  takeoff: 'Take it off first.',
  crowded: 'The other player has no room for all that. Nothing changed hands.',
  peaceful: 'You can only harm other players in the Lawless Lands, and only while you both are there.',
  criminal: 'As a criminal you cannot leave the Lawless Lands.',
  murderer: 'The healer does not serve murderers. The hermit at Old Varrow does.',
  stunned: 'You are stunned and cannot cast for a moment.',
  weary: 'You just tried that.',
  fighting: 'You cannot hide so soon after a fight.',
  watched: 'You cannot hide while a monster that is after you sees you.',
  engaged: 'You cannot hide while you trade, or while a bandage is being applied.',
  strangeHouse: 'You can only hide in your own house or that of a friend.',
  claimed: 'That is for whoever fought hardest.',
  owned: 'Only the one who died can open that.',
  fixed: 'A corpse stays where it is, and nothing can be put into it.',
  dead: 'The dead cannot do that.',
  ghost: 'You are dead. A ghost can only walk. Find the healer.',
  bandage: 'You have no bandages in your backpack.',
  healthy: 'That is of no use there: nothing hurts.',
  healing: 'You are already applying a bandage.',
  tended: 'Someone else is already applying a bandage there.',
  unskilled: 'Only a healer with at least 80 Healing can help the dead.',
  housed: 'You already have a house. Take it down before you build another.',
  homeless: 'You have no house.',
  materials: 'You do not have the logs and iron ingots for it in your backpack.',
  outside: 'You can only do that inside your own house.',
  secured: 'That is fixed in place. The owner of the house must release it first.',
  forbidden: 'The owner of this house does not let you use that.',
  houseFull: 'Your house holds no more fixed things, counting what is inside bags.',
  paidAhead: `Upkeep can be paid for ${MOST_WEEKS} weeks ahead at most.`,
  friendsFull: `You can name ${MAX_FRIENDS} friends at most.`,
  vendorsFull: 'Your house has no room for another vendor.',
  occupied: 'A vendor stands here already. Go to another tile.',
  stocked: 'It still has goods or gold. Take them back first.',
  vendors: 'Vendors still stand in your house. Send them away first.',
  filled: 'Take everything out of the bag first.',
  vendorFull: `A vendor holds ${VENDOR_ITEMS} things at most.`,
  sold: 'That is no longer for sale. You bought nothing.',
  repriced: 'The price has just changed. You bought nothing. Look at the new price first.',
  idle: 'This vendor does not sell at the moment, because its fee is not paid.',
  spellbook: 'You have no spellbook in your backpack.',
  noHerbs: 'You do not have the herbs for that spell in your backpack.',
  mana: 'You do not have enough mana. It returns with time.',
  unlearned: 'You do not know enough Magery for that spell.',
  casting: 'You are already casting a spell.',
  unseen: `A spell cannot reach that from here. Come within ${SPELL_RANGE} steps, with nothing in between.`,
  inhuman: 'That spell is only for people.',
  lifeless: 'No spell brings back the dead. Find the healer.',
  novice: `Only someone with at least ${CONTRACT.from / 10} points in a craft can write contracts for it.`,
  cloth: 'You have no cloth in your backpack to write on.',
  empty: 'That chest is empty. It fills again with time.',
  padlocked: 'That chest is locked. Double-click a lockpick, then the chest.',
  hunted: 'Something is after you. Shake it off or kill it before you open that.',
  unpoisoned: 'There is no poison to cure there.',
  immune: 'Poison does nothing to that.',
  useless: 'That would do nothing for you now, so you keep it.',
  sated: 'You cannot drink again so soon.',
  blunt: 'Poison only goes on a dagger or rapier.',
  coated: 'There is as much poison on it as it can hold.',
  moveless: 'Take a weapon in hand first. Each has a special move.',
  untrained: `The special move of your weapon takes ${MOVE_SKILL / 10} points in its skill. Its details name both.`,
  resting: 'You need a moment before the next special move.',
  steadfast: 'Nothing stuns that one. You struck an ordinary blow, and it cost no mana.',
  standing: 'Someone stands there. Step aside first.',
  furnished: 'Furniture or a vendor stands there already.',
  blocking: 'That would block the door or cut off a part of the house.',
  loose: 'It only holds things while it is fixed in a house.',
  laden: 'It is too heavy with things in it. Take everything out first.',
  crateFull: 'It holds no more, counting what is inside bags.',
  apart: 'Both of you must stand at the house to hand it over.',
  oneHouse: 'You already have a house, so you cannot take another one.',
  noOrder: 'The shopkeeper has no order for you yet.',
  unready: `The shopkeeper only gives you orders for a craft that you know at ${ORDER_FROM / 10} or better.`,
  unasked: 'You have nothing in your backpack that this order asks for. It must be new and without magic.',
  rented: 'Someone rents a spot in your house. Give notice first, and wait until it has passed.',
  private: 'Only a house that is open to everyone can offer spots.',
  indoors: 'Go inside first, and stand where your vendor should be.',
  ownSpot: 'That is your own house.',
  oneSpot: 'You already rent a spot for a vendor.',
  noSpot: 'No spot is free to rent there.',
  newRent: 'The rent has just changed. Look at the new one first.',
  distant: 'That is too far from you. Go closer to where the house should stand.',
  grass: 'A house needs open grass: no trees, rocks, paths, water or other houses under it.',
  narrow: 'Something is right next to it. A house needs one free tile all around.',
  town: 'That is too close to the town.',
  danger: 'Monsters or wild beasts live too close to it.',
  herbs: 'Houses already cover as much as they may of the land where herbs grow here.',
  pasture: 'Houses already cover as much as they may of the land where these animals live.',
  people: 'Someone stands too close. Nobody, not even you, may be within two tiles of it.',
  things: 'Something lies on the ground there.',
  guilded: 'You are in a guild already. Leave it first.',
  guildless: 'You are in no guild.',
  rank: 'Your rank in the guild does not let you do that.',
  belongs: 'That player is in a guild already.',
  guildFull: `A guild has ${MOST_MEMBERS} members at most.`,
  officersFull: `A guild has ${MOST_OFFICERS} officers at most.`,
  uninvited: 'That invitation no longer holds.',
  reservedName: 'That name or sign is not allowed. Choose another.',
  nameTaken: 'Another guild has that name already. You paid nothing.',
  signTaken: 'Another guild has that sign already. You paid nothing.',
  leaving: 'That fighter is already leaving the guild.',
  unknownGuild: 'There is no guild with that name or sign.',
  ownGuild: 'That is your own guild.',
  atWar: 'There is already a war or a challenge between your guilds.',
  warsFull: `Your guild has ${MOST_WARS} wars already, counting its own challenges.`,
  theirWarsFull: `The other guild has ${MOST_WARS} wars already.`,
  outsider: 'They fight in a war of guilds. For a moment only fighters of their own guild can heal them.',
  truce: 'In town and in houses there is no war. You both must be outside.',
};
const HINDRANCES: Record<Hindrance, string> = {
  tool: 'You no longer have what you were using.',
  needed: 'You are missing a tool.',
  target: 'That does not work there.',
  far: 'That is too far away. Stand next to it.',
  empty: 'There is nothing left here for now. Try somewhere else; it grows back.',
  heavy: 'You are carrying too much to go on. Drop something first.',
  materials: 'There is not enough material left in your backpack.',
  skill: 'You are not skilled enough for that.',
  unrepairable: 'That cannot be repaired here.',
  spent: 'That is too worn to be repaired again.',
  whole: 'That is not worn enough to need a repair.',
  unrecyclable: 'That cannot be recycled.',
  takeoff: 'Take it off first.',
  locked: 'That is offered in your trade. Take it back first.',
  craft: 'That contract is for another craft.',
  beyond: 'Whoever wrote that contract was not skilled enough for this.',
  nospot: 'Nothing bites there. Look for ripples on the water.',
  nolock: 'A lockpick only works on a practice lock or a locked chest.',
  emptied: 'That chest is empty now. It fills again with time.',
  hunted: 'Something is after you. Shake it off or kill it before you open that.',
  tooHard: 'That lock is beyond you. Practise Lockpicking first.',
  hurt: 'You were hit and let go of the lock.',
  paper: 'You have no more paper. The shopkeeper sells it.',
  sheet: 'You can only draw on paper or over a map that someone drew.',
  underground: 'You see too little of the land from here to draw a map.',
  unreadable: 'You cannot make sense of this map yet. Practise Cartography by drawing maps first.',
  dugUp: 'What this map leads to is out of the ground already.',
  opened: 'That chest is not there any more.',
  digger: 'Whoever dug this chest up must be alive and near it.',
  mapless: 'Whoever dug this chest up must have the map with them, and not in a trade.',
};
const TRADE_ENDS: Record<TradeEnd, string> = {
  done: 'The trade is done.',
  declined: 'The answer is no. There is no trade.',
  cancelled: 'The trade was cancelled. Nothing changed hands.',
  far: 'You are too far apart. The trade was cancelled.',
  left: 'The other player left. The trade was cancelled.',
  died: 'One of you died. The trade was cancelled.',
};
const HEALING_ENDS: Record<HealingEnd, string> = {
  hurt: 'You were hit and dropped the bandage.',
  far: 'You are too far apart. The bandage is lost.',
  declined: 'The ghost does not want to return.',
  silent: 'The ghost did not answer.',
  bandage: 'You have no bandages in your backpack.',
  left: 'You stopped healing.',
  outsider: 'They fight in a war of guilds, so your bandage does nothing for them now.',
};
/** How far the sign of a house reaches around its foot. */
const SIGN_SIZE = { side: 11, up: 28 };
type Size = { side: number; up: number; down: number };
const isOnThing = (point: Point, tile: Point, { side, up, down }: Size) => {
  const at = tileToScreen(tile);
  return Math.abs(point.x - at.x) <= side && point.y >= at.y - up && point.y <= at.y + down;
};
/** How far these reach around the centre of their tile, for clicking on them. */
const WORKPLACE_SIZES: Record<Workplace, Size> = {
  rock: { side: 30, up: 40, down: 16 }, tree: { side: 30, up: 95, down: 12 },
  forge: { side: 24, up: 52, down: 12 }, anvil: { side: 22, up: 24, down: 10 },
  workbench: { side: 24, up: 34, down: 12 }, loom: { side: 24, up: 40, down: 12 },
  alchemytable: { side: 24, up: 40, down: 12 },
};
const BREAKABLE_SIZE = { side: 24, up: 36, down: 12 };
/** Which first step it is to make or repair something. */
const stepOf = (kind: ItemKind): FirstStep =>
  (!isCraftable(kind) ? 'smelt' : kind === 'cloth' ? 'weave' : ({ tinkering: 'tinker', carpentry: 'carve', tailoring: 'sew', alchemy: 'brew' } as const)[recipeOf(kind).skill as string] ?? 'smith');
/** The same for furniture, and how high things lie on it. */
const FURNITURE_SIZE = { side: 16, up: 24, down: 8 };
const ON_TOP = 14;
const CORPSE_SIZE = { side: 24, up: 18, down: 14 };
type OnGround = Extract<Place, { in: 'ground' }>;
interface GroundItem {
  item: ItemView & { place: OnGround };
  image: Phaser.GameObjects.Image;
}
/** Someone in view: another player's character or a monster. */
interface Other {
  name: string;
  title: string | null;
  /** Of its guild. */
  sign: string | null;
  mover: Follower;
  sprite: Phaser.GameObjects.Sprite;
  look: Look;
  /** Missing for monsters. */
  looks?: Looks;
  worn?: Worn;
  monster?: MonsterKind;
  golden?: true;
  ghost: boolean;
}
type Answer = [text: string, act: () => void];
type Welcome = Extract<ServerMessage, { type: 'welcome' }>;
type Health = Extract<ServerMessage, { type: 'health' }>;

export class WorldScene extends Phaser.Scene {
  private readonly connection: Connection;
  private readonly map: Land<WorldMap, HouseView>;
  /** The same land with the doors closed that this character may not enter. */
  private readonly open: Terrain;
  /** Where its own corpse lies with its belongings, if it does. */
  private remains: Point | null = null;
  /** Until when the upkeep of each house is paid, on the clock of the page. */
  private readonly paidUntil = new Map<number, number>();
  private readonly signs = new Map<number, Phaser.GameObjects.Image>();
  /** The figures of the vendors in each house. */
  private readonly vendors = new Map<number, Phaser.GameObjects.Sprite[]>();
  /** The region the player was last told about. */
  private region: string | null = null;
  private readonly chat: Chat;
  private readonly music: MusicControls;
  private readonly sounds: SoundControls;
  private readonly id: number;
  private readonly name: string;
  private readonly walker: Walker;
  private readonly others = new Map<number, Other>();
  /** Who strikes or shoots just now, by id. */
  private readonly swings = new Map<number, { action: 'strike' | 'shoot'; direction: Direction }>();
  /** When the arrow on its way to someone arrives. */
  private readonly arrivals = new Map<number, number>();
  /** Those who are falling dead. Their corpses show once they lie still. */
  private readonly falling = new Set<{ sprite: Phaser.GameObjects.Sprite; look: Look; lies: () => void }>();
  private target: number | null = null;
  private ghost = false;
  /** Whether nobody else sees the player. */
  private hidden = false;
  /** Who is, among those in view and the player's own character. */
  private readonly poisoned = new Set<number>();
  /** The criminals and murderers among them. */
  private readonly crimes = new Map<number, Crime>();
  /** The fighters in view that are at war with this one. */
  private readonly enemies = new Set<number>();
  /** When each player last attacked this one, by id, the last of them at the end. */
  private readonly attacks = new Map<number, number>();
  /** Whether the player was last told that it is in the Lawless Lands, and since when that has changed. */
  private lawless = false;
  private crossedAt: number | null = null;
  private barredAt = -Infinity;
  /** Whether the player has said that it means to become a criminal. */
  private confirmedCrime = false;
  private borderQuestion: ItemWindow | null = null;
  /** How the altar stands, while the player is near it. */
  private altar: AltarState | null = null;
  /** What burns in the braziers of the altar. */
  private altarFires: Phaser.GameObjects.Image[] = [];
  private crimeQuestion: ItemWindow | null = null;
  private guildQuestion: ItemWindow | null = null;
  private murderQuestion: ItemWindow | null = null;
  /** As last told, to show them again when poison begins or ends. */
  private ownHealth: Health | null = null;
  private foeHealth: Health | null = null;
  private badlyHurt = false;
  private lastHurtAt = -Infinity;
  private warnedAt = -Infinity;
  private bars!: HealthBars;
  private ghostPanel!: GhostPanel;
  private tracks!: Tracks;
  private lifeOffer: ItemWindow | null = null;
  private readonly closing = new AbortController();
  /** Which way those who work are facing and what tool they use, by their id. */
  private readonly working = new Map<number, { direction: Direction; tool?: Worn[number]; spot?: Point; hit?: boolean }>();
  private bursts!: Bursts;
  private fishing!: Fishing;
  private magic!: Magic;
  private mist!: Mist;
  private sky!: Sky;
  private readonly witness = new Witness();
  /** What lies on the ground in view. */
  private readonly items = new Map<number, GroundItem>();
  private readonly looks: Looks;
  private worn: Worn;
  private early: ServerMessage[] | null = [];
  private epoch = 0;
  private typing = false;
  private dragging = false;
  /** Sent on arrival, before anything that changes it. */
  private sheet!: Abilities;
  private burden = { weight: 0, limit: Infinity };
  /** Set from asking for something that may be too heavy until the server has answered. */
  private maybeHeavy = false;
  private stuck = false;
  private lastFrameAt = 0;
  private avatar!: Phaser.GameObjects.Sprite;
  private mapView!: MapView;
  private inventory!: Inventory;
  private keys!: Record<'W' | 'A' | 'S' | 'D' | 'SHIFT', Phaser.Input.Keyboard.Key>;
  private readonly drawn = new Set<Look>();

  constructor(connection: Connection, map: WorldMap, chat: Chat, welcome: Welcome, music: MusicControls, sounds: SoundControls) {
    super('world');
    const { id, name, looks, worn, x, y, direction } = welcome;
    this.connection = connection;
    this.map = new Land(map);
    const opens = (house: HouseView) => this.crimes.get(this.id) !== 'criminal' && isOpenTo(house, this.remains);
    this.open = landFor(this.map, opens);
    const way = landFor(this.map, opens, (tile) => this.furnitureAt(tile)?.fixed !== undefined);
    this.chat = chat;
    this.music = music;
    this.sounds = sounds;
    this.id = id;
    this.name = name;
    this.looks = looks;
    this.worn = worn;
    this.walker = new Walker({ x, y }, direction, (step) => {
      connection.send({ type: 'step', direction: step.direction, run: step.run, epoch: this.epoch });
    }, (tile, towards) => canStep(way, tile, towards));
  }

  /** Takes a message from the server; those that arrive while loading wait their turn. */
  receive(message: ServerMessage): void {
    if (this.early) {
      this.early.push(message);
      return;
    }
    switch (message.type) {
      case 'enter': {
        const { id, name, looks, worn, monster, golden, ghost = false, title = null, sign = null } = message;
        if (message.poisoned) this.poisoned.add(id);
        else this.poisoned.delete(id);
        const look = monster ?? 'player';
        const other: Other = {
          name, title, sign, look, looks, worn, monster, golden, ghost,
          mover: new Follower({ x: message.x, y: message.y }, message.direction, monster ? (run) => strideOf(monster, run) : stepDuration), sprite: this.addFigure(look, looks, worn),
        };
        if (golden) gild(other.sprite);
        this.others.set(id, other);
        this.enemies.delete(id); // or it is told next
        this.setCrime(id, message.crime ?? null);
        this.colour(id);
        if (message.working) this.working.set(id, message);
        if (message.spot) this.fishing.cast(id, message.spot, performance.now() - CAST_MS);
        if (message.casting) this.magic.begin(id, message.casting);
        this.dress(id);
        this.inventory.showFigure(id);
        break;
      }
      case 'houses':
        for (const house of message.houses) {
          if (house.yours && this.inventory.houses.planning) {
            this.inventory.houses.stopPlanning();
            this.chat.notice('Your house stands. Its sign is next to the door: there you can name it, open it to others or take it down.');
          }
          const before = this.map.houses.get(house.id);
          if (before && before.friend !== house.friend) {
            this.chat.notice(house.friend ? `You are now a friend of the house "${house.name}" and may enter it.` : `You are no longer a friend of the house "${house.name}".`);
          }
          this.paidUntil.set(house.id, Date.now() + house.left);
          if (!before && house.yours && house.left < 0) {
            this.chat.notice(`The upkeep of your house "${house.name}" is owed. Unless someone pays at its sign, it collapses on ${dateOf(Date.now() + house.left + NEGLECT_MS)}.`);
          }
          for (const vendor of house.vendors ?? []) {
            const { rental } = vendor;
            if (typeof rental?.ends !== 'number') continue;
            rental.ends += Date.now(); // from here on it is a time on the clock of the page
            if (vendor.yours && typeof before?.vendors?.find(({ id }) => id === vendor.id)?.rental?.ends !== 'number') {
              this.chat.notice(`The owner of the house "${house.name}" has ended the agreement for ${vendor.name}. It leaves on ${dateOf(rental.ends)}. Take back what it has before that.`);
            }
          }
          const isNew = ({ id }: Vendor) => before !== undefined && !before.vendors?.some((one) => one.id === id);
          const renter = house.yours && house.vendors?.find((vendor) => vendor.rental && isNew(vendor))?.rental;
          if (renter) this.chat.notice(`${renter.renter} rents a spot in your house for ${renter.rent} gold a day. The rent waits at the sign.`);
          if (house.vendors?.some((vendor) => vendor.yours && isNew(vendor))) {
            this.chat.notice('A vendor stands here now. Click it, or press F, to give it goods, a name and other looks.');
          }
          this.map.put(house);
          this.mapView.rebuild(house);
          this.placeVendors(house.id, house.vendors);
          this.signs.get(house.id)?.destroy();
          const at = tileToScreen(signOf(house));
          this.signs.set(house.id, this.add.image(at.x, at.y, 'sign').setOrigin(0.5, 1).setDepth(at.y - 0.2));
        }
        break;
      case 'houseGone': {
        const house = this.map.remove(message.id);
        this.signs.get(message.id)?.destroy();
        this.signs.delete(message.id);
        this.placeVendors(message.id);
        this.paidUntil.delete(message.id);
        const isTenant = house?.yours === false && house.vendors?.some(({ yours }) => yours) === true;
        if (house && message.collapsed && (house.yours || isTenant || distance(this.walker.tile, doorstepOf(house)) <= VIEW_RANGE)) {
          this.chat.notice(house.yours || isTenant ? `${house.yours ? 'Your' : 'The'} house "${house.name}"${isTenant ? ', where your vendor stood,' : ''} has collapsed. What was in it lies there for an hour, for anyone to take.` : `The house "${house.name}" collapses.`);
        } else if (house?.yours) this.chat.notice('Your house is gone. You have half of its logs and ingots back.');
        if (house && message.collapsed) this.mapView.collapse(house);
        if (house) this.mapView.rebuild(house);
        break;
      }
      case 'worn': {
        const other = this.others.get(message.id);
        if (other) other.worn = message.worn;
        else if (message.id === this.id) {
          const [before, after] = [wornSet(this.worn), wornSet(message.worn)];
          this.worn = message.worn;
          if (before && before !== after) this.chat.notice(`${kindOfSet(before).name} is no longer complete.`);
          if (after && before !== after) this.chat.notice(`${kindOfSet(after).name} is complete: ${bonusOf(after)}.`);
        }
        this.dress(message.id);
        this.inventory.showFigure(message.id);
        break;
      }
      case 'title': {
        const other = this.others.get(message.id);
        if (other) other.title = message.title;
        break;
      }
      case 'leave':
        if (message.died) this.fall(message.id);
        this.others.get(message.id)?.sprite.destroy();
        this.others.delete(message.id);
        this.enemies.delete(message.id);
        this.setCrime(message.id, null);
        this.working.delete(message.id);
        this.fishing.end(message.id);
        this.swings.delete(message.id);
        this.arrivals.delete(message.id);
        this.magic.end(message.id);
        this.magic.wake(message.id);
        break;
      case 'work':
        this.working.set(message.id, message);
        this.dress(message.id);
        if (message.spot) this.showCast(message.id, message.spot);
        break;
      case 'bite': {
        const line = this.fishing.lineOf(message.id);
        if (!line) break;
        this.fishing.bite(message.id, performance.now());
        this.hearAt(line.spot, 'bite', 0, message.id === this.id);
        if (message.id !== this.id) break;
        const { x, y } = tileToScreen(line.spot);
        this.bars.float('Pull!', 'cast', { x, y: y - 12 }, 0);
        break;
      }
      case 'haul': {
        const line = this.fishing.lineOf(message.id);
        const figure = this.figure(message.id);
        if (!line || !figure) break;
        const { spot } = line;
        this.fishing.haul(message.id, figure, performance.now(), message.what);
        if (message.what) this.chat.notice(HAULS[message.what]);
        if (!message.what || !['early', 'late'].includes(message.what)) this.hearAt(spot, 'haul', 0, message.id === this.id);
        this.hearAt(spot, 'cast', CAST_MS, message.id === this.id);
        break;
      }
      case 'spots':
        this.fishing.spots = message.spots;
        break;
      case 'rest':
        this.working.delete(message.id);
        this.fishing.end(message.id);
        this.dress(message.id);
        if (message.tool) this.chat.notice(`You need a ${ITEM_KINDS[message.tool].one} in your backpack.`);
        else if (message.reason) this.chat.notice(HINDRANCES[message.reason]);
        break;
      case 'broken':
        for (const tile of message.tiles) this.mapView.setBroken(tile, true);
        break;
      case 'breaks': {
        this.mapView.setBroken(message, true, true);
        const by = message.by === this.id ? this.walker : this.others.get(message.by ?? 0)?.mover;
        if (!by) break;
        this.hearAt(message, 'smash', 150, message.by === this.id);
        const [from, to] = [tileToScreen(by.tile), tileToScreen(message)];
        const direction = directionToward({ x: to.x - from.x, y: to.y - from.y });
        if (direction !== null) this.swings.set(message.by!, { action: 'strike', direction });
        break;
      }
      case 'chest':
        this.hear('chest');
        this.chat.notice(`In the chest: ${message.contents.map(itemLabel).join(' and ')}.${message.to ? ` It is for ${message.to}, who dug it up.` : ''}`);
        break;
      case 'found':
        this.hear('found');
        this.chat.notice(`${capital(kindOfMonster(message.on, message.golden).name)} carried a ${itemLabel({ ...message, amount: 1 })}: ${propertyLines(message.properties).join(', ')}.`);
        break;
      case 'crime': {
        const { id, crime } = message;
        const before = this.crimes.get(id);
        this.setCrime(id, crime);
        if (id !== this.id || before === (crime ?? undefined)) break;
        this.chat.notice(crime === 'murderer' ? 'You are a murderer. Anyone may attack you in the Lawless Lands, and the guards kill you if you come into town.'
          : crime ? `You are a criminal for ${CRIME_MS / 60_000} minutes. Anyone may attack you, and you cannot go north or enter a house.`
            : 'You are innocent again.');
        break;
      }
      case 'sign': {
        const other = this.others.get(message.id);
        if (other) other.sign = message.sign;
        break;
      }
      case 'enemy': {
        const { id, enemy } = message;
        if (enemy) this.enemies.add(id);
        else this.enemies.delete(id);
        this.setCrime(id, this.crimes.get(id) ?? null);
        break;
      }
      case 'guild':
        this.inventory.guild.receive(message);
        break;
      case 'guildNews':
        this.chat.notice(newsOf(message.news, message.name ?? '', message.id === this.id));
        break;
      case 'warOver':
        this.chat.notice(victoryOf(message));
        break;
      case 'altar':
        this.showAltar(message.state);
        break;
      case 'hidden': {
        const was = this.hidden;
        this.hidden = message.steps !== null;
        this.bars.setHidden(message.steps);
        this.colour(this.id);
        if (this.hidden) {
          this.inventory.firstSteps.did('hide');
          if (!was) this.chat.notice(message.steps ? 'You are hidden. You can walk a few steps, but do not run.' : 'You are hidden while you stand still.');
        } else if (message.steps === null) {
          this.chat.notice(message.why === 'failed' ? 'You find nowhere to hide.' : message.why === 'found' ? 'Someone has found you.' : 'You can be seen again.');
        }
        break;
      }
      case 'searched':
        this.chat.notice(message.found === 0 ? 'You find nobody.' : message.found === 1 ? 'You have found someone.' : `You have found ${message.found} people.`);
        break;
      case 'tracks':
        this.tracks.show(message.near.map((track) => ({ ...track, name: capital(track.name) })));
        if (message.near.length === 0) this.chat.notice('You find no tracks. With more Tracking you find them further away.');
        break;
      case 'trail':
        this.inventory.firstSteps.did('track');
        this.tracks.point({ ...message, name: capital(message.name) });
        if ('over' in message) this.chat.notice(message.over === 'inSight' ? `You see ${message.name}.` : `You have lost the tracks of ${message.name}.`);
        break;
      case 'champion':
        this.chat.notice(message.is === 'risen' ? 'The Withered King has risen at the altar in the Withered Wood!'
          : `The Withered King has fallen${message.by.length > 0 ? ` to ${message.by.join(' and ')}` : ''}.`);
        break;
      case 'spoils': {
        const { id, name, gold, starmetal, finds } = message;
        if (id === this.id && gold) this.hear('gold');
        const got = [
          ...(gold ? [countLabel({ kind: 'gold', amount: gold })] : []), ...(starmetal ? [countLabel({ kind: 'ingot', material: 'starmetal', amount: starmetal })] : []),
          ...finds.map((find) => `${itemLabel({ ...find, amount: 1 })}${find.properties ? ` (${propertyLines(find.properties).join(', ')})` : ''}`),
        ];
        this.chat.notice(`${id === this.id ? 'You get' : `${name} gets`} ${got.join(', ') || 'nothing'}.`);
        break;
      }
      case 'border':
        this.askAtBorder();
        break;
      case 'murdered':
        this.askAboutMurder(message.by);
        break;
      case 'murders':
        this.chat.notice(message.count === 0 ? 'No murder of yours is remembered any more.'
          : `${message.count === 1 ? '1 murder' : `${message.count} murders`} of yours ${message.count === 1 ? 'is' : 'are'} remembered. From ${MURDERS} on you are a murderer. One is forgotten for every 8 hours you play.`);
        break;
      case 'guards':
        this.chat.notice(message.id === this.id ? 'The guards of the town cut you down. They let no murderer in.' : `The guards of the town cut down ${this.nameOf(message.id) ?? 'a murderer'}.`);
        break;
      case 'mends':
        this.mapView.setBroken(message, false);
        break;
      case 'health':
        if (message.id === this.id) {
          const low = message.health > 0 && message.health < message.maximum * LOW_HEALTH;
          if (low && !this.badlyHurt) this.chat.notice('You are badly hurt. Press H to bandage yourself, or run.');
          this.badlyHurt = low;
          this.ownHealth = message;
          this.bars.showOwn(message.health, message.maximum, low, this.poisoned.has(this.id));
          this.setGhost(message.health === 0);
        } else if (message.id === this.target) {
          this.foeHealth = message;
          this.bars.showFoe(this.others.get(message.id)?.name ?? 'Target', message.health, message.maximum, this.poisoned.has(message.id));
        }
        break;
      case 'target': {
        const before = this.target;
        this.target = message.id;
        for (const id of [before, message.id]) if (id !== null) this.colour(id);
        if (message.id !== null && this.others.get(message.id)?.monster === 'skeleton') {
          this.inventory.firstSteps.did('fight');
          this.inventory.firstSteps.did('shoot');
        }
        if (message.id === null) this.bars.hideFoe();
        else if (this.strikingDistance(this.others.get(message.id)) > (this.inventory.shootingRange ?? FAR)) {
          this.chat.notice('You cannot hit it from here. Go closer, to where nothing is in the way.');
        }
        break;
      }
      case 'swing':
        this.showSwing(message);
        break;
      case 'breath':
        this.showBreath(message);
        break;
      case 'torn': {
        const at = this.figure(message.id);
        if (at) this.bars.float(String(message.damage), 'hurt', { x: at.x, y: at.y - figureOf(this.others.get(message.id)?.look ?? 'player').up }, 0);
        break;
      }
      case 'ready':
        this.inventory.readied = message.on;
        this.bars.setReady(message.on, message.rest);
        break;
      case 'better':
        this.chat.notice(`There is ${message.material} among this. With ${rankOf(message.material)} ${SKILLS[message.skill].name} you could get it out.`);
        break;
      case 'noArrows':
        this.chat.notice('You have no arrows in your backpack.');
        break;
      case 'ghost': {
        const { id, ghost } = message;
        if (ghost) this.fall(id);
        this.setPoisoned(id, false);
        const other = this.others.get(id);
        if (other) other.ghost = ghost;
        if (id === this.id) {
          this.setGhost(ghost);
          this.chat.notice(ghost ? 'You died. Everything you had lies in your corpse.' : 'You are alive again.');
        } else if (other) this.chat.notice(ghost ? `${other.name} died.` : `${other.name} is alive again.`);
        this.colour(id);
        break;
      }
      case 'remains':
        this.remains = message.at;
        this.ghostPanel.setRemains(message.at, message.left);
        break;
      case 'well':
        this.chat.notice('The healer says: You are well. Come back when you are not.');
        break;
      case 'woods':
        this.chat.notice(`The forester says: ${message.woods.map(({ herd, hungry, ...at }) => (hungry ? HUNGRY : HERDS)[herd](way(this.map.forester!, at))).join(' ')}`);
        break;
      case 'wolves':
        this.chat.notice(WOLVES[message.are]);
        break;
      case 'healing': {
        const { id, patient } = message;
        if (id === this.id) this.inventory.firstSteps.did('bandage');
        if (id === this.id) this.hear('bandage');
        const name = this.nameOf(id);
        if (name) this.chat.speech(id, name, id === patient ? '*applies a bandage*' : `*bandages ${this.nameOf(patient) ?? 'someone'}*`);
        break;
      }
      case 'healed': {
        const { id, patient, amount } = message;
        const at = this.figure(patient);
        if (at && amount > 0) this.bars.float(`+${amount}`, 'heal', { x: at.x, y: at.y - HEAD_HEIGHT }, 0);
        if (id !== this.id && patient !== this.id) break;
        const whose = id === this.id ? 'Your bandage' : `The bandage of ${this.nameOf(id) ?? 'someone'}`;
        this.chat.notice(amount > 0 ? `${whose} gives back ${amount} health.` : message.cured ? `${whose} draws out the poison.` : `${whose} does not help.`);
        break;
      }
      case 'poisoned': {
        const { id, poisoned } = message;
        const at = this.figure(id);
        this.setPoisoned(id, poisoned);
        if (at && poisoned) this.bars.float('poisoned', 'poison', { x: at.x, y: at.y - figureOf(this.others.get(id)?.look ?? 'player').up }, 0);
        if (id !== this.id) break;
        if (poisoned) this.hear('poisoned');
        this.chat.notice(poisoned ? 'You are poisoned. Until that ends, all healing gives back only half. Press G to drink a potion of cure.' : 'The poison is gone.');
        break;
      }
      case 'drank': {
        const { id, kind, amount } = message;
        const at = this.figure(id);
        const name = this.nameOf(id);
        if (name) this.chat.speech(id, name, `*drinks a ${ITEM_KINDS[kind].one}*`);
        if (at && amount > 0) this.bars.float(`+${amount}`, kind === 'manapotion' ? 'cast' : 'heal', { x: at.x, y: at.y - HEAD_HEIGHT }, 0);
        if (id !== this.id) break;
        this.hear('potion');
        this.bars.showThirst(DRINK_MS);
        break;
      }
      case 'coated':
        this.chat.notice(message.doses > 0 ? `Your ${ITEM_KINDS[message.kind].one} is poisoned for its next ${message.doses} hits.` : `The poison on your ${ITEM_KINDS[message.kind].one} is used up.`);
        break;
      case 'healingEnded':
        this.chat.notice(HEALING_ENDS[message.reason]);
        break;
      case 'mana':
        this.bars.showMana(message.mana, message.maximum);
        this.inventory.showMana(message.mana);
        break;
      case 'casting': {
        const { id, spell } = message;
        const at = this.figure(id);
        this.magic.begin(id, spell);
        this.hearOf(id, 'casting');
        if (at) this.bars.float(SPELLS[spell].name, 'cast', { x: at.x, y: at.y - HEAD_HEIGHT }, 0);
        break;
      }
      case 'castingEnded':
        this.magic.end(message.id);
        if (message.reason) this.chat.notice('You were hit and lost the spell.');
        break;
      case 'spell':
        this.showSpell(message);
        break;
      case 'offerLife':
        this.showLifeOffer(message.name);
        break;
      case 'made': {
        const { kind, material, result } = message;
        const makes = isCraftable(kind) ? makesOf(kind) : 1;
        if (result === 'failed') this.hear('fails');
        else if (kind !== 'ingot') this.hear('made');
        const what = makes > 1 ? itemLabel({ kind, amount: makes }) : `the ${nameOf(message)}`;
        if (result === 'failed') {
          this.chat.notice(kind === 'ingot' ? 'The smelting fails and ore is lost.'
            : `You fail to make ${what} and lose half the materials.`);
        } else if (kind !== 'ingot') {
          this.chat.notice(`You finish ${result === 'exceptional' ? `an ${itemLabel({ kind, material, amount: 1, maker: this.name })}`
            : what}.`);
        }
        if (result !== 'failed') this.inventory.firstSteps.did(stepOf(kind));
        break;
      }
      case 'repaired': {
        const { one } = ITEM_KINDS[message.kind];
        this.hear(message.success ? 'made' : 'fails');
        if (message.success) this.inventory.firstSteps.did(stepOf(message.kind));
        this.chat.notice(message.success ? `You repair the ${one}.` : `The repair fails and weakens the ${one}.`);
        break;
      }
      case 'recycled':
        this.hear('made');
        this.chat.notice(`You recycle the ${nameOf(message)} and get ${countLabel(recycled(message)!)}.`);
        break;
      case 'picked':
        if (message.success) this.hear('lock');
        else if (message.left !== undefined) this.hear('breaks');
        if (message.success) {
          this.chat.notice('The lock clicks open, and you close it again.');
          this.inventory.firstSteps.did('pick');
        } else if (message.left !== undefined) this.chat.notice(`Your lockpick breaks. You have ${message.left || 'none'} left.`);
        break;
      case 'charted':
        if (message.how === 'drawn') this.hear(message.success ? 'made' : 'fails');
        this.chat.notice(message.how === 'drawn' ? message.success ? 'You finish the map.' : 'You make a mess of it and throw it away.'
          : message.success ? 'Now you see where it leads.' : 'You cannot make it out yet.');
        if (message.how === 'drawn' && message.success) this.inventory.firstSteps.did('draw');
        break;
      case 'chart':
        this.hear('map');
        this.inventory.showChart(message);
        break;
      case 'dug':
        if (message.result === 'chest') this.hear('dug');
        this.chat.notice({
          chest: 'You dig up a chest, and its guardians come for you! What is in it is yours once someone picks the lock.',
          nothing: 'You find nothing here.',
          gone: 'The chest you dug up sinks back into the ground. Your map still leads to it.',
        }[message.result]);
        break;
      case 'wear': {
        const { one } = ITEM_KINDS[message.kind];
        if (message.broken) this.hear('breaks');
        this.chat.notice(message.broken ? `Your ${one} breaks and is gone.` : `Your ${one} is nearly worn out.`);
        break;
      }
      case 'bought':
      case 'sold': {
        const { type, amount, gold } = message;
        this.hear('gold');
        const goods = amount === 1 ? `the ${nameOf(message)}` : itemLabel(message);
        this.chat.notice(`You ${type === 'bought' ? 'buy' : 'sell'} ${goods} for ${itemLabel({ kind: 'gold', amount: gold })}.`);
        break;
      }
      case 'orders':
        this.inventory.countOrders(message.age);
        break;
      case 'handedIn': {
        const { kind, amount, left, gold, tool } = message;
        if (gold !== undefined) this.hear('gold');
        this.chat.notice(`You hand in ${amount === 1 ? `the ${nameOf({ kind })}` : itemLabel({ kind, amount })}. ${gold === undefined ? `${left} more to go.`
          : `The order is complete, and you get ${itemLabel({ kind: 'gold', amount: gold })}${tool ? ` and a sturdy ${nameOf({ kind: tool })}, which lasts five times as long` : ''}.`}`);
        break;
      }
      case 'taught':
        this.hear('gold');
        this.chat.notice(`You pay ${itemLabel({ kind: 'gold', amount: message.gold })} for a lesson in ${SKILLS[message.skill].name}.`);
        break;
      case 'paid':
        this.hear('gold');
        this.chat.notice(`You pay ${itemLabel({ kind: 'gold', amount: message.gold })} for the upkeep of ${message.weeks === 1 ? 'a week' : `${message.weeks} weeks`}.`);
        break;
      case 'ledger':
        this.inventory.showLedger(message);
        break;
      case 'vendorsLeft':
        this.chat.notice(`${message.names.join(' and ')} left ${message.notice ? 'its rented spot, because the time of notice was over' : 'the house, because nobody had left enough gold for a week'}. What ${message.names.length > 1 ? 'they' : 'it'} had was left on the floor for an hour, for anyone to take.`);
        break;
      case 'trade':
        this.inventory.showTrade(message);
        break;
      case 'tradeEnded':
        if (message.reason === 'done' && this.inventory.isGettingHouse) this.chat.notice('The house is yours now. You can change its name at its sign.');
        if (message.reason === 'done') this.hear('gold');
        this.inventory.endTrade();
        this.chat.notice(TRADE_ENDS[message.reason]);
        break;
      case 'step':
        this.magic.wake(message.id); // it went home before that was over
        this.others.get(message.id)?.mover.follow({ x: message.x, y: message.y }, message);
        break;
      case 'say': {
        const name = this.nameOf(message.id);
        if (name) this.chat.speech(message.id, name, message.text);
        if (message.id === this.id) this.inventory.firstSteps.did('greet');
        break;
      }
      case 'unheard':
        this.chat.notice('You are talking too fast. Nobody heard that; wait a moment.');
        break;
      case 'items':
        for (const item of message.items) this.showItem(item);
        break;
      case 'gone':
        for (const id of message.ids) this.removeItem(id);
        break;
      case 'opened': {
        const corpse = this.items.get(message.id)?.item.corpse;
        this.hear('bag');
        this.inventory.opened(message.id, message.items, corpse);
        if (corpse && corpse.of !== 'person') this.inventory.firstSteps.did('loot');
        break;
      }
      case 'closed':
        for (const id of message.ids) this.inventory.closed(id);
        break;
      case 'sheet':
        this.sheet = message;
        this.inventory.showSheet(message, true);
        break;
      case 'learned': {
        const { skills, attributes } = this.sheet;
        const { what, value } = message;
        const way = value < { ...skills, ...attributes }[what] ? 'falls' : 'rises';
        if (what in SKILLS) {
          const skill = what as keyof typeof SKILLS;
          const isNew = skills[skill] < MOVE_SKILL && value >= MOVE_SKILL && Object.values(WEAPONS).some((weapon) => weapon.skill === skill);
          if (Math.floor(value / 100) > Math.floor(skills[skill] / 100)) this.hear('tenth');
          skills[skill] = value;
          this.chat.notice(`Your ${SKILLS[skill].name} ${way} to ${(value / 10).toFixed(1)}.`);
          if (isNew) this.chat.notice(`You can now use the special moves of weapons of ${SKILLS[skill].name}. Press V or the button at your health, and your next hit is one. It takes ${MOVE_MANA} mana.`);
        } else {
          attributes[what as Attribute] = value;
          this.chat.notice(`Your ${ATTRIBUTES[what as Attribute]} ${way} to ${value}.`);
        }
        this.inventory.showSheet(this.sheet);
        break;
      }
      case 'lock':
        this.sheet.locks[message.what] = message.lock;
        this.inventory.showSheet(this.sheet);
        break;
      case 'load':
        this.burden = message;
        this.maybeHeavy = false;
        this.inventory.showLoad(message.weight, message.limit);
        break;
      case 'refused':
        this.maybeHeavy = false;
        this.inventory.forgetGift();
        if (message.reason === 'criminal') {
          if (this.time.now - this.barredAt < BARRED_MS) break;
          this.barredAt = this.time.now;
        }
        this.chat.notice(REFUSALS[message.reason]
          + (message.seconds ? ` ${['sated', 'resting', 'criminal', 'weary', 'fighting'].includes(message.reason) ? 'Wait' : 'It opens to everyone in'} ${message.seconds} ${message.seconds === 1 ? 'second' : 'seconds'}.` : ''));
        break;
      case 'putOut':
        this.chat.notice('You were put out of the house. You stand before its door.');
        break;
      case 'correct':
        this.epoch = message.epoch;
        this.crossedAt = null;
        this.walker.correct({ x: message.x, y: message.y }, message.direction);
        break;
    }
  }

  /** While the player types, letters must not walk the character. */
  setTyping(typing: boolean): void {
    this.typing = typing;
    const keyboard = this.input?.keyboard; // missing until the scene has started, which calls this again
    if (!keyboard) return;
    keyboard.resetKeys();
    keyboard.enabled = !typing;
  }

  preload() {
    loadTiles(this, this.map.map);
    loadFlames(this);
    loadWrecks(this);
    loadSpells(this);
    this.load.image('arrow-art', 'placeholder/arrow.png');
    this.load.image(PEOPLE, PIECES.picture);
    this.load.json(PEOPLE, PIECES.places);
    for (const [look, sheets] of Object.entries(SHEETS)) {
      if (look === 'player') continue;
      for (const [sheet, file] of Object.entries(sheets)) {
        const folder = look === 'drake' ? look : `placeholder/${look === 'lich' ? 'alchemist' : look === 'king' ? 'knight' : look}`;
        this.load.spritesheet(`${look}-${sheet}`, `${folder}/${file}.png`, {
          frameWidth: figureOf(look as Look).frame, frameHeight: figureOf(look as Look).frame,
        });
      }
    }
  }

  create() {
    this.drawTextures();
    buildAtlas(this, this.map.map);
    createAtmosphere(this);
    createWrecks(this);
    this.mapView = new MapView(this, this.map);
    this.magic = new Magic(this);
    this.mist = new Mist(this);
    this.sky = new Sky(this, ABOVE_ALL);
    this.bursts = new Bursts(this, this.map);
    this.fishing = new Fishing(this);
    this.createAnimations();
    this.avatar = this.addFigure('player', this.looks, this.worn);
    this.addResident('shopkeeper');
    this.addResident('healer');
    this.addResident('hermit', 'player', HERMIT);
    for (const [i, at] of this.map.map.guards.entries()) this.addStanding(at, 'player', { ...FORESTER, beard: i % 2 ? 'full' : 'none' }, GUARD);
    this.addResident('banker');
    this.addResident('forester', 'player');

    this.keys = this.input.keyboard!.addKeys('W,A,S,D,SHIFT', false) as typeof this.keys;
    this.setTyping(this.typing);
    this.cameras.main.setZoom(ZOOM).startFollow(this.avatar, true);
    this.lastFrameAt = performance.now();
    this.inventory = this.addInventory();
    const windows = document.querySelector<HTMLElement>('#windows')!;
    this.bars = new HealthBars(windows, () => this.connection.send({ type: 'stop' }), () => this.inventory.toggleMove(), this.closing.signal);
    this.ghostPanel = new GhostPanel(windows, this.map.map);
    this.tracks = new Tracks(windows, (message) => this.connection.send(message), this.closing.signal);
    this.colour(this.id);
    this.sounds.sounds.attach(speakerOf(this));
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.sounds.sounds.attach(null);
      this.closing.abort();
      this.bars.destroy();
      this.setGhost(false);
      this.inventory.destroy(); // which empties the element all windows are in
    });
    // Once drawn, the camera's place is final for this frame, so the words cannot trail behind.
    this.events.on(Phaser.Scenes.Events.RENDER, () => {
      this.chat.place((id) => this.headOf(id));
      this.bars.place((at) => this.toScreen(at));
    });

    const early = this.early!;
    this.early = null;
    for (const message of early) this.receive(message);
    document.querySelector('#status')!.textContent = ''; // which said that the world is loading
  }

  override update() {
    // Real time, not Phaser's smoothed delta, or the client would drift from the server's clock.
    const now = performance.now();
    const delta = Math.min(now - this.lastFrameAt, MAX_FRAME_MS);
    this.lastFrameAt = now;

    this.walker.update(delta, this.readIntent());
    this.show(this.avatar, this.walker, this.id, 'player');

    for (const [id, { mover, sprite, look }] of this.others) {
      mover.update(delta);
      this.show(sprite, mover, id, look);
    }
    this.magic.update(now, (id) => this.figure(id), (id) => figureOf(this.others.get(id)?.look ?? 'player').up);
    this.bars.showMove(this.ghost ? null : this.inventory.special);
    this.bars.setMage(this.inventory.isMage && !this.ghost);
    this.ghostPanel.update(this.walker.tile, this.crimes.get(this.id) === 'murderer');
    const region = this.map.map.regionAt(this.walker.tile);
    if (region && region !== this.region) this.chat.notice(`${this.region = region}.`);
    this.music.go(placeAt(this.map.map, this.walker.tile, this.altar));

    const lawless = isLawless(this.map.map, this.walker.tile);
    if (lawless === this.lawless) this.crossedAt = null;
    else if (now - (this.crossedAt ??= now) > CROSS_MS) {
      this.lawless = lawless;
      this.bars.setLawless(lawless);
      this.chat.notice(lawless ? 'You are in the Lawless Lands. Anyone may attack you here, and take all you carry if you die.' : 'You are back in the Heartland, where no player can harm you.');
    }

    this.fishing.update(now, (id) => {
      const sprite = this.figure(id);
      const mover = id === this.id ? this.walker : this.others.get(id)?.mover;
      return sprite && mover && { x: sprite.x, y: sprite.y, depth: sprite.depth, direction: mover.direction };
    });
    this.mapView.update(this.avatar, this.scale.width / ZOOM, this.scale.height / ZOOM, this.walker.tile);
    const { strengths, news } = this.witness.look(region, Date.now());
    if (news) this.chat.notice(news);
    this.sky.update(delta, strengths, this.map.buildingAt(this.walker.tile) !== null, this.avatar, this.scale.width / ZOOM, this.scale.height / ZOOM);
    this.mist.update(delta, this.sky.fog, this.avatar, this.scale.width / ZOOM, this.scale.height / ZOOM);
    const target = this.target !== null && this.others.get(this.target)?.sprite;
    // Corpses it may open: its own, those of what it killed, and all in the Lawless Lands.
    const corpses = [...this.items.values()].filter(({ item }) => item.corpse && (lawless || item.corpse.owner === this.id)).map(({ image }) => image);
    this.mapView.reveal([this.avatar, ...(target ? [target] : []), ...corpses], delta);
    this.inventory.hover();
  }

  private addInventory(): Inventory {
    const worldAt = ({ x, y }: Point) => {
      const box = this.game.canvas.getBoundingClientRect();
      return this.cameras.main.getWorldPoint(x - box.left, y - box.top);
    };
    const reachable = ({ place }: ItemView) =>
      place.in === 'ground' && canReach(this.open, this.walker.tile, place);
    return new Inventory(this.game.canvas, {
      itemAt: (screen) => this.itemAt(worldAt(screen)),
      tileAt: (screen) => {
        const { x, y } = screenToTile(worldAt(screen));
        const within = (value: number) => Math.max(0, Math.min(this.map.map.size - 1, Math.round(value)));
        return { x: within(x), y: within(y) };
      },
      canReach: reachable,
      itemsAtHand: () => {
        const { x, y } = this.walker.tile;
        const away = ({ item: { place } }: GroundItem) => Math.hypot(place.x - x, place.y - y);
        return [...this.items.values()].filter(({ item }) => reachable(item))
          .sort((a, b) => away(a) - away(b)).map(({ item }) => item);
      },
      ownTile: () => this.walker.tile,
      map: this.map.map,
      land: this.map,
      ownPosition: () => this.walker.position,
      isInOwnHouse: (thing) => {
        const at = 'place' in thing ? thing.place : this.others.get(thing.id)?.mover.tile;
        return at !== undefined && 'y' in at && this.map.houseAt(at)?.yours === true;
      },
      mayUse: ({ place, fixed }) => {
        const house = fixed && place.in === 'ground' && this.map.houseAt(place);
        return !fixed || !house || mayUse(fixed, house);
      },
      whyNotBuild: (site) => this.whyNotBuild(site),
      upkeepLeft: (house) => (this.paidUntil.get(house) ?? 0) - Date.now(),
      ownsHouse: () => [...this.map.houses.values()].some(({ yours }) => yours),
      showPlan: (plan) => this.mapView.showPlan(plan),
      houseAtHand: (id) => {
        const { tile } = this.walker;
        const near = [...this.map.houses.values()].filter((house) => (id === undefined || house.id === id) && isAtHouse(house, tile));
        return near.sort((a, b) => distanceToHouse(a, tile) - distanceToHouse(b, tile))[0] ?? null;
      },
      signUnder: (screen) => {
        const point = worldAt(screen);
        const [found] = [...this.signs].filter(([, { x, y }]) => Math.abs(point.x - x) <= SIGN_SIZE.side && point.y <= y + 2 && point.y >= y - SIGN_SIZE.up);
        return found ? this.map.houses.get(found[0])! : null;
      },
      workplaceUnder: (kind, screen) => {
        const point = worldAt(screen);
        return this.workplacesAtHand(kind).find((tile) => isOnThing(point, tile, WORKPLACE_SIZES[kind])) ?? null;
      },
      workplaceAtHand: (kind) => {
        const places = this.workplacesAtHand(kind);
        // An empty one only when there is no other, so that the player is told.
        return this.nearest(places.filter((tile) => !this.mapView.isBroken(tile))) ?? this.nearest(places);
      },
      spotUnder: (screen) => spotNear(this.fishing.spots, worldAt(screen)),
      spotAtHand: () => this.nearest(this.fishing.spots.filter((spot) => canCast(sightOf(this.map), this.walker.tile, spot))),
      ownLine: () => this.fishing.lineOf(this.id)?.spot ?? null,
      breakableUnder: (screen) => {
        const point = worldAt(screen);
        // A chest also when it cannot be opened, so that the player is told why.
        const tile = this.placesAtHand((one) => this.map.breakableAt(one) === 'chest' || (this.map.breakableAt(one) !== null && !this.mapView.isBroken(one)))
          .find((one) => isOnThing(point, one, BREAKABLE_SIZE));
        return tile ? { ...tile, kind: this.map.breakableAt(tile)!, locked: this.map.lockAt(tile) !== null && !this.mapView.isBroken(tile) } : null;
      },
      breakableAtHand: () => this.nearest(this.breakablesAtHand()),
      lockAtHand: () => this.nearest(this.breakablesAtHand().filter((tile) => this.map.lockAt(tile))),
      residentUnder: (screen) => {
        const point = worldAt(screen);
        return (['shopkeeper', 'healer', 'hermit', 'banker', 'forester'] as const)
          .find((who) => this.residentAtHand(who) && isOnPerson(point, tileToScreen(this.map[who]!))) ?? null;
      },
      residentAtHand: (who) => this.residentAtHand(who),
      vendorUnder: (screen) => {
        const point = worldAt(screen);
        const building = this.map.buildingAt(this.walker.tile);
        // Those under another roof cannot be seen.
        return this.vendorsAtHand().find((vendor) => this.map.buildingAt(vendor) === building && isOnPerson(point, tileToScreen(vendor))) ?? null;
      },
      vendorAtHand: () => this.vendorsAtHand().sort((a, b) => distance(a, this.walker.tile) - distance(b, this.walker.tile))[0] ?? null,
      vendorOf: (id) => {
        return [...this.map.houses.values()].flatMap(({ vendors = [] }) => vendors).find((one) => one.id === id) ?? null;
      },
      drawLooks: (looks, canvas) => this.drawLooks(looks, [], canvas),
      isOwn: (screen) => isOnPerson(worldAt(screen), this.avatar),
      ownId: () => this.id,
      ownName: () => this.name,
      drawFigure: (id, canvas) => this.drawFigure(id, canvas),
      isGhost: () => this.ghost,
      wayTo: (screen) => this.wayTo(worldAt(screen)),
      isWalking: () => this.input.activePointer.isDown && !this.dragging,
      isOverloaded: () => this.burden.weight > this.burden.limit,
      foeUnder: (screen) => {
        const point = worldAt(screen);
        const [found] = [...this.others].filter(([id, { sprite, look, monster }]) => isOnPerson(point, sprite, look) && (monster || this.canAttack(id)))
          .sort((a, b) => b[1].sprite.depth - a[1].sprite.depth);
        if (!found) return null;
        const [id, other] = found;
        return { id, name: capital(other.name), away: this.strikingDistance(other), person: this.people().find((one) => one.id === id) ?? null };
      },
      attacker: () => [...this.attacks.keys()].reverse().find((id) => this.canAttack(id)) ?? null,
      harm: (id, act) => this.harm(id, act),
      nearestMonster: () => this.nearestMonster(),
      monsterToCastAt: () => this.target ?? this.nearestMonster(),
      personUnder: (screen) => {
        const point = worldAt(screen);
        return this.peopleAtHand().sort((a, b) => b.sprite.depth - a.sprite.depth)
          .find(({ sprite }) => isOnPerson(point, sprite)) ?? null;
      },
      personInView: (screen) => {
        const point = worldAt(screen);
        return this.people().sort((a, b) => b.sprite.depth - a.sprite.depth).find(({ sprite }) => isOnPerson(point, sprite)) ?? null;
      },
      writeTo: (name) => this.chat.writeTo(name),
      confirm: (title, text, yes, act) => {
        this.guildQuestion?.element.remove();
        this.guildQuestion = this.ask(title, text, [[yes, act], ['No', () => {}]], 1);
      },
      askReport: (name) => this.chat.askReport(name),
      personAtHand: () => {
        const away = ({ sprite }: { sprite: Point }) => Math.hypot(sprite.x - this.avatar.x, sprite.y - this.avatar.y);
        return this.peopleAtHand().sort((a, b) => away(a) - away(b))[0] ?? null;
      },
      setDragging: (dragging) => { this.dragging = dragging; },
      setTyping: (typing) => this.setTyping(typing),
      worn: () => this.worn,
      notice: (text) => this.chat.notice(text),
    }, (message) => {
      if (message.type === 'move') this.maybeHeavy ||= this.mayOverload(message);
      if (message.type === 'purchase' || message.type === 'unstock' || message.type === 'collectGold') this.maybeHeavy = true;
      if (message.type === 'buy') {
        this.maybeHeavy ||= this.burden.weight + message.amount * kindOf(message).weight > this.burden.limit;
      }
      this.connection.send(message);
    }, this.music, this.sounds);
  }

  /** The server decides; this tells the player beforehand. */
  private whyNotBuild(site: Site): string | null {
    if ([...this.map.houses.values()].some(({ yours }) => yours)) return REFUSALS.housed;
    const people = [this.walker.tile, ...this.people().map(({ mover }) => mover.tile)];
    const obstacle = whyNotBuild(this.map, site, this.walker.tile, people, ({ x, y }) => [...this.items.values()].some(({ item: { place } }) => place.x === x && place.y === y));
    return obstacle && REFUSALS[obstacle];
  }

  private people(): (Person & Pick<Other, 'sprite' | 'mover'>)[] {
    return [...this.others].filter(([, { monster }]) => !monster)
      .map(([id, { name, title, sign, sprite, ghost, mover }]) => ({ id, name, title, sign, enemy: this.enemies.has(id), sprite, ghost, mover, poisoned: this.poisoned.has(id), crime: this.crimes.get(id) ?? null }));
  }

  private peopleAtHand(): (Person & Pick<Other, 'sprite'>)[] {
    return this.people().filter(({ mover }) => canReach(this.map, this.walker.tile, mover.tile));
  }

  private monsters(): [number, Other][] {
    return [...this.others].filter(([, { monster }]) => monster);
  }

  /** Whether that is a player whom this one may attack, by the land they both stand on or because of a war. */
  private canAttack(id: number): boolean {
    const other = this.others.get(id);
    return other !== undefined && !other.monster && !other.ghost && !this.ghost
      && ([this.walker, other.mover].every(({ tile }) => isLawless(this.map.map, tile)) || (this.enemies.has(id) && [this.walker, other.mover].every(({ tile }) => this.isExposed(tile))));
  }

  /** Whether there can be war on a tile. */
  private isExposed(tile: Point): boolean {
    const { town } = this.map.map;
    return !(town && contains(town, tile)) && !this.map.houseAt(tile);
  }

  private setCrime(id: number, crime: Crime | null): void {
    if (crime) this.crimes.set(id, crime);
    else this.crimes.delete(id);
    this.chat.mark(id, this.nameOf(id) ?? '', crime, this.enemies.has(id));
  }

  /** Does something that harms someone, but asks first if it would make the player a criminal and it has not meant to yet. */
  private harm(id: number, act: () => void): void {
    const isAnswer = performance.now() - (this.attacks.get(id) ?? -Infinity) < CRIME_MS;
    if (this.confirmedCrime || !this.canAttack(id) || this.crimes.has(id) || this.enemies.has(id) || isAnswer) {
      act();
      return;
    }
    const name = this.nameOf(id)!;
    this.crimeQuestion?.element.remove();
    this.crimeQuestion = this.ask('Attack an innocent?', `${name} is innocent. If you attack them, you are a criminal for ${CRIME_MS / 60_000} minutes: anyone may attack you, and you cannot go north or enter a house. If they die, they can report you for murder.`, [
      [`Attack ${name}`, () => { this.confirmedCrime = true; act(); }],
      ['No', () => {}],
    ], 1);
  }

  /** Lights a brazier for every wave that is beaten, all of them blue while the altar rests, and writes how it stands. */
  private showAltar(state: AltarState | null): void {
    this.altar = state;
    for (const image of this.altarFires) image.destroy();
    this.altarFires = [];
    const altar = this.map.map.altar;
    if (!state || !altar) return this.bars.setAltar(null);
    const { wave, left } = state;
    this.bars.setAltar(wave === 0 ? 'The altar rests' : wave > WAVES.length ? left > 0 ? 'The altar: the Withered King' : 'The altar: something stirs' : `The altar: wave ${wave} of ${WAVES.length}, ${left} left`);
    const lit = wave === 0 ? WAVES.length : wave - 1;
    this.altarFires = braziersOf(altar).slice(0, lit).flatMap((tile) => addFire(this, 'brazier', tileToScreen(tile), ART_SCALE, wave === 0 ? RESTING : undefined));
  }

  private askAtBorder(): void {
    if (this.borderQuestion?.element.isConnected) return;
    this.borderQuestion = this.ask('The Lawless Lands', 'Beyond this point anyone may attack you, and take all you carry if you die.', [
      ['Go on', () => {
        this.connection.send({ type: 'agree' });
        this.chat.notice('You may cross the bridge now.');
      }],
      ['Stay here', () => {}],
    ], 1);
  }

  /** Asks about one after the other. */
  private askAboutMurder([one, ...rest]: { id: number; name: string }[]): void {
    this.murderQuestion?.element.remove();
    if (!one) return;
    const answer = (yes: boolean) => () => {
      this.connection.send({ type: 'accuse', id: one.id, yes });
      this.askAboutMurder(rest);
    };
    this.murderQuestion = this.ask('Report a murder?', `${one.name} wounded you just before you died, although you were innocent. Do you report them for murder? Whoever has ${MURDERS} murders on the count is a murderer: anyone may attack them, and they cannot come into town.`, [
      [`Report ${one.name}`, answer(true)],
      ['Let them off', answer(false)],
    ], 1);
  }

  /** Remembers that another player attacked this one, and tells the player at the first blow. */
  private attackedBy(id: number): void {
    const now = performance.now();
    const last = this.attacks.get(id) ?? -Infinity;
    this.attacks.delete(id);
    this.attacks.set(id, now);
    if (now - last > CALM_MS) this.chat.notice(`${this.nameOf(id)} attacks you!${this.target === id ? '' : ' Press Y or double-click them to strike back.'}`);
  }

  private nearestMonster(): number | null {
    return this.monsters().sort((a, b) => this.strikingDistance(a[1]) - this.strikingDistance(b[1]))[0]?.[0] ?? null;
  }

  /** In steps. Whoever is behind a rock, however close, comes after all that are in plain view. */
  private strikingDistance(other: Other | undefined): number {
    if (!other) return 0;
    const { tile } = other.mover;
    const plain = hasLine(sightOf(this.map), this.walker.tile, tile) && this.map.houseAt(this.walker.tile) === this.map.houseAt(tile);
    return distance(this.walker.tile, tile) + (plain ? 0 : 1_000);
  }

  private nameOf(id: number): string | undefined {
    return id === this.id ? this.name : this.others.get(id)?.name;
  }

  private figure(id: number): Phaser.GameObjects.Sprite | undefined {
    return id === this.id ? this.avatar : this.others.get(id)?.sprite;
  }

  private vendorsAtHand(): Vendor[] {
    return [...this.map.houses.values()].flatMap(({ vendors = [] }) => vendors.filter((vendor) => canReach(this.open, this.walker.tile, vendor, SHOP_REACH)));
  }

  private placeVendors(house: number, vendors: Vendor[] = []): void {
    for (const sprite of this.vendors.get(house) ?? []) sprite.destroy();
    this.vendors.set(house, vendors.map((vendor) => {
      const { x, y } = tileToScreen(vendor);
      const sprite = this.addFigure('player', vendor.looks).setPosition(x, y).setDepth(y).setTint(this.plainColour(vendor.looks));
      if (this.drawn.has('player')) sprite.play(`player-idle-${vendor.direction}`);
      return sprite;
    }));
  }

  private residentAtHand(who: Resident): boolean {
    const at = this.map[who];
    return at !== null && canReach(this.map, this.walker.tile, at, SHOP_REACH);
  }

  private addResident(who: Resident, look: Look = who as Exclude<Resident, 'forester' | 'hermit'>, looks = FORESTER): void {
    if (this.map[who]) this.addStanding(this.map[who], look, looks);
  }

  /** Someone who never moves. */
  private addStanding(tile: Point, look: Look, looks: Looks, worn: Worn = []): void {
    const at = tileToScreen(tile);
    const sprite = this.addFigure(look, looks, worn).setPosition(at.x, at.y).setDepth(at.y);
    const facing = directionToward(tileToScreen({ x: 0, y: 1 }))!; // towards the door
    if (this.drawn.has(look)) sprite.play(`${look}-idle-${facing}`);
  }

  /** Gives a figure the colour it should have now: its own, that of the target, or that of a ghost. */
  private colour(id: number): void {
    const other = this.others.get(id);
    const ghost = other?.ghost ?? this.ghost;
    this.figure(id)?.setTint(id === this.target ? TARGET_TINT : this.poisoned.has(id) ? POISON_TINT : ghost ? 0xffffff : other?.golden ? GOLDEN_TINT : figureOf(other?.look ?? 'player').tint ?? this.plainColour(other ? other.looks : this.looks))
      .setAlpha(ghost || (!other && this.hidden) ? GHOST_ALPHA : 1);
  }

  private setPoisoned(id: number, poisoned: boolean): void {
    if (poisoned) this.poisoned.add(id);
    else this.poisoned.delete(id);
    this.colour(id);
    if (id === this.id) {
      this.inventory.poisoned = poisoned;
      if (this.ownHealth) this.bars.showOwn(this.ownHealth.health, this.ownHealth.maximum, this.badlyHurt, poisoned);
    } else if (id === this.target && this.foeHealth?.id === id) {
      this.bars.showFoe(this.others.get(id)?.name ?? 'Target', this.foeHealth.health, this.foeHealth.maximum, poisoned);
    }
  }

  /** People without art are plain shapes in the colour of their top. All others come in their own colours. */
  private plainColour(looks?: Looks): number {
    return looks && !this.drawn.has('player') ? LOOKS.dye[looks.topDye] : 0xffffff;
  }

  /** Ghosts see the world in grey. */
  private setGhost(ghost: boolean): void {
    this.ghost = ghost;
    this.ghostPanel.setGhost(ghost);
    document.querySelector('#game')!.classList.toggle('grey', ghost);
    this.colour(this.id);
  }

  /** Something that concerns only the player. */
  private showCast(id: number, spot: Point): void {
    this.fishing.cast(id, spot, performance.now());
    this.hearAt(spot, 'cast', CAST_MS, id === this.id);
  }

  private hear(sound: Sound): void {
    this.sounds.sounds.play(sound, { own: true }, performance.now());
  }

  /** Something at this tile. */
  private hearAt(tile: Point, sound: Sound, wait = 0, own = false): void {
    const side = tileToScreen(tile).x - tileToScreen(this.walker.tile).x;
    this.sounds.sounds.play(sound, { away: distance(this.walker.tile, tile), side, wait, own }, performance.now());
  }

  /** Something at someone. Whoever is not in view is not heard. */
  private hearOf(id: number, sound: Sound, wait = 0, own = false): void {
    const tile = id === this.id ? this.walker.tile : this.others.get(id)?.mover.tile;
    if (tile) this.hearAt(tile, sound, wait, own || id === this.id);
  }

  private showSwing({ id, direction, target, damage, shot, blocked, move }: Extract<ServerMessage, { type: 'swing' }>): void {
    const now = performance.now();
    const look = this.others.get(id)?.look ?? 'player';
    // The drake began to breathe before.
    if (!shot || look !== 'drake') this.swings.set(id, { action: shot && look === 'player' ? 'shoot' : 'strike', direction });
    if (target === this.id && id > 0 && this.others.has(id) && !this.others.get(id)!.monster) this.attackedBy(id);
    else if (target === this.id && damage > 0) {
      const foe = this.others.get(id);
      if (foe && now - this.lastHurtAt > CALM_MS) this.chat.notice(`${capital(foe.name)} hits you!`);
      this.lastHurtAt = now;
    }
    const [from, to] = [this.figure(id), this.figure(target)];
    if (!to) return;
    const foe = this.others.get(id)?.monster;
    const { up } = figureOf(this.others.get(target)?.look ?? 'player');
    let wait = shot ? ARROW_MS : 150;
    if (shot && from && foe) {
      this.magic.end(id);
      wait = this.magic.show('fireball', { x: from.x, y: from.y - (look === 'drake' ? MOUTH : 0), depth: from.depth }, to, up);
      this.arrivals.set(target, now + wait);
    } else if (shot && from) {
      const chest = HEAD_HEIGHT / 2;
      const arrow = this.add.image(from.x, from.y - chest, this.textures.exists('arrow-art') ? 'arrow-art' : 'arrow', 'flight').setDepth(Math.max(from.depth, to.depth) + 1)
        .setRotation(Math.atan2(to.y - from.y, to.x - from.x));
      this.tweens.add({ targets: arrow, x: to.x, y: to.y - up / 2, duration: ARROW_MS, onComplete: () => arrow.destroy() });
      this.arrivals.set(target, now + ARROW_MS);
    }
    const blow = blowOf((id === this.id ? this.worn : this.others.get(id)?.worn) ?? [], foe);
    for (const [sound, at] of strokeOf({ damage, shot, blocked, move }, blow, wait, foe)) this.hearOf(sound === 'bow' ? id : target, sound, at, id === this.id);
    const kind = damage > 0 ? 'hurt' : blocked ? 'block' : 'miss';
    this.bars.float({ hurt: String(damage), block: 'blocked', miss: 'miss' }[kind], kind, { x: to.x, y: to.y - up }, wait);
    if (!move) return;
    this.magic.showMove(move, target, to, up, wait);
    this.bars.float(MOVES[move].name, 'move', { x: to.x, y: to.y - up - 14 }, wait);
  }

  private showBreath({ id, direction, target }: Extract<ServerMessage, { type: 'breath' }>): void {
    this.swings.set(id, { action: 'shoot', direction });
    this.magic.begin(id, 'fireball');
    this.hearOf(id, 'breath');
    // Its fire ends the glow, but does not come if whom it looked at is gone.
    this.time.delayedCall(MONSTERS.drake.breath.drawMs + 500, () => this.magic.end(id));
    const now = performance.now();
    if (target !== this.id || now - this.warnedAt < WARN_MS) return;
    this.warnedAt = now;
    this.chat.notice(`${capital(this.nameOf(id) ?? 'the drake')} draws breath to burn you! Get behind a tree or a rock.`);
  }

  private showSpell({ id, spell, target, direction, result, amount }: Extract<ServerMessage, { type: 'spell' }>): void {
    const { name } = SPELLS[spell];
    const { heals, cures, poisons } = kindOfSpell(spell);
    this.magic.end(id);
    this.swings.set(id, { action: 'strike', direction });
    if (id === this.id) {
      if (target === this.id) this.inventory.firstSteps.did('castHeal');
      if (this.others.get(target)?.monster === 'skeleton') this.inventory.firstSteps.did('castAt');
      if (result === 'fails') this.chat.notice(`Your ${name} fails.`);
    }
    if (heals && result === 'works' && [id, target].includes(this.id)) {
      this.chat.notice(`${id === this.id ? `Your ${name}` : `The ${name} of ${this.nameOf(id) ?? 'someone'}`} gives back ${amount} health.`);
    }
    if (target === this.id && id !== this.id && !isForPeople(spell) && result !== 'fails') this.attackedBy(id);
    const [from, to] = [this.figure(id), this.figure(target)];
    if (result === 'fails') {
      this.hearOf(id, 'fizzle');
      if (from) this.bars.float('fails', 'miss', { x: from.x, y: from.y - HEAD_HEIGHT }, 0);
      return;
    }
    if (!to) return;
    const { up } = figureOf(this.others.get(target)?.look ?? 'player');
    const wait = this.magic.show(spell, from, to, up);
    this.hearOf(target, result === 'misses' ? 'miss' : spell, wait, id === this.id);
    this.arrivals.set(target, performance.now() + wait);
    if (poisons && result === 'works' && !this.poisoned.has(target)) return; // which the message about the poison says
    const [text, kind] = result === 'misses' ? ['miss', 'miss'] as const : poisons ? ['poisoned', 'poison'] as const : cures ? ['cured', 'heal'] as const : heals ? [`+${amount}`, 'heal'] as const : [String(amount), 'hurt'] as const;
    this.bars.float(text, kind, { x: to.x, y: to.y - up }, wait);
  }

  /** Shows a figure falling dead. The one it was goes on as a ghost, or is gone. */
  private fall(id: number): void {
    this.hearOf(id, id === this.id ? 'youdie' : 'falls', Math.max(0, (this.arrivals.get(id) ?? 0) - performance.now()));
    const other = this.others.get(id);
    const [from, mover, look] = [this.figure(id), other?.mover ?? this.walker, other?.look ?? 'player'];
    if (!from || !this.drawn.has(look)) return;
    const { looks, worn } = other ?? { looks: this.looks, worn: this.worn };
    const sprite = this.addFigure(look, looks, worn).setPosition(from.x, from.y).setDepth(from.depth);
    if (other?.golden) gild(sprite);
    sprite.setTint(from.tintTopLeft);
    const fallen = { sprite, look, lies: () => {} };
    this.falling.add(fallen);
    // Not before the arrow that does it has arrived.
    const wait = Math.max(0, (this.arrivals.get(id) ?? 0) - performance.now());
    const lies = () => {
      this.falling.delete(fallen);
      fallen.lies();
      sprite.destroy();
    };
    if (this.textures.exists(`${look}-lie`)) {
      const { up } = figureOf(look);
      this.layDown(sprite.setTexture(`${look}-lie`, mover.direction * FRAMES_PER_ROW), look).setAngle(0).setY(from.y - up / 2);
      this.tweens.add({ targets: sprite, angle: 90, y: from.y, delay: wait, duration: TIP_MS, ease: 'Quad.easeIn', onComplete: lies });
      return;
    }
    sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, lies);
    sprite.playAfterDelay(`${look}-die-${mover.direction}`, wait);
  }

  /** On its side, around the middle of its body. */
  private layDown(image: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite, look: Look): typeof image {
    const { feet, up } = figureOf(look);
    return image.setDisplayOrigin(feet.x, feet.y - up / 2).setAngle(90);
  }

  /** Lets whoever is just falling dead there come to lie where its corpse is. */
  private showCorpse(image: Phaser.GameObjects.Image, look: Look): void {
    const [fallen] = [...this.falling].filter((one) => one.look === look)
      .map((one) => ({ one, away: Math.hypot(one.sprite.x - image.x, one.sprite.y - image.y) }))
      .filter(({ away }) => away < FALL_RANGE).sort((a, b) => a.away - b.away);
    if (!fallen) return;
    image.setVisible(false);
    fallen.one.lies = () => { if (image.active) image.setVisible(true); };
    this.tweens.add({ targets: fallen.one.sprite, x: image.x, y: image.y, duration: 150 });
  }

  private showLifeOffer(name: string | null): void {
    this.lifeOffer?.element.remove();
    this.lifeOffer = null;
    if (name === null) return;
    const answer = (yes: boolean) => {
      this.connection.send({ type: 'answer', yes });
      this.showLifeOffer(null);
    };
    this.lifeOffer = this.ask('Return to life', `${name} wants to bring you back to life. It takes 10 seconds, and you must stay close.`, [
      ['Return to life', () => answer(true)],
      ['No', () => answer(false)],
    ], 0);
    this.chat.notice(`${name} wants to bring you back to life.`);
  }

  /** Asks something that the player may answer at any time. To close the window is the last answer. The keyboard is on the one at `focus`. */
  private ask(title: string, text: string, answers: Answer[], focus: number): ItemWindow {
    const choose = (act: () => void) => () => {
      asked.element.remove();
      act();
    };
    const asked = new ItemWindow(document.querySelector<HTMLElement>('#windows')!, title, choose(answers.at(-1)![1]), this.closing.signal);
    const question = document.createElement('p');
    question.textContent = text;
    const buttons = answers.map(([label, act], i) => {
      const button = document.createElement('button');
      button.type = 'button';
      if (i === 0) button.className = 'primary';
      button.textContent = label;
      button.addEventListener('click', choose(act));
      return button;
    });
    asked.content.className = 'life';
    asked.content.append(question, ...buttons);
    asked.moveTo(window.innerWidth / 2 - 156, 140);
    buttons[focus]!.focus();
    return asked;
  }

  /** Every place of a kind the character can work at from here, the frontmost first. */
  private workplacesAtHand(kind: Workplace): Point[] {
    return this.placesAtHand((tile) => this.map.workplaceAt(tile) === kind);
  }

  private breakablesAtHand(): Point[] {
    return this.placesAtHand((tile) => {
      const kind = this.map.breakableAt(tile);
      return kind !== null && !this.mapView.isBroken(tile) && (kind !== 'chest' || distance(this.walker.tile, tile) === 1);
    });
  }

  private placesAtHand(fits: (tile: Point) => boolean): Point[] {
    const { x, y } = this.walker.tile;
    return tilesIn({ x: x - 2, y: y - 2, width: 5, height: 5 })
      .filter((tile) => fits(tile) && canWorkOn(this.map, this.walker.tile, tile))
      .sort((a, b) => (b.x + b.y) - (a.x + a.y));
  }

  private nearest(tiles: Point[]): Point | null {
    const { x, y } = this.walker.tile;
    const away = (tile: Point) => Math.hypot(tile.x - x, tile.y - y);
    return [...tiles].sort((a, b) => away(a) - away(b))[0] ?? null;
  }

  /** Whether the character may be unable to walk after a move, so that walking on must wait for the answer. */
  private mayOverload({ id, amount, to }: ClientMessage & { type: 'move' }): boolean {
    if (to.in === 'ground' || to.in === 'bank') return false;
    const item = this.items.get(id)?.item ?? this.inventory.get(id);
    // What is in a bag, and so its weight, is not known here.
    return !item || kindOf(item).bag === true
      || this.burden.weight + amount * kindOf(item).weight > this.burden.limit;
  }

  private showItem(item: ItemView): void {
    const { place } = item;
    if (place.in !== 'ground') {
      this.removeFromGround(item.id);
      this.inventory.show(item);
      return;
    }
    this.removeItem(item.id);
    const at = tileToScreen(place);
    const { corpse } = item;
    const look = corpse?.of === 'person' ? 'player' : corpse?.of;
    const image = corpse && look && this.drawn.has(look)
      ? (this.textures.exists(`${look}-lie`)
        ? this.layDown(this.add.image(at.x, at.y, `${look}-lie`, corpse.direction * FRAMES_PER_ROW), look)
        : this.addFigure(look, corpse.looks, corpse.worn).setPosition(at.x, at.y).setTexture(...this.frameOf(look, 'die', (corpse.direction + 1) * FRAMES_PER_ROW - 1))
          .setDisplayOrigin(figureOf(look).feet.x, figureOf(look).feet.y)).setDepth(at.y - 0.6)
      : this.furnitureImage(item, at) ?? this.smallImage(item);
    if (corpse?.golden) gild(image);
    if (look) this.showCorpse(image, look);
    this.items.set(item.id, { item: { ...item, place }, image });
    this.layOut(place);
  }

  private furnitureImage({ kind, turned = 0 }: ItemView, at: Point): Phaser.GameObjects.Image | null {
    const { furniture } = kindOf({ kind });
    return furniture ? this.mapView.addPicture(`${furniture}_${'NESW'[turned]}`, at)?.setDepth(at.y) ?? null : null;
  }

  private furnitureAt({ x, y }: Point): ItemView | null {
    for (const { item } of this.items.values()) if (item.place.x === x && item.place.y === y && kindOf(item).furniture) return item;
    return null;
  }

  /** Puts the small things on a tile onto the floor there, or onto the furniture. */
  private layOut(tile: Point): void {
    const at = tileToScreen(tile);
    const isRaised = this.furnitureAt(tile) !== null;
    for (const { item, image } of this.items.values()) {
      if (item.place.x !== tile.x || item.place.y !== tile.y || item.corpse || kindOf(item).furniture) continue;
      // Spread a little by id, so that several items on one tile can be told apart.
      image.setPosition(at.x + ((item.id * 7) % 5 - 2) * 4, at.y + ((item.id * 3) % 5 - 2) * 2 - (isRaised ? ON_TOP : 0)).setDepth(at.y + (isRaised ? 0.5 : -0.5));
    }
  }

  /** The picture of an item, drawn when the first of its kind, material and magic comes into view. */
  private smallImage({ kind, material, properties }: ItemView): Phaser.GameObjects.Image {
    const key = `item-${kind}-${material ?? 'plain'}${properties ? '-magic' : ''}`;
    if (!this.textures.exists(key)) {
      const texture = this.textures.addCanvas(key, drawItem({ kind, material, properties }))!;
      if (properties) {
        const frames = EDGE.map((_, step) => texture.add(step, 0, step * EDGED_SIZE, 0, EDGED_SIZE, EDGED_SIZE)!.name);
        this.anims.create({ key, frames: frames.map((frame) => ({ key, frame })), frameRate: EDGE.length, repeat: -1 });
      }
    }
    if (!properties) return this.add.image(0, 0, key);
    const sprite = this.add.sprite(0, 0, key, 0);
    return matchMedia('(prefers-reduced-motion: reduce)').matches ? sprite : sprite.play(key);
  }

  private removeItem(id: number): void {
    this.inventory.remove(id);
    this.removeFromGround(id);
  }

  private removeFromGround(id: number): void {
    const entry = this.items.get(id);
    if (!entry) return;
    entry.image.destroy();
    this.items.delete(id);
    if (kindOf(entry.item).furniture) this.layOut(entry.item.place);
  }

  /** The item drawn at a point of the world, the frontmost first. Those under a roof cannot be seen. */
  private itemAt({ x, y }: Point): ItemView | null {
    const building = this.map.buildingAt(this.walker.tile);
    let found: GroundItem | null = null;
    for (const entry of this.items.values()) {
      const { item, image } = entry;
      const { side, up, down } = item.corpse ? CORPSE_SIZE : kindOf(item).furniture ? FURNITURE_SIZE : { side: ART_SIZE / 2, up: ART_SIZE / 2, down: ART_SIZE / 2 };
      if (Math.abs(image.x - x) > side || y < image.y - up || y > image.y + down) continue;
      const roof = this.map.buildingAt(item.place);
      if (roof && roof !== building) continue;
      if (!found || image.depth >= found.image.depth) found = entry;
    }
    return found?.item ?? null;
  }

  private headOf(id: number) {
    const sprite = this.figure(id);
    return sprite ? this.toScreen({ x: sprite.x, y: sprite.y - HEAD_HEIGHT }) : null;
  }

  private toScreen({ x, y }: Point): Point {
    const view = this.cameras.main.worldView;
    return { x: (x - view.x) * ZOOM, y: (y - view.y) * ZOOM };
  }

  private show(sprite: Phaser.GameObjects.Sprite, mover: Walker | Follower, id: number, look: Look) {
    const at = tileToScreen(mover.position);
    sprite.setPosition(at.x, at.y).setDepth(at.y);
    if (!this.drawn.has(look)) return;
    const swing = this.swings.get(id);
    if (swing) {
      const key = `${look}-${swing.action}-${swing.direction}`;
      const begun = sprite.anims.getName() === key;
      if (!begun || sprite.anims.isPlaying) {
        // Also while it walks, or a blow on arrival would not be seen. Its steps keep their own direction.
        if (!mover.moving) mover.direction = swing.direction;
        if (!begun) sprite.play(key);
        return;
      }
      this.swings.delete(id);
    }
    const work = this.working.get(id);
    let action: Action = 'idle';
    if (mover.moving) action = mover.running && 'run' in SHEETS[look] ? 'run' : 'walk';
    else if (work) {
      mover.direction = work.direction;
      if (!work.spot) action = 'work'; // whoever fishes stands still
    }
    sprite.play(`${look}-${action}-${mover.direction}`, true);
    if (!work || action !== 'work') return;
    const hit = sprite.anims.currentFrame!.index >= HIT_FRAME;
    if (hit && !work.hit) {
      const struck = this.bursts.strike(mover.tile, work.direction, work.tool?.kind);
      if (struck) this.hearOf(id, STROKES[struck]);
    }
    work.hit = hit;
  }

  /** Shows what someone wears. Those who work hold their tool, if any, and nothing else. */
  private dress(id: number): void {
    const sprite = this.figure(id);
    if (!(sprite instanceof PersonSprite)) return;
    const worn = (id === this.id ? this.worn : this.others.get(id)!.worn) ?? [];
    const work = this.working.get(id);
    sprite.wear(work ? [...worn.filter(({ kind }) => !['left', 'right'].includes(kindOf({ kind }).slot!)), ...(work.tool ? [work.tool] : [])] : worn);
  }

  /** Draws a person in view for the paperdoll, facing the viewer. Returns what it wears, or null if it is not in view. */
  private drawFigure(id: number, canvas: HTMLCanvasElement): Worn | null {
    const { looks, worn = [] }: Pick<Other, 'looks' | 'worn'> = id === this.id ? { looks: this.looks, worn: this.worn } : this.others.get(id) ?? {};
    if (!looks) return null;
    this.drawLooks(looks, worn, canvas);
    return worn;
  }

  private drawLooks(looks: Looks, worn: Worn, canvas: HTMLCanvasElement): void {
    const context = canvas.getContext('2d')!;
    if (this.drawn.has('player')) {
      const picture = this.textures.get(PEOPLE).getSourceImage() as HTMLImageElement;
      drawPerson(context, picture, this.cache.json.get(PEOPLE) as Places, looks, worn, 1, { x: 44, y: 46 });
    } else {
      context.fillStyle = cssOf(LOOKS.dye[looks.topDye]);
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  /** The texture and frame that show a figure. */
  private frameOf(look: Look, sheet: Sheet, frame: number): [texture: string, frame: string | number] {
    return look === 'player' ? [PEOPLE, `${BODY}/${SHEETS.player[sheet as keyof typeof SHEETS.player]}/${frame}`] : [`${look}-${sheet}`, frame];
  }

  private addFigure(look: Look, looks = looksFrom(0), worn: Worn = []): Phaser.GameObjects.Sprite {
    return this.drawn.has(look)
      ? (look === 'player' ? new PersonSprite(this, looks, worn) : this.add.sprite(0, 0, `${look}-idle`)).setDisplayOrigin(figureOf(look).feet.x, figureOf(look).feet.y)
        .setScale(figureOf(look).scale ?? 1).setTint(figureOf(look).tint ?? 0xffffff)
      : this.add.sprite(0, 0, 'stand-in').setOrigin(0.5, 1).setScale(figureOf(look).up / PERSON.up);
  }

  private readIntent(): Step | null {
    const direction = this.keyboardDirection() ?? this.pointerDirection();
    const heavy = this.burden.weight > this.burden.limit;
    const stuck = direction !== null && heavy;
    if (stuck && !this.stuck) {
      this.chat.notice('You are carrying too much to walk. Drop something first.');
    }
    this.stuck = stuck;
    if (direction === null || heavy || this.maybeHeavy) return null;
    return { direction, run: this.keys.SHIFT.isDown };
  }

  private keyboardDirection(): Direction | null {
    const { W, A, S, D } = this.keys;
    const right = Number(D.isDown) - Number(A.isDown);
    const down = Number(S.isDown) - Number(W.isDown);
    return directionToward({ x: right * TILE_WIDTH, y: down * TILE_HEIGHT });
  }

  private pointerDirection(): Direction | null {
    const pointer = this.input.activePointer;
    if (!pointer.isDown || this.dragging) return null;
    return this.wayTo(pointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2);
  }

  /** Which way the character walks to a point of the world, or null if it is there already. */
  private wayTo(target: Point): Direction | null {
    const offset = { x: target.x - this.avatar.x, y: target.y - this.avatar.y };
    const onOwnTile =
      Math.abs(offset.x) / TILE_WIDTH + Math.abs(offset.y) / TILE_HEIGHT < 0.5;
    return onOwnTile ? null : directionToward(offset);
  }

  private createAnimations() {
    if (this.textures.exists(PEOPLE) && this.cache.json.exists(PEOPLE)) cutPieces(this, this.cache.json.get(PEOPLE) as Places);
    for (const look of Object.keys(SHEETS) as Look[]) {
      const sheets = Object.keys(SHEETS[look]) as Sheet[];
      if (!sheets.every((sheet) => { const [texture, frame] = this.frameOf(look, sheet, 0); return this.textures.exists(texture) && this.textures.get(texture).has(String(frame)); })) continue;
      this.drawn.add(look);
      for (const action of look === 'player' ? [...sheets, 'work' as const] : sheets) {
        let [first, last] = FRAMES[action] ?? [0, FRAMES_PER_ROW - 1];
        if (action === 'shoot' && ANIMALS[look]) [first, last] = [0, FRAMES_PER_ROW - 1];
        else if (action === 'strike' && ANIMALS[look]) [first, last] = LUNGE.frames;
        else if (action === 'strike' && look !== 'player') last -= 1; // whose slash begins sooner
        const frames = Array.from({ length: last - first + 1 }, (_, i) => first + i);
        if ((action === 'strike' || action === 'shoot') && !ANIMALS[look]) {
          for (let i = look === 'player' ? RECOVERY[action] : UNDEAD_RECOVERY; i < FRAMES_PER_ROW; i++) frames.push(i);
        }
        for (let row = 0; row < 8; row++) {
          this.anims.create({
            key: `${look}-${action}-${row}`,
            frames: frames.map((each) => {
              const [key, frame] = this.frameOf(look, action === 'work' ? 'strike' : action, row * FRAMES_PER_ROW + each);
              return { key, frame };
            }),
            frameRate: action === 'strike' && ANIMALS[look] ? LUNGE.rate : action === 'shoot' && ANIMALS[look] ? BREATH_RATE : FRAME_RATES[action],
            repeatDelay: action === 'work' ? WORK_PAUSE_MS : 0,
            repeat: ['strike', 'shoot', 'die'].includes(action) ? 0 : -1,
          });
        }
      }
    }
  }

  private drawTextures() {
    const g = this.make.graphics({}, false);
    g.fillStyle(0xffffff).fillEllipse(TILE_WIDTH / 2, 22, 20, 44);
    g.generateTexture('stand-in', TILE_WIDTH, 44).clear();
    g.fillStyle(0xb98a52).fillRect(0, 1, 13, 1).fillStyle(0xd8dae0).fillRect(11, 0, 3, 3).fillStyle(0xefe6d2).fillRect(0, 0, 3, 3);
    g.generateTexture('arrow', 14, 3).clear();
    g.fillStyle(0xffffff).fillRect(0, 0, 1, 1);
    g.generateTexture('chip', 1, 1);
    this.textures.get('arrow').add('flight', 0, 0, 0, 14, 3);
    g.clear().fillStyle(0x4f2e17).fillRect(9, 8, 4, 20).fillStyle(0x7a4a26).fillRect(10, 8, 2, 20)
      .fillStyle(0x1c1410).fillRect(0, 1, 22, 13).fillStyle(0xb98a52).fillRect(1, 2, 20, 11).fillStyle(0xdcb27a).fillRect(1, 2, 20, 2)
      .fillStyle(0x4f2e17).fillRect(4, 6, 14, 1).fillRect(4, 9, 10, 1);
    g.generateTexture('sign', 22, 28);
    const { x, y, width, height } = ARROW_CUT;
    if (this.textures.exists('arrow-art')) this.textures.get('arrow-art').add('flight', 0, x, y, width, height);
    g.destroy();
  }
}

function capital(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}

function isOnPerson(point: Point, feet: Point, look: Look = 'player'): boolean {
  const { side, up } = figureOf(look);
  return Math.abs(point.x - feet.x) <= side && point.y >= feet.y - up && point.y <= feet.y + 6;
}
