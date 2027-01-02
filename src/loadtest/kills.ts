/**
 * Usage: node src/loadtest/kills.ts [kills, 20 by default]
 * Kills the server again and again while bots move, make, sell, trade, build, fight, die and loot, each time at
 * a random moment, and checks what was saved. Nothing uses up the bows on the ground or makes or uses up the
 * plate tunics here, so their numbers must never change. Pairs of bots exchange two plate tunics over and
 * over: a trade saved half done would leave both with one of them. Each fighter carries a bow with its
 * own name on it, which shows whether a death was saved half done. No bot can mine, smith or sell steelstone, so
 * recycling must leave as much of it as before: as ingots or, twice as many, still in the rapiers.
 * Builders put up a house and take it down, over and over: the deeds they have left tell what must be left of their logs and ingots.
 * Pairs sell each other a house for all the gold they have, over and over: whoever has the house has no gold, and the other has all of it.
 * Keepers put helms and gold into a bag in a house and take them out, and its owner fixes and releases what lies there: every helm stays one, in that house. They pay the upkeep too, as the gold log says.
 * The owner also sells them at a vendor there, sets prices, takes them back and collects the gold, and the friend buys them. The vendors owe some days of their fee, or will soon.
 * The friend rents a spot in the same house and sells there too, the owner gives notice, offers the spot again and collects the rent. The first agreements end one after the other.
 * Menders write repair contracts on cloth and repair swords with them: contracts, cloth, ingots and swords must always add up.
 * Fillers hand in daggers for orders, one by one: each dagger is still there or counted once, and each order that is gone was paid once.
 * Neglected houses collapse one after the other: each stands with its things fixed, or is gone and all of them lie there, also what its vendor had.
 * Others fight the champion of the altar, who comes with little health: for each of his trophies there must be all the starmetal and gold that he leaves.
 * Pairs hunt treasure: every map that is gone must have given its digger one chest, and every sheet of paper is still one or has become a map.
 * Robbers attack, kill, rob and report each other in the Lawless Lands: whatever they had is still with one of them or in a corpse, and nobody has more murders on the count than were reported.
 * Everyone founds, joins and leads guilds that fight wars, and nobody leaves one: each must have been paid for, have one leader and hold nobody twice, and every war won is one lost.
 * Some fighters hunt deer and hungry wolves. Corpses show when each animal died, so the herds can be worked out from them.
 */
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { ShardDatabase } from '../server/database.ts';
import { reportGold } from '../server/gold.ts';
import { CORPSE_MS, GROUND_MS, type ItemRecord } from '../server/items.ts';
import { loadMap } from '../server/load-map.ts';
import { HUNGRY_LEASH } from '../server/monsters.ts';
import { HERD, HERD_REGROW_MS, Resources, type ResourceRecord } from '../server/resources.ts';
import { createTestDatabase } from '../server/test-database.ts';
import { character } from '../server/test-people.ts';
import { createSessions } from '../server/test-sessions.ts';
import { SPOILS } from '../shared/altar.ts';
import { recycled, repairCost } from '../shared/crafting.ts';
import { BANK_ITEMS, ITEM_KINDS, newDurability, type ItemKind, type Order } from '../shared/items.ts';
import { STURDY, payFor } from '../shared/orders.ts';
import { DAY_MS, DEEDS, FEE, HOUSE_NEEDS, HOUSE_SIZES, Land, NEGLECT_MS, UPKEEP, WEEK_MS, doorstepOf, whyNotBuild, yardOf, type Site } from '../shared/houses.ts';
import { GUILD_COST, MOST_MEMBERS, MOST_OFFICERS, MOST_WARS, WAR_GOAL } from '../shared/guilds.ts';
import { FADE_MS } from '../shared/lawless.ts';
import { looksFrom } from '../shared/looks.ts';
import type { Point } from '../shared/tiles.ts';
import { contains, tilesIn } from '../shared/world-map.ts';
import { distance } from '../shared/world.ts';
import { findTown, newKept, newTally } from './life.ts';
import { newTalk } from './talk.ts';
import { SHEETS, equipCamp, equipRobber, equipSlayer, feud, isNearLair, robber, robberSkills, planCamps, planSouth, seekerBody, seekerSkills, slayer } from './village.ts';
import { Players, botName, huntingGrounds, spreadOut } from './run.ts';

const TRADERS = 20;
/** Of those. */
const FOUNDERS = 8;
const FUNDS = 20 * GUILD_COST;
/** Of the others, a quarter lives by the forge, a quarter at the shop, a quarter at the bank and a quarter on the square. */
const BOTS = 140;
/** Besides those: warriors among skeletons, most of them about to die. The last are ghosts at the healer's. */
const FIGHTERS = 80;
const GHOSTS = 20;
/** Of the fighters, those who hunt in the two woods with deer. */
const HUNTERS = 20;
const ALL = BOTS + FIGHTERS;
/** After all others. */
const BUILDERS = 20;
/** After those, in pairs: the owner of a house and a friend. */
const KEEPERS = 20;
/** After those, at the anvil, with so much cloth and so many worn swords each. */
const MENDERS = 10;
/** After those, in pairs, one who digs and one who opens. */
const SEEKERS = 20;
/** After those. */
const ROBBERS = 12;
/** After those. */
const SLAYERS = 8;
/** After those, of two guilds in turn that are at war from the beginning. */
const ENEMIES = 16;
/** After those, in pairs: the owner of a house and who buys it. */
const SELLERS = 10;
const HOUSE_PRICE = 1_000;
/** After those, at the shopkeeper, with so many orders and all the daggers for them in a bag. Every other one has hard orders. */
const FILLERS = 10;
const ORDERS = 8;
const fillerOrder = (i: number): Order => {
  const asked = { kind: 'dagger' as const, amount: 10, ...(i % 2 && { exceptional: true as const }) };
  return { ...asked, filled: 0, pays: payFor(asked) };
};
/** Of the champion, so that he falls close to a kill. */
const HEALTH = 60;
/** Which no robber has a use for, of each. */
const LOCKS = 5;
/** With which every other one begins, so that one more makes it a murderer. */
const PAST = 4;
const MAPS = 12;
const CLOTH = 90;
const SWORDS = 60;
const HELMS = 12;
/** Of each keeper. */
const PURSE = 3_000;
/** A week is owed at the start, and it will not be long enough to lose the house. */
const PAID = -WEEK_MS;
/** Houses that nobody pays for. One falls after the other. */
const RUINS = 20;
const FALL_EVERY_MS = 2_500;
/** What the vendor in each neglected house has. */
const TILL = 40;
/** Until when the fee of each vendor of the keepers is paid at the start. */
const feePaid = (i: number) => (i + 1) * 4_000 - (i % 5) * DAY_MS;
/** One agreement in each house of the keepers from the beginning, with a day to pay soon and an end a little later. */
const RENT = 7;
const LEASED = 100;
const leaseAt = (i: number, { x, y }: Point, renter: number) => ({ ...vendorAt(KEEPERS / 2 + RUINS + i, x + 2, y + 2, (i + 1) * 2_000), renter, rent: RENT, ends: (i + 1) * 4_000 + 1_000 });
const vendorAt = (i: number, x: number, y: number, paid: number) => ({ id: i + 1, name: 'Vendor', looks: looksFrom(i), direction: 0 as const, x, y, idle: false, paid, sales: [] });
/** What each builder begins with. */
const STOCK = { deeds: 110, logs: 10_000, ingots: 5_000 };
/** Of steelstone, for each bot that works. */
const RAPIERS = 3;
const MENDING = repairCost('sword');
const PIECES = recycled({ kind: 'rapier' })!.amount;
/** Much more often than in the game, and each part written slowly, so that most kills hit a half-written snapshot. */
const SNAPSHOT_MS = 100;
const PART_SECONDS = 0.03;

