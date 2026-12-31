import { WebSocket } from 'ws';
import { Walker, type Step } from '../client/walker.ts';
import { Life, placeAt, type Place, type Work } from './life.ts';
import { WEAPONS } from '../shared/combat.ts';
import { testCookie } from '../server/test-sessions.ts';
import { Land, isOpenTo, landFor, type HouseView } from '../shared/houses.ts';
import { randomLooks } from '../shared/looks.ts';
import { CLOSE, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { TEMPLATES, type Choice, type Template } from '../shared/templates.ts';
import { directionToward, tileToScreen, type Direction, type Point } from '../shared/tiles.ts';
import { tilesIn, type WorldMap } from '../shared/world-map.ts';
import { distancesTo, canStep, neighbour } from '../shared/world.ts';
import { Guildsman } from './guildsman.ts';
import { Talker, type Talk } from './talk.ts';

const SPEECH_EVERY_MS = 10_000;
const STAY_MS = 120_000;
const LONGEST_AWAY_MS = 5_000;
/** Steps the server may not have taken yet when a player disconnects: five planned and one on its way. */
const MAX_UNTAKEN_STEPS = 6;

export interface Sighting extends Point {
  direction: Direction;
}

/** A player who wanders for ever around one place, walking half of the time and running the rest, talks,
 * and now and then disconnects for a few seconds. */
export class Bot {
  /** Only for a bot that also works, shops and trades. */
  private readonly life: Life | null;
  private readonly talker: Talker | null;
  private readonly guildsman: Guildsman | null;
  private readonly talk: Talk | undefined;
  /** Has reached its home once. */
  isHome = false;
  /** Everyone in view except monsters, as the server last reported them. */
  readonly neighbours = new Map<number, Sighting>();
  private readonly watchers = new Map<number, (sighting: Sighting) => void>();
  id = 0;
  /** Whether it disconnects now and then. */
  restless = true;
  returns = 0;
  /** Returns to a place too far from where the bot had been. */
  misplaced = 0;
  steps = 0;
  corrections = 0;
  heard = 0;
  bytesReceived = 0;
  disconnected = false;
  /** Why, when it was disconnected. */
  ending = '';
  private socket: WebSocket;
  private readonly url: string;
  private readonly name: string;
  private untilLeaving = Math.random() * STAY_MS;
  private away = false;
  /** Like the browser, a bot does nothing until the server says where it is. */
  private welcomed = false;
  private closed = false;
  private readonly home: Point;
  private readonly roam: number;
  private readonly map: WorldMap;
  private land: Land<WorldMap, HouseView>;
  /** The way to where it goes in particular, first of all home; null once there. */
  private goal: Place | null;
  private readonly size: number;
  private walker: Walker | null = null;
  private epoch = 0;
  private target: Point;
  private run = true;
  private untilSpeech = Math.random() * SPEECH_EVERY_MS;
  /** Steps still to take in a random direction, to get around an obstacle. */
  private detour = 0;
  private detourDirection: Direction = 0;

  constructor(url: string, name: string, home: Point, roam: number, map: WorldMap, work?: Work) {
    this.url = url;
    this.name = name;
    this.home = home;
    this.roam = roam;
    this.map = map;
    this.land = new Land(map);
    this.size = map.size;
    this.goal = placeAt(map, home);
    if (work?.looter) { // or the walls of the house would stop it on its way
      const known = new Land(map);
      known.put({ ...work.looter.site, id: 1, name: '', builder: '', open: true });
      this.goal = { tile: home, route: distancesTo(known, map.size, home) };
    }
    this.life = work ? new Life({ ...work, map, name, home, send: (message) => this.send(message) }) : null;
    this.talk = work?.talk?.talk;
    this.talker = work?.talk && !work.guild?.loyal ? new Talker(name, work.talk) : null;
    this.guildsman = work?.talk && work.guild ? new Guildsman(work.guild, work.talk) : null;
    this.target = home;
    this.socket = this.connect();
  }

  private connect(): WebSocket {
    const socket = new WebSocket(this.url, { origin: 'http://loadtest', headers: { cookie: testCookie(this.name) } });
    socket.on('open', () => this.send({ type: 'login', name: this.name, choice: this.life ? choiceFor(this.life, this.name) : randomChoice() }));
    let problem = '';
    socket.on('error', (error) => { problem = ` after ${error.message}`; }); // a close always follows
    socket.on('close', (code, reason) => {
      if (socket !== this.socket || this.away) return;
      if (code === CLOSE.kicked && this.talk) {
        this.talk.kicked++;
        this.comeBackLater();
        return;
      }
      this.disconnected = true;
      this.ending = `closed with ${code} ${reason}${problem}`;
    });
    socket.on('message', (data) => {
      if (this.away) return;
      const text = data.toString();
      this.bytesReceived += text.length;
      for (const message of JSON.parse(text) as ServerMessage[]) this.receive(message);
    });
    return socket;
  }

  /** Half of the bots say goodbye properly; the others vanish like a crashed browser. */
  private leaveForAWhile(): void {
    if (Math.random() < 0.5) this.socket.close();
    else this.socket.terminate();
    this.comeBackLater();
  }

  private comeBackLater(): void {
    this.away = true;
    this.welcomed = false;
    setTimeout(() => {
      if (this.closed) return;
      this.away = false;
      this.untilLeaving = STAY_MS;
      this.returns++;
      this.socket = this.connect();
    }, Math.random() * LONGEST_AWAY_MS);
  }

  /** Where it believes it is, for messages about what went wrong. */
  get state(): string {
    const { x, y } = this.walker?.tile ?? {};
    return `at ${x}, ${y}, home ${this.home.x}, ${this.home.y}, id ${this.id} ${this.ending}`;
  }

  get isOnOpenGround(): boolean {
    return !this.walker || this.land.isOpen(this.walker.tile);
  }

  /** Whether it came back to life since it was made. */
  get everReturned(): boolean {
    return this.life?.everReturned ?? false;
  }

  update(delta: number): void {
    if (!this.walker || !this.welcomed) return;
    if (this.isHome && this.restless) this.untilLeaving -= delta;
    if (this.untilLeaving <= 0) {
      this.leaveForAWhile();
      return;
    }
    if (this.life?.urgent) this.goal = null;
    if (this.life) this.life.urgent = false;
    if (this.life && !this.goal) {
      this.life.update(delta, this.walker.tile, this.neighbours);
      this.goal = this.life.goal;
      this.life.goal = null;
    }
    let step = this.choose(this.walker.tile);
    if (step && this.life?.isOverloaded) { // as in the game, nobody sets off with too much
      this.life.unload(delta, this.walker.tile);
      step = null;
    }
    this.walker.update(delta, step);
    const wish = this.guildsman?.update(delta);
    if (wish) this.send(wish);
    this.untilSpeech -= delta;
    if (this.untilSpeech > 0) return;
    this.untilSpeech += SPEECH_EVERY_MS;
    this.send(this.talker?.next() ?? { type: 'say', text: 'Hail, traveller! Have you any iron ore to sell today?' });
  }

  /** Reports every move this bot sees one neighbour make. */
  watch(id: number, watcher: (sighting: Sighting) => void): void {
    this.watchers.set(id, watcher);
  }

  close(): void {
    this.closed = true;
    this.socket.close();
  }

  private receive(message: ServerMessage): void {
    this.life?.receive(message);
    this.talker?.receive(message);
    this.guildsman?.receive(message);
    switch (message.type) {
      case 'welcome':
        if (this.walker && distance(this.walker.tile, message) > MAX_UNTAKEN_STEPS) this.misplaced++;
        this.id = message.id;
        this.welcomed = true;
        this.send({ type: 'agree' }); // or it would be stopped at the border of the Lawless Lands
        this.epoch = 0;
        this.neighbours.clear();
        this.land = new Land(this.map);
        this.walker = new Walker(message, message.direction, (step) => {
          this.steps++;
          if (this.detour > 0) this.detour--;
          this.send({ type: 'step', ...step, epoch: this.epoch });
        }, (tile, direction) => this.canStep(tile, direction, true));
        break;
      case 'houses':
        for (const house of message.houses) this.land.put(house);
        break;
      case 'houseGone':
        this.land.remove(message.id);
        break;
      case 'enter':
        this.see(message);
        break;
      case 'step':
        this.see(message);
        break;
      case 'leave':
        this.neighbours.delete(message.id);
        break;
      case 'say':
        this.heard++;
        break;
      case 'correct':
        if (!this.tookStairs(message)) this.corrections++;
        this.epoch = message.epoch;
        this.walker!.correct(message, message.direction);
        break;
    }
  }

  /** Whether it was put at the end of stairs that it stood on, or had already left again in its own view. */
  private tookStairs(to: Point): boolean {
    const { x, y } = this.walker!.tile;
    return tilesIn({ x: x - 2, y: y - 2, width: 5, height: 5 }).some((tile) => {
      const end = this.map.stairsAt(tile);
      return end !== null && distance(end, to) === 0;
    });
  }

  private see({ id, x, y, direction }: Sighting & { id: number }): void {
    if (id < 0) return;
    this.neighbours.set(id, { x, y, direction });
    this.watchers.get(id)?.({ x, y, direction });
  }

  private choose(tile: Point): Step | null {
    const { goal } = this;
    // Beside it is close enough when somebody put furniture there meanwhile.
    if (goal && distance(tile, goal.tile) > (this.life?.isFurnished(goal.tile) ? 1 : 0)) {
      const left = (direction: Direction) => {
        const { x, y } = neighbour(tile, direction);
        return goal.route[y * this.size + x]!;
      };
      return { direction: this.openDirections(tile, true).sort((a, b) => left(a) - left(b))[0]!, run: true };
    }
    this.goal = null;
    this.isHome = true;
    if (this.life?.chase) {
      this.target = this.life.chase;
      this.run = true;
    } else if (this.life?.standing) return null;
    if (distance(tile, this.target) === 0) this.wander();
    const direct = directionToward(
      tileToScreen({ x: this.target.x - tile.x, y: this.target.y - tile.y }),
    );
    const direction = this.detour > 0 ? this.detourDirection : direct ?? 0;
    if (this.canStep(tile, direction)) return { direction, run: this.run };

    this.wander(); // the old target may be out of reach
    this.detour = 3;
    const open = this.openDirections(tile);
    this.detourDirection = open[randomBetween(0, open.length - 1)]!;
    return { direction: this.detourDirection, run: this.run };
  }

  private wander(): void {
    this.target = {
      x: this.home.x + randomBetween(-this.roam, this.roam),
      y: this.home.y + randomBetween(-this.roam, this.roam),
    };
    this.run = Math.random() < 0.5;
  }

  /** Never empty: whoever walked in can walk out. */
  private openDirections(tile: Point, byStairs = false): Direction[] {
    return ([0, 1, 2, 3, 4, 5, 6, 7] as const).filter((d) => this.canStep(tile, d, byStairs));
  }

  /** Without a goal it stays off stairs, or it would roam far from its home. */
  private canStep(tile: Point, direction: Direction, byStairs = false): boolean {
    return (byStairs || !this.map.stairsAt(neighbour(tile, direction))) && canStep(landFor(this.land, (house) => isOpenTo(house), (at) => this.life?.isFurnished(at) ?? false), tile, direction);
  }

  private send(message: ClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}

/**
 * Only counts the first time a name is used. Each craft has a sixth of the workers, and blacksmithing two.
 * Warriors are good with their favourite weapon.
 */
function choiceFor({ role, favourite }: Life, name: string): Choice {
  if (role === 'archer' || role === 'mage') return { looks: randomLooks(), template: role };
  if (role === 'warrior') {
    const { skills: { swordsmanship, ...others }, attributes } = TEMPLATES.warrior;
    return { looks: randomLooks(), template: 'custom', skills: { [WEAPONS[favourite]!.skill!]: swordsmanship, ...others }, attributes };
  }
  const turn = name.charCodeAt(name.length - 1) % 6;
  if (turn === 1) return { looks: randomLooks(), template: 'smith' };
  // Skilled enough for copper or oak. Tinkers come with what it takes to practise on a lock.
  const gathering = turn === 2 ? { mining: 20, lumberjacking: 50 } : turn === 0 ? { mining: 50, lockpicking: 20 } : { mining: 50, lumberjacking: 20 };
  const craft = (['tinkering', 'blacksmithing', 'carpentry', 'blacksmithing', 'tailoring', 'alchemy'] as const)[turn]!;
  return {
    looks: randomLooks(), template: 'custom', skills: { [craft]: 50, ...gathering },
    attributes: { strength: 50, dexterity: 20, intelligence: 10 },
  };
}

export function randomChoice(): Choice {
  const templates = Object.keys(TEMPLATES) as Template[];
  return { looks: randomLooks(), template: templates[randomBetween(0, templates.length - 1)]! };
}

function distance(a: Point, b: Point): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function randomBetween(low: number, high: number): number {
  return low + Math.floor(Math.random() * (high - low + 1));
}