const kills = Number(process.argv[2] ?? 20);
const map = await loadMap();
const open = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.isOpen(tile));
const hunting = map.spawnAreas.find((area) => area.hunting)!.hunting!.ground;
const square = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
const town = findTown(map);
const STARTS = ['smithy', 'shop', 'home', 'bank'] as const;
/** Whether no monster lives within so many tiles, which is further than they see. */
const south = planSouth(map);
const isCalm = (home: Point, away = 25) => !isNearLair(south, home) && map.spawnAreas.every((area) => tilesIn(area).every((tile) => distance(tile, home) > away));
/** Places that can all have their house at once, with someone before each door. */
const sites: Site[] = [];
const land = new Land(map);
const corners = open.filter(({ x, y }) => x % 2 === 0 && y % 2 === 0);
// Nobody lives in the neglected ones, so they may stand closer to monsters.
for (const [i, tile] of [...corners.filter((tile) => isCalm(tile, 15)), ...corners.filter((tile) => !isNearLair(south, tile))].entries()) {
  if (sites.length === BUILDERS + KEEPERS / 2 + SELLERS / 2 + RUINS) break;
  const site: Site = { ...tile, size: sites.length % 2 ? 'medium' : 'small', design: sites.length % 3 ? 'log' : 'stone', door: 'S' };
  if (!map.isOpen(standFor(site)) || sites.some((other) => contains(yardOf(other), standFor(site))) || whyNotBuild(land, site, standFor(site), sites.map(standFor), () => false)) continue;
  sites.push(site);
  land.put({ ...site, id: i, name: '', builder: '', open: false });
}
/** Where the houses of the keepers stand from the beginning. */
const homesteads = sites.splice(BUILDERS, KEEPERS / 2);
/** And those of the sellers. */
const estates = sites.splice(BUILDERS, SELLERS / 2);
const ruins = sites.splice(BUILDERS);
if (ruins.length !== RUINS) throw new Error('Too few places for houses');
/** Two steps from the door, where nobody is in the way of the house. */
function standFor(site: Site) {
  const { x, y } = doorstepOf(site);
  return { x, y: y + 2 };
}
const camps = planCamps(map, SEEKERS / 2, (tile) => !isNearLair(south, tile) && ![...sites, ...homesteads, ...estates, ...ruins].some((site) => contains(yardOf(site), tile)));
/** Where the two guilds meet, outside the town but not far from the healer. */
const field = open.filter((tile) => isCalm(tile) && !contains(map.town!, tile) && ![...sites, ...homesteads, ...estates, ...ruins].some((site) => contains(yardOf(site), tile))).sort((a, b) => distance(a, town.healer.tile) - distance(b, town.healer.tile))[0]!;
const homes = [
  ...spreadOut(map, square, 160).filter((home) => isCalm(home, 22)).slice(0, TRADERS / 2).flatMap((home) => [home, home]),
  ...Array.from({ length: BOTS - TRADERS }, (_, i) => [town.smithy.tile, town.shop.tile, square, town.bank.tile][i % 4]!),
  ...huntingGrounds(map, square, FIGHTERS - GHOSTS - HUNTERS),
  ...huntingGrounds(map, square, HUNTERS, ({ monster }) => monster === 'deer'),
  ...Array.from({ length: GHOSTS }, () => town.healer.tile),
  ...sites.map(standFor),
  ...homesteads.flatMap(({ x, y }) => [{ x: x + 2, y: y + 2 }, { x: x + 3, y: y + 2 }]),
  ...Array.from({ length: MENDERS }, () => town.smithy.tile),
  ...camps.flatMap(({ home }) => [home, home]),
  ...Array.from({ length: ROBBERS }, () => south.lair),
  ...Array.from({ length: SLAYERS }, () => south.altar),
  ...Array.from({ length: ENEMIES }, () => field),
  ...estates.flatMap(({ x, y }) => [{ x: x + 2, y: y + 2 }, { x: x + 3, y: y + 2 }]),
  ...Array.from({ length: FILLERS }, () => town.shop.tile),
];
/** All but the seekers, robbers, those at the altar, those at war, the sellers and the fillers. */
const SETTLED = ALL + BUILDERS + KEEPERS + MENDERS;
const FOUND = SETTLED + SEEKERS;
const ROBBED = FOUND + ROBBERS;
const WARRING = ROBBED + SLAYERS;
const SELLING = WARRING + ENEMIES;
const FILLING = SELLING + SELLERS;
const PEOPLE = FILLING + FILLERS;
if (homes.length !== PEOPLE) throw new Error('Too few places without monsters');
const isGhost = (i: number) => i >= ALL - GHOSTS && i < ALL;
const isHunter = (i: number) => i >= ALL - GHOSTS - HUNTERS && i < ALL - GHOSTS;
/** One begins with hungry wolves, the other almost full. */
const herds = map.spawnAreas.filter(({ monster }) => monster === 'deer').map(({ x, y }, i): ResourceRecord =>
  ({ x, y, source: 'deer', full: HERD_REGROW_MS * (1 - [12, 38][i]! / HERD), holds: null, hungry: i === 0 }));

const items: ItemRecord[] = [];
const add = (kind: ItemKind, amount: number, change: Partial<ItemRecord> = {}) => {
  const durability = (ITEM_KINDS[kind] as { durability?: number }).durability ?? null;
  items.push({
    id: items.length + 1, kind, amount, owner: null, bag: null, slot: null, x: 0, y: 0, z: 0,
    expires: null, maker: null, durability, maximum: durability, corpse: null, ...change,
  });
  return items.length;
};
/** Not where houses are built, which would never go up. */
const littered = open.filter((tile) => ![...sites, ...homesteads, ...estates, ...ruins].some((site) => contains(yardOf(site), tile)));
const lay = (kind: ItemKind, amount: number, count: number) => {
  for (let i = 0; i < count; i++) add(kind, amount, { ...littered[Math.floor(Math.random() * littered.length)]!, expires: GROUND_MS });
};
for (let i = 0; i < TRADERS; i++) add('platetunic', 1, { owner: i + 1 });
for (let i = 0; i < FOUNDERS; i++) add('gold', FUNDS, { owner: i + 1 });
for (let i = TRADERS; i < BOTS; i++) {
  for (const [kind, amount] of [['gold', 500], ['pickaxe', 1], ['axe', 1], ['hammer', 1], ['tinkertools', 1], ['saw', 1], ['fishingrod', 1], ['ingot', 30], ['ore', 10], ['log', 10], ['feather', 20], ['sewingkit', 1], ['hide', 12], ['wool', 6], ['bag', 1]] as const) {
    add(kind, amount, { owner: i + 1 });
  }
  for (let n = 0; n < RAPIERS; n++) add('rapier', 1, { owner: i + 1, material: 'steelstone', properties: { damage: 3 }, doses: 3 });
}
for (let i = BOTS; i < ALL; i++) {
  const { x, y } = homes[i]!;
  const place = isGhost(i) ? { bag: add('corpse', 1, {
    x, y, expires: CORPSE_MS.person,
    corpse: { of: 'person', name: botName(i), direction: 0, owner: i + 1, heir: botName(i), until: null },
  }) } : { owner: i + 1 };
  add('bow', 1, { ...place, maker: botName(i) });
  add('gold', 100, place);
  add('sword', 1, place);
  add('bandage', 100, place);
  if (isHunter(i)) add('arrow', 200, place);
}
for (const [i, { size }] of sites.entries()) {
  const owner = ALL + i + 1;
  for (let n = 0; n < STOCK.deeds; n++) add(size === 'small' ? 'smalldeed' : 'mediumdeed', 1, { owner });
  add('log', STOCK.logs, { owner });
  add('ingot', STOCK.ingots, { owner });
}
for (const [i, { x, y }] of homesteads.entries()) {
  add('bag', 1, { x: x + 2, y: y + 3, expires: GROUND_MS });
  add('crate', 1, { x: x + 1, y: y + 3, fixed: 'friends' });
  add('chair', 1, { x: x + 1, y: y + 2, expires: GROUND_MS });
  for (let n = 0; n < HELMS; n++) add('platehelm', 1, { owner: ALL + BUILDERS + 2 * i + 1 + n % 2 });
  add('gold', LEASED, { vendor: KEEPERS / 2 + RUINS + 1 + i });
  for (const n of [1, 2]) add('gold', PURSE, { owner: ALL + BUILDERS + 2 * i + n });
}
for (const [i, camp] of camps.entries()) equipCamp(add, camp, SETTLED + 2 * i + 1, SETTLED + 2 * i + 2, MAPS);
const locks = Array.from({ length: ROBBERS * LOCKS }, (_, i) => add('practicelock', 1, { owner: FOUND + 1 + i % ROBBERS }));
for (let i = 0; i < ROBBERS; i++) equipRobber(add, i, FOUND + 1 + i);
for (let i = ROBBED; i < WARRING; i++) equipSlayer(add, i + 1);
for (let i = WARRING; i < SELLING; i++) equipRobber(add, i, i + 1);
for (const i of estates.keys()) add('gold', HOUSE_PRICE, { owner: SELLING + 2 * i + 2 });
for (let i = 0; i < FILLERS; i++) {
  const owner = FILLING + i + 1;
  const wants = fillerOrder(i);
  const bag = add('bag', 1, { owner });
  const durability = newDurability('dagger', i % 2 === 1, undefined)!;
  for (let n = 0; n < ORDERS; n++) add('order', 1, { owner, wants });
  for (let n = 0; n < ORDERS * wants.amount; n++) add('dagger', 1, { bag, maker: i % 2 ? 'Nobody' : null, durability, maximum: durability });
}
const treasureMaps = items.filter(({ kind }) => kind === 'fadedmap' || kind === 'ancientmap');
for (let i = SETTLED - MENDERS; i < SETTLED; i++) {
  add('cloth', CLOTH, { owner: i + 1 });
  add('ingot', SWORDS * MENDING.amount, { owner: i + 1 });
  for (let n = 0; n < SWORDS; n++) add('sword', 1, { owner: i + 1, durability: 10 });
}
/** The ids of what is in each: a crate, what is in it, an empty bag, and one that a vendor sells. No bot that comes by picks up bags. */
const treasures = ruins.map(({ x, y }, i) => {
  add('gold', TILL, { vendor: KEEPERS / 2 + 1 + i });
  const bag = add('crate', 1, { x: x + 2, y: y + 2, fixed: 'everyone' });
  return [bag, add('mace', 1, { bag }), add('dagger', 1, { bag }), add('bag', 1, { x: x + 3, y: y + 2, fixed: 'owner' }), add('bag', 1, { vendor: KEEPERS / 2 + 1 + i, price: 5 })];
});
lay('gold', 5, 10_000);
lay('bow', 1, 5_000);

/** Few can take more than a blow or two. All can bring others back from death. */
function fighter(i: number) {
  const { skills } = character(i + 1, botName(i));
  return { template: 'warrior' as const, health: isGhost(i) ? 0 : isHunter(i) ? 60 : 5 + (i % 4) * 20, skills: { ...skills, swordsmanship: 500, archery: 1_000, healing: 1_000 } };
}

/** Whether a character has it, or left it in its corpse. */
const heldBy = (who: string) => `(i.owner = ${who} OR i.bag IN (SELECT b.id FROM items b WHERE (b.corpse->>'owner')::int = ${who}))`;
/** What those at the camps have found is not counted with the rest. */
const isSeekers = `(coalesce(owner, 0) > ${SETTLED} OR coalesce(bag IN (SELECT b.id FROM items b WHERE (b.corpse->>'owner')::int > ${SETTLED}), false))`;

const database = await createTestDatabase();
const look = new pg.Client(database.url);
const problems: string[] = [];
const tally = newTally();
const kept = newKept();
const talk = newTalk();
let guilds: { guilds: number; members: number; wars: number; fallen: number; over: number } | undefined;
let rentDays = 0;
let fullest = 0;
let mended = 0;
let [completed, halfway] = [0, 0];
let fees = 0;
let fallen = 0;
let [opened, read] = [0, 0];
let [murders, murderers] = [0, 0];
let champions = 0;
try {
  const seeding = await ShardDatabase.open(database.url);
  await createSessions(database.url, homes.map((_, i) => botName(i)));
  await seeding.save({
    ...feud(WARRING, ENEMIES),
    time: 0, items, removedItems: [], resources: herds, gold: [{ time: 0, who: null, reason: 'start', amount: 50_000 + FUNDS * FOUNDERS + 500 * (BOTS - TRADERS) + 100 * FIGHTERS + PURSE * KEEPERS + TILL * RUINS + LEASED * KEEPERS / 2 + HOUSE_PRICE * SELLERS / 2 }],
    houses: [...estates.map((site, i) => ({ ...site, id: KEEPERS / 2 + RUINS + 1 + i, name: 'Estate', builder: 'Nobody else', account: SELLING + 2 * i + 1, open: true, paid: 8 * WEEK_MS })), ...ruins.map((site, i) => ({ ...site, id: KEEPERS / 2 + 1 + i, name: 'Ruin', builder: 'Nobody', account: null, open: true, paid: (i + 1) * FALL_EVERY_MS - NEGLECT_MS, vendors: [vendorAt(KEEPERS / 2 + i, site.x + 2, site.y + 3, WEEK_MS)] })), ...homesteads.map((site, i) => ({ ...site, id: i + 1, paid: PAID, name: 'Home', builder: botName(ALL + BUILDERS + 2 * i), account: ALL + BUILDERS + 2 * i + 1, open: true, spots: 1, rent: RENT, friends: [ALL + BUILDERS + 2 * i + 2], vendors: [vendorAt(i, site.x + 3, site.y + 3, feePaid(i)), leaseAt(i, site, ALL + BUILDERS + 2 * i + 2)] }))],
    characters: homes.map((home, i) => ({ ...character(i + 1, botName(i)), account: i + 1, ...home, ...(i >= BOTS && i < ALL && fighter(i)), ...(i >= FOUND && i < ROBBED && { health: 10 + i % 4 * 10, ...(i % 2 && { murders: PAST, fades: FADE_MS }), skills: { ...character(i + 1, '').skills, ...robberSkills } }), ...(i >= WARRING && i < SELLING && { health: 30, skills: { ...character(i + 1, '').skills, ...robberSkills } }), ...((i >= ROBBED && i < WARRING || i >= SETTLED && i < FOUND) && { ...seekerBody, skills: { ...character(i + 1, '').skills, ...seekerSkills } }), ...(i >= SETTLED - MENDERS && i < SETTLED && { skills: { ...character(i + 1, '').skills, blacksmithing: 700 } }) })),
  });
  await seeding.close();
  await look.connect();
  const query = async <T extends object>(sql: string) => (await look.query<T>(sql)).rows;
  await query(`
    CREATE FUNCTION dawdle() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(${PART_SECONDS}); RETURN NULL; END $$;
    CREATE TRIGGER slow_characters AFTER INSERT OR UPDATE ON characters FOR EACH STATEMENT EXECUTE FUNCTION dawdle();
    CREATE TRIGGER slow_items BEFORE INSERT OR DELETE ON items FOR EACH STATEMENT EXECUTE FUNCTION dawdle();
    CREATE TRIGGER slow_houses BEFORE INSERT OR DELETE ON houses FOR EACH STATEMENT EXECUTE FUNCTION dawdle();
    CREATE TRIGGER slow_gold BEFORE INSERT ON gold_log FOR EACH STATEMENT EXECUTE FUNCTION dawdle()`);
  let duringWrite = 0;
  let before = '';
  let exchanged = 0;
  let sellers = '';
  let sold = 0;
  let recycledSteel = 0;
  let banked = 0;
  let [used, standing] = [0, 0];
  let hunted = { deer: 0, wolves: 0 };
  const returned = new Set<number>(Array.from({ length: GHOSTS }, (_, i) => ALL - i));
  const died = new Set<number>();

  for (let kill = 1; kill <= kills; kill++) {
    const child = fork(fileURLToPath(new URL('./restart-shard.ts', import.meta.url)), [database.url, String(SNAPSHOT_MS), '0', String(HEALTH)]);
    const [port] = await once(child, 'message') as [number];
    const players = new Players();
    try {
      await players.join(port, homes, map, {
        restless: false, arrive: false,
        work: (i) => ({
          town, tally, talk: { bots: PEOPLE, talk }, guild: { founder: i < FOUNDERS, loyal: true, fighter: (i >= BOTS && i < ALL - GHOSTS - HUNTERS) || (i >= FOUND && i < ROBBED) || (i >= WARRING && i < SELLING) },
          ...(i < TRADERS ? { partner: { name: botName(i ^ 1), asks: i % 2 === 0 } } : i >= FILLING ? { filler: true } : i >= SELLING ? { partner: { name: botName(i ^ 1), asks: i % 2 === 0, sells: true } } : i >= WARRING ? { ...robber(i), robber: false } : i >= ROBBED ? slayer : i >= FOUND ? robber(i) : i >= SETTLED ? (i - SETTLED) % 2 ? { seeker: 'opens' as const } : { seeker: 'digs' as const, role: 'warrior' as const, favourite: 'sword' as const } : i >= SETTLED - MENDERS ? { mender: true } : i >= ALL + BUILDERS ? { keeper: kept } : i >= ALL ? { site: sites[i - ALL]! } : i < BOTS ? { start: STARTS[(i - TRADERS) % 4]! } : isHunter(i) ? { role: 'archer' as const, favourite: 'bow' as const } : { role: 'warrior' as const }),
        }),
      });
      // Long enough, now and then, to get far on the way to the healer.
      await sleep((kill % 4 === 0 ? 14_000 : 2_000) + Math.random() * 2_000);
      const lost = players.bots.filter((bot) => bot.disconnected).map(({ state }) => state);
      const writing = await query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep'");
      duringWrite += writing.length;
      if (lost.length > 0) problems.push(`Kill ${kill}: bots had been disconnected before it: ${lost.join('; ')}`);
    } finally {
      child.kill('SIGKILL');
      await once(child, 'exit');
      await sleep(100); // the last messages may still be arriving
      for (const { id, everReturned } of players.bots) if (everReturned) returned.add(id);
      players.close();
    }
    const check = (what: string, found: unknown, expected: unknown) => {
      if (JSON.stringify(found) !== JSON.stringify(expected)) {
        problems.push(`Kill ${kill}: ${what}: ${JSON.stringify(found)} instead of ${JSON.stringify(expected)}`);
      }
    };
    const [totals] = await query<{ bow: number; armour: number; steelstone: number }>(`
      SELECT coalesce(sum(amount) FILTER (WHERE kind = 'bow' AND id <= ${items.length}), 0)::int AS bow,
        coalesce(sum(amount) FILTER (WHERE kind = 'platetunic' AND properties IS NULL), 0)::int AS armour,
        coalesce(sum(CASE kind WHEN 'rapier' THEN ${PIECES} ELSE amount END) FILTER (WHERE material = 'steelstone' AND NOT ${isSeekers}), 0)::int AS steelstone FROM items`);
    check('what must stay the same', totals, { bow: 5_000 + FIGHTERS + (ROBBERS + ENEMIES) / 4, armour: TRADERS, steelstone: (BOTS - TRADERS) * RAPIERS * PIECES });
    const [{ recycled: ingots }] = await query<{ recycled: number }>(`SELECT coalesce(sum(amount), 0)::int AS recycled FROM items WHERE kind = 'ingot' AND material = 'steelstone' AND NOT ${isSeekers}`) as [{ recycled: number }];
    recycledSteel = ingots;
    const [dry] = await query<{ count: number }>("SELECT count(*)::int AS count FROM items WHERE kind = 'rapier' AND material = 'steelstone' AND (doses IS DISTINCT FROM 3 OR properties IS DISTINCT FROM '{\"damage\": 3}')");
    check('rapiers that lost their poison or property', dry!.count, 0);
    const [lost] = await query<{ count: number }>(`
      SELECT count(*)::int AS count FROM items i WHERE
        (bag IS NOT NULL AND NOT EXISTS (SELECT 1 FROM items b WHERE b.id = i.bag AND b.kind IN ('bag', 'corpse', 'crate', 'chest')))
        OR (owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM characters c WHERE c.id = i.owner))
        OR (owner IS NOT NULL AND bag IS NOT NULL) OR (owner IS NULL AND bag IS NULL AND (expires IS NULL) <> (fixed IS NOT NULL OR vendor IS NOT NULL))
        OR (vendor IS NOT NULL AND (owner IS NOT NULL OR bag IS NOT NULL OR fixed IS NOT NULL OR (price IS NULL) <> (kind = 'gold')
          OR NOT EXISTS (SELECT 1 FROM houses h, jsonb_array_elements(h.vendors) v WHERE (v->>'id')::int = i.vendor)))
        OR (fixed IS NOT NULL AND (owner IS NOT NULL OR bag IS NOT NULL))
        OR amount < 1`);
    const [furniture] = await query<{ carried: number; most: number; stacked: number }>(`
      WITH RECURSIVE held AS (SELECT i.id, i.bag AS crate FROM items i JOIN items b ON b.id = i.bag WHERE b.kind = 'crate' UNION ALL SELECT i.id, held.crate FROM items i JOIN held ON i.bag = held.id)
      SELECT (SELECT count(*) FROM items WHERE id IN (SELECT crate FROM held) AND (owner IS NOT NULL OR bag IS NOT NULL OR vendor IS NOT NULL))::int AS carried,
        (SELECT coalesce(max(count), 0) FROM (SELECT count(*) FROM held GROUP BY crate) each)::int AS most,
        (SELECT count(*) FROM (SELECT 1 FROM items WHERE fixed IS NOT NULL AND kind IN ('crate', 'chair') GROUP BY x, y HAVING count(*) > 1) twice)::int AS stacked`);
    if (furniture!.carried || furniture!.stacked || furniture!.most > ITEM_KINDS.crate.holds) problems.push(`Kill ${kill}: ${JSON.stringify(furniture)} with furniture`);
    fullest = Math.max(fullest, furniture!.most);
    const repairs = await query<{ cloth: number; ingots: number; contracts: number; swords: number; mended: number; odd: number }>(`
      SELECT coalesce(sum(amount) FILTER (WHERE kind = 'cloth'), 0)::int AS cloth, coalesce(sum(amount) FILTER (WHERE kind = 'ingot'), 0)::int AS ingots,
        count(*) FILTER (WHERE kind = 'contract')::int AS contracts, count(*) FILTER (WHERE kind = 'sword' AND properties IS NULL)::int AS swords,
        count(*) FILTER (WHERE kind = 'sword' AND properties IS NULL AND maximum = ${ITEM_KINDS.sword.durability - MENDING.loss} AND durability = maximum)::int AS mended,
        count(*) FILTER (WHERE kind = 'sword' AND properties IS NULL AND durability <> 10 AND durability <> maximum OR repairs->>'level' <> '700')::int AS odd
      FROM items WHERE owner > ${SETTLED - MENDERS} AND owner <= ${SETTLED} GROUP BY owner ORDER BY owner`);
    check('menders', repairs, repairs.map(({ mended: done, cloth }) =>
      ({ cloth, ingots: (SWORDS - done) * MENDING.amount, contracts: CLOTH - cloth - done, swords: SWORDS, mended: done, odd: 0 })));
    check('how many menders there are', repairs.length, MENDERS);
    mended = repairs.reduce((sum, { mended: done }) => sum + done, 0);
    const orders = await query<{ daggers: number; filled: number; papers: number; gold: number; tools: number; worth: number }>(`
      SELECT (count(*) FILTER (WHERE i.kind = 'dagger'))::int AS daggers, coalesce(sum((i.wants->>'filled')::int), 0)::int AS filled, (count(*) FILTER (WHERE i.kind = 'order'))::int AS papers,
        coalesce(sum(i.amount) FILTER (WHERE i.kind = 'gold'), 0)::int AS gold, (count(*) FILTER (WHERE i.kind = 'hammer' AND i.maximum = ${STURDY * ITEM_KINDS.hammer.durability}))::int AS tools,
        (SELECT coalesce(sum(amount), 0) FROM gold_log WHERE who = c.id AND reason = 'order')::int AS worth
      FROM characters c LEFT JOIN items i ON i.owner = c.id OR i.bag IN (SELECT b.id FROM items b WHERE b.owner = c.id) WHERE c.id > ${FILLING} GROUP BY c.id ORDER BY c.id`);
    check('fillers', orders, orders.map(({ filled, papers }, i) => {
      const { amount, pays } = fillerOrder(i);
      const done = ORDERS - papers;
      return { daggers: amount * papers - filled, filled, papers, gold: done * pays, tools: i % 2 ? done : 0, worth: done * pays };
    }));
    check('how many fillers there are', orders.length, FILLERS);
    completed = orders.reduce((sum, { papers }) => sum + ORDERS - papers, 0);
    if (orders.some(({ filled }) => filled > 0)) halfway++;
    const hunts = await query<{ digger: number; left: number; chests: number; least: number; most: number; piles: number; paper: number }>(`
      SELECT c.id AS digger, (SELECT count(*) FROM items i WHERE i.id BETWEEN ${treasureMaps[0]!.id} AND ${treasureMaps.at(-1)!.id} AND ${heldBy('c.id')} AND i.kind IN ('fadedmap', 'ancientmap'))::int AS left,
        count(g.*)::int AS chests, coalesce(min(g.amount), 200)::int AS least, coalesce(max(g.amount), 900)::int AS most,
        (SELECT coalesce(sum(i.amount), 0) FROM items i WHERE ${heldBy('c.id')} AND i.material IS NOT NULL)::int AS piles,
        (SELECT coalesce(sum(i.amount), 0) FROM items i WHERE ${heldBy('c.id + 1')} AND i.kind IN ('paper', 'map'))::int AS paper
      FROM characters c LEFT JOIN gold_log g ON g.who = c.id AND g.reason = 'loot' WHERE c.id > ${SETTLED} AND c.id <= ${FOUND} AND (c.id - ${SETTLED}) % 2 = 1 GROUP BY c.id ORDER BY c.id`);
    check('how many dig', hunts.length, SEEKERS / 2);
    opened = 0;
    for (const { digger, left, chests, least, most, piles, paper } of hunts) {
      check(`maps used up by digger ${digger}`, treasureMaps.filter(({ owner }) => owner === digger).length - left, chests);
      check(`what digger ${digger} found, ${piles} pieces and ${least} to ${most} gold`, least >= 200 && most <= 900 && piles >= 4 * chests && piles <= 30 * chests, true);
      check(`sheets of the one with digger ${digger}`, paper, SHEETS);
      opened += chests;
    }
    const [charts] = await query<{ blank: number; chests: number; read: number }>(`SELECT count(*) FILTER (WHERE kind = 'map' AND chart IS NULL)::int AS blank, count(*) FILTER (WHERE kind = 'treasurechest')::int AS chests,
      count(*) FILTER (WHERE kind IN ('fadedmap', 'ancientmap') AND chart IS NOT NULL AND id = ANY('{${treasureMaps.filter(({ chart }) => !chart).map(({ id }) => id).join()}}'))::int AS read FROM items`);
    check('maps with nothing on them, and chests that should not be saved', [charts!.blank, charts!.chests], [0, 0]);
    read = charts!.read;
    const [law] = await query<{ locks: number; murders: number; murderers: number }>(`SELECT count(*)::int AS locks,
      (SELECT coalesce(sum(murders), 0) FROM characters)::int AS murders, (SELECT count(*) FROM characters WHERE murders >= 5)::int AS murderers FROM items WHERE id = ANY('{${locks.join()}}')`);
    check('locks of the robbers', law!.locks, locks.length);
    if (law!.murders > tally.reported + PAST * ROBBERS / 2) problems.push(`Kill ${kill}: ${law!.murders} murders, although only ${tally.reported} were reported and ${PAST * ROBBERS / 2} known before`);
    [murders, murderers] = [law!.murders, law!.murderers];
    const [spoils] = await query<{ trophies: number; starmetal: number; gold: number }>(`SELECT count(*) FILTER (WHERE kind = 'kingsarmour')::int AS trophies, coalesce(sum(amount) FILTER (WHERE kind = 'ingot' AND material = 'starmetal'), 0)::int AS starmetal,
      (SELECT coalesce(sum(amount), 0) FROM gold_log WHERE reason = 'loot' AND who > ${ROBBED})::int AS gold FROM items`);
    champions = spoils!.trophies;
    check('what champions left', spoils, { trophies: champions, starmetal: SPOILS.starmetal * champions, gold: SPOILS.gold * champions });
    const [equipped] = await query<{ count: number }>('SELECT count(*)::int AS count FROM items i JOIN characters c ON c.id = i.owner WHERE c.health = 0 AND NOT i.banked');
    const [boxes] = await query<{ most: number; all: number }>(`
      WITH RECURSIVE box AS (SELECT id, owner FROM items WHERE banked UNION ALL SELECT i.id, box.owner FROM items i JOIN box ON i.bag = box.id)
      SELECT coalesce(max(count), 0)::int AS most, coalesce(sum(count), 0)::int AS all FROM (SELECT count(*) AS count FROM box GROUP BY owner) boxes`);
    banked = boxes!.all;
    if (boxes!.most > BANK_ITEMS) problems.push(`Kill ${kill}: a bank box holds ${boxes!.most} items`);
    check('things that ghosts have', equipped!.count, 0);
    check('items in no place or in two', lost!.count, 0);
    // Whose bow is where: with the living, or in a corpse of the dead and of those who have not come back for it.
    const fates = await query<{ id: number; health: number; owner: number | null; corpse: number | null; bows: number }>(`
      SELECT c.id, c.health, max(i.owner)::int AS owner, max((b.corpse->>'owner')::int)::int AS corpse, count(i.id)::int AS bows
      FROM characters c LEFT JOIN items i ON i.maker = c.name AND i.kind = 'bow' AND i.id <= ${items.length} LEFT JOIN items b ON b.id = i.bag
      WHERE c.id > ${BOTS} AND c.id <= ${ALL} GROUP BY c.id`);
    check('fighters', fates.length, FIGHTERS);
    for (const { id, health, owner, corpse, bows } of fates) {
      if (health === 0 && !isGhost(id - 1)) died.add(id);
      const right = bows === 1 && (owner === id || corpse === id) && (health === 0 ? corpse === id : owner === id || returned.has(id));
      check(`fighter ${id} with ${health} health, whose bow is with ${owner} or in the corpse of ${corpse}`, right, true);
    }
    const animals = await query<{ of: string; x: number; y: number; died: number }>(`
      SELECT corpse->>'of' AS of, x, y, expires - ${CORPSE_MS.monster} AS died FROM items WHERE corpse->>'of' IN ('deer', 'wolf') ORDER BY expires, id`);
    const [{ time }] = await query<{ time: number }>('SELECT time FROM world') as [{ time: number }];
    if (time < CORPSE_MS.monster) { // later the first corpses are gone
      const replay = new Resources(herds, Math.random);
      for (const { of, x, y, died } of animals) {
        const herd = herds[y < 128 ? 0 : 1]!;
        const hungry = replay.isHungry(herd, died) && herd === herds[0];
        if (of === 'deer') replay.cull(herd, died);
        else if (hungry && hunting.x - HUNGRY_LEASH <= x && x < hunting.x + hunting.width + HUNGRY_LEASH && y < 128) replay.spare(herd, died);
        replay.isHungry(herd, died);
      }
      const saved = await query<{ y: number; full: number; hungry: boolean | null }>("SELECT y, \"full\", hungry FROM resources WHERE source = 'deer' ORDER BY y");
      saved.forEach(({ full, hungry }, i) => {
        const herd = herds[i]!;
        const expected = replay.herd(herd, time);
        const found = new Resources([{ ...herd, full, hungry }], Math.random).herd(herd, time);
        check(`herd ${i + 1}, which is ${found} and should be ${expected}`, Math.abs(found - expected) < 0.001, true);
        if (i === 0) check('hungry wolves', hungry, replay.isHungry(herd, time));
      });
      check('herds', saved.length, herds.length);
      hunted = { deer: animals.filter(({ of }) => of === 'deer').length, wolves: animals.filter(({ of }) => of === 'wolf').length };
    }
    const builders = await query<{ id: number; deeds: number; logs: number; ingots: number; houses: number }>(`
      SELECT c.id, count(*) FILTER (WHERE i.kind = ANY('{${Object.keys(DEEDS).join()}}'))::int AS deeds, sum(amount) FILTER (WHERE i.kind = 'log')::int AS logs,
        sum(amount) FILTER (WHERE i.kind = 'ingot')::int AS ingots, (SELECT count(*) FROM houses h WHERE h.account = c.account)::int AS houses
      FROM characters c JOIN items i ON i.owner = c.id WHERE c.id > ${ALL} AND c.id <= ${ALL + BUILDERS} GROUP BY c.id ORDER BY c.id`);
    check('builders', builders.length, BUILDERS);
    for (const { id, deeds, houses, ...left } of builders) {
      const built = STOCK.deeds - deeds;
      const [logs, ingots] = HOUSE_NEEDS[sites[id - ALL - 1]!.size].map(({ amount }) => built * amount - (built - houses) * amount / 2) as [number, number];
      check(`what builder ${id} has after ${built} houses`, left, { logs: STOCK.logs - logs, ingots: STOCK.ingots - ingots });
      if (houses > 1) problems.push(`Kill ${kill}: builder ${id} has ${houses} houses`);
    }
    used = builders.reduce((sum, { deeds }) => sum + STOCK.deeds - deeds, 0);
    const houses = await query<Site & { account: number }>(`SELECT x, y, size, design, door, account FROM houses WHERE id > ${KEEPERS / 2 + RUINS + SELLERS / 2} ORDER BY account`);
    check('houses', houses, houses.map(({ account }) => { const { x, y, size, design, door } = sites[account - ALL - 1]!; return { x, y, size, design, door, account }; }));
    standing += houses.length;
    // Each house has its own helms: with the owner, with the friend, with the vendor, on the floor or in whatever lies there, however deep.
    const helms = await query<{ home: number; helms: number; ids: number }>(`
      WITH RECURSIVE place AS (SELECT id, bag, owner, vendor, x, y FROM items WHERE kind = 'platehelm' AND properties IS NULL
        UNION ALL SELECT place.id, b.bag, b.owner, b.vendor, b.x, b.y FROM place JOIN items b ON b.id = place.bag)
      SELECT h.id - 1 AS home, count(*)::int AS helms, count(DISTINCT i.id)::int AS ids FROM houses h JOIN place i ON i.bag IS NULL
      WHERE h.id <= ${KEEPERS / 2} AND (i.owner IN (h.account, h.account + 1) OR i.vendor IN (SELECT (v->>'id')::int FROM jsonb_array_elements(h.vendors) v)
        OR (i.x BETWEEN h.x AND h.x + ${HOUSE_SIZES.medium - 1} AND i.y BETWEEN h.y AND h.y + ${HOUSE_SIZES.medium - 1} AND i.owner IS NULL AND i.vendor IS NULL))
      GROUP BY h.id ORDER BY h.id`);
    check('helms in each house', helms, homesteads.map((_, home) => ({ home, helms: HELMS, ids: HELMS })));
    const paid = await query<{ id: number; paid: number }>(`SELECT id, paid FROM houses WHERE id <= ${KEEPERS / 2} ORDER BY id`);
    const [{ upkeep }] = await query<{ upkeep: number }>("SELECT coalesce(-sum(amount), 0)::int AS upkeep FROM gold_log WHERE reason = 'upkeep'") as [{ upkeep: number }];
    check('gold for upkeep', upkeep, paid.reduce((sum, { id, paid }) => sum + Math.round((paid - PAID) / WEEK_MS) * UPKEEP[homesteads[id - 1]!.size], 0));
    const till = await query<{ id: number; paid: number }>(`SELECT id, (vendors->0->>'paid')::float8 AS paid FROM houses WHERE id <= ${KEEPERS / 2} ORDER BY id`);
    const [{ fee }] = await query<{ fee: number }>("SELECT coalesce(-sum(amount), 0)::int AS fee FROM gold_log WHERE reason = 'fee'") as [{ fee: number }];
    fees = till.reduce((sum, { id, paid }) => sum + Math.round((paid - feePaid(id - 1)) / DAY_MS), 0);
    rentDays = fee / FEE - fees; // those of the first agreements, which may be over
    check(`gold for the fees of vendors, with ${rentDays} days of rented ones`, Number.isInteger(rentDays) && rentDays >= 0 && rentDays <= KEEPERS / 2, true);
    const [rents] = await query<{ waiting: number; paid: number; vendors: number }>(`SELECT (SELECT sum(earned) FROM houses)::int AS waiting,
      (SELECT coalesce(-sum(amount), 0) FROM gold_log WHERE reason = 'rent')::int AS paid,
      (SELECT coalesce(max(count), 0) FROM (SELECT count(*) FROM houses h, jsonb_array_elements(h.vendors) v WHERE v ? 'renter' GROUP BY v->>'renter') each)::int AS vendors`);
    check('rent that waits at the signs', rents!.waiting, rents!.paid);
    if (rents!.vendors > 1) problems.push(`Kill ${kill}: a character rents ${rents!.vendors} spots`);
    const estate = await query<{ account: number; gold: number; other: number }>(`SELECT account, (SELECT coalesce(sum(amount), 0) FROM items WHERE kind = 'gold' AND owner = h.account)::int AS gold,
      (SELECT coalesce(sum(amount), 0) FROM items WHERE kind = 'gold' AND owner BETWEEN ${SELLING + 1} AND ${FILLING} AND owner <> h.account AND (owner - ${SELLING + 1}) / 2 = (h.account - ${SELLING + 1}) / 2)::int AS other
      FROM houses h WHERE id > ${KEEPERS / 2 + RUINS} AND id <= ${KEEPERS / 2 + RUINS + SELLERS / 2} ORDER BY id`);
    const landlords = estate.map(({ account }) => account);
    check('houses that are sold, and the gold for them', estate, estates.map((_, i) => ({ account: SELLING + 2 * i + 1 + (landlords[i] === SELLING + 2 * i + 2 ? 1 : 0), gold: 0, other: HOUSE_PRICE })));
    if (sellers && sellers !== landlords.join()) sold++;
    sellers = landlords.join();
    const left = new Set((await query<{ id: number }>(`SELECT id FROM houses WHERE builder = 'Nobody'`)).map(({ id }) => id - KEEPERS / 2 - 1));
    fallen = RUINS - left.size;
    // After the fall anyone may have picked it up.
    const treasure = await query<{ id: number; bag: number | null; fixed: string | null; vendor: number | null; lies: boolean }>(`SELECT id, bag, fixed, vendor, (expires IS NOT NULL OR owner IS NOT NULL) AS lies FROM items WHERE id = ANY('{${treasures.flat().join()}}') ORDER BY id`);
    check('what is in neglected houses', treasure, treasures.flatMap(([bag, one, other, empty, sold], i) => {
      const stands = left.has(i);
      return [
        { id: bag, bag: null, fixed: stands ? 'everyone' : null, vendor: null, lies: !stands }, { id: one, bag, fixed: null, vendor: null, lies: false }, { id: other, bag, fixed: null, vendor: null, lies: false },
        { id: empty, bag: null, fixed: stands ? 'owner' : null, vendor: null, lies: !stands }, { id: sold, bag: null, fixed: null, vendor: stands ? KEEPERS / 2 + 1 + i : null, lies: !stands },
      ];
    }));
    const armour = await query<{ id: number; owner: number }>("SELECT id, owner FROM items WHERE kind = 'platetunic' AND properties IS NULL ORDER BY id");
    const owners = armour.map(({ owner }) => owner);
    for (let i = 0; i < TRADERS; i += 2) {
      check(`owners of pair ${i / 2 + 1}`, owners.slice(i, i + 2).sort((a, b) => a - b), [i + 1, i + 2]);
    }
    if (before && before !== owners.join()) exchanged++;
    before = owners.join();
    guilds = (await query<NonNullable<typeof guilds>>(`SELECT (SELECT count(*) FROM guilds)::int AS guilds, (SELECT coalesce(sum(jsonb_array_length(members)), 0) FROM guilds)::int AS members,
      (SELECT count(*) FROM wars WHERE since IS NOT NULL)::int AS wars, (SELECT coalesce(sum(by_count + against_count), 0) FROM wars)::int AS fallen, (SELECT coalesce(sum(won), 0) FROM guilds)::int AS over`))[0]!;
    const [wrong] = await query<object>(`SELECT (SELECT count(*) FROM gold_log WHERE reason = 'guild' AND amount = ${-GUILD_COST})::int AS paid, (SELECT count(DISTINCT m->'id') FROM guilds, jsonb_array_elements(members) m)::int AS people, (SELECT coalesce(sum(lost), 0) FROM guilds)::int AS lost,
      (SELECT count(*) FROM guilds g WHERE jsonb_array_length(members) > ${MOST_MEMBERS} OR (SELECT count(*) FILTER (WHERE m->>'rank' = 'leader') <> 1 OR count(*) FILTER (WHERE m->>'rank' = 'officer') > ${MOST_OFFICERS} FROM jsonb_array_elements(members) m)
        OR (SELECT count(*) FROM wars WHERE since IS NOT NULL AND (by = g.id OR against = g.id)) > ${MOST_WARS})::int AS odd,
      (SELECT count(*) FROM wars WHERE greatest(by_count, against_count) >= ${WAR_GOAL} OR by_count + against_count < (SELECT count(*) FROM jsonb_object_keys(fallen)))::int AS uncounted`);
    check('guilds', wrong, { paid: guilds.guilds - 2, people: guilds.members, lost: guilds.over, odd: 0, uncounted: 0 });
    const { logged, existing } = await reportGold(look);
    check('gold that exists', existing, logged);
    console.log(`Kill ${kill}: ${problems.length} problems so far; ${existing} gold, trades done: ${tally.traded}; died: ${died.size} fighters; ${duringWrite} hit a write`);
  }
  if (kills > 5 && exchanged < kills / 4) problems.push(`Saved armour changed hands between only ${exchanged} kills`);
  console.log(`Kills between which houses were sold: ${sold}`);
  if (kills > 5 && sold < kills / 4) problems.push(`Saved houses changed hands between only ${sold} kills`);
  console.log(`Ingots from recycled rapiers in the end: ${recycledSteel}`);
  console.log(`Items in bank boxes in the end: ${banked}`);
  console.log(`Killed by the last check of the herds: ${hunted.deer} deer, ${hunted.wolves} wolves`);
  console.log('Guilds in the end:', guilds, talk);
  if (kills > 5 && (guilds!.guilds < 2 || talk.wars === 0 || talk.fell === 0)) problems.push('The guilds fought no wars');
  console.log('In houses:', kept, `days of fees paid: ${fees}, and of rent: ${rentDays}`);
  if (kills > 5 && (kept.paid < 20 || [kept.fixed, kept.released, kept.putIn, kept.takenOut, kept.stocked, kept.unstocked, kept.bought, kept.collected].some((count) => count < 100))) problems.push('Too little was done in houses');
  console.log(`Treasures opened: ${opened}, and maps read: ${read}`);
  if (kills > 5 && (opened < 5 || read < 5)) problems.push('Too little treasure was found');
  console.log(`Murders on the count: ${murders}, and murderers: ${murderers}; corpses robbed: ${tally.robbed}`);
  if (kills > 5 && (murders < PAST * ROBBERS / 2 + 5 || murderers === 0 || tally.robbed < 5)) problems.push('Too little happened in the Lawless Lands');
  console.log(`Champions that fell: ${champions}`);
  if (kills > 5 && champions < kills / 4) problems.push('Too few champions fell');
  console.log(`Swords repaired by contract: ${mended}`);
  if (kills > 5 && mended < 50) problems.push('Too little was repaired by contract');
  console.log(`Orders completed: ${completed}, and kills with half-filled ones: ${halfway}`);
  if (kills > 5 && (completed < 10 || halfway < kills / 2)) problems.push('Too few orders were filled');
  console.log(`Most things in a crate: ${fullest}`);
  if (kills > 5 && (fullest < 5 || kept.turned < 3 || kept.furnished < 10)) problems.push('Too little was done with furniture');
  console.log(`Neglected houses that fell: ${fallen}`);
  if (kills > 5 && (rentDays < 5 || [kept.rented, kept.noticed, kept.rentCollected].some((count) => count < 10))) problems.push('Too few spots were rented');
  if (kills > 5 && fees < 10) problems.push('Too few vendors paid their fee');
  if (kills > 5 && fallen < 10) problems.push('Too few houses fell');
  console.log(`Houses built: ${used}, of which ${standing} stood at a kill`);
  if (kills > 5 && (used < 100 || standing < kills)) problems.push(`Only ${used} houses were built, and ${standing} stood at a kill`);
  if (kills > 5 && hunted.deer < 10) problems.push(`Only ${hunted.deer} deer were killed`);
  if (kills > 5 && banked === 0) problems.push('Nothing was saved in a bank box');
  if (kills > 5 && recycledSteel === 0) problems.push('No recycling was saved');
  if (kills > 5 && died.size < 10) problems.push(`Only ${died.size} fighters died`);
} finally {
  await look.end().catch(() => {});
  await database.drop();
}
console.log('Done by the bots:', tally);
for (const problem of problems) console.log(problem);
console.log(problems.length ? 'FAILED' : `PASSED: ${kills} kills`);
process.exit(problems.length ? 1 : 0);
