import { isDrawnSize, type Chart, type DrawnSize } from './charts.ts';
import { CRAFTS, RECIPES, choicesFor, type Craftable, type Craft } from './crafting.ts';
import type { Haul } from './fishing.ts';
import { HOUSE_DESIGNS, MAX_HOUSE_NAME, MAX_PRICE, MAX_RENT, MOST_WEEKS, NEGLECT_MS, VENDORS, WEEK_MS, type DoorSide, type HouseDesign, type HouseView, type Obstacle, type Sale } from './houses.ts';
import type { AltarState } from './altar.ts';
import { RANKS, isGuildName, isGuildSign, type GuildCommand, type GuildNews, type GuildView, type InvitationView, type Rank, type Victory } from './guilds.ts';
import type { Crime } from './lawless.ts';
import { parseLooks, type Looks } from './looks.ts';
import { isMaterial, type Material } from './materials.ts';
import type { MonsterKind } from './monsters.ts';
import type { Move } from './moves.ts';
import {
  ACCESS, ITEM_KINDS, ITEM_SIZE, MAX_STACK, PACK_SIZE, kindOf, type Access, type Destination, type ItemKind, type ItemView, type Offer, type Worn,
} from './items.ts';
import type { Potion } from './potions.ts';
import type { Properties } from './properties.ts';
import { isWare, type Ware } from './shop.ts';
import { isSpell, type Spell } from './spells.ts';
import { ATTRIBUTES, LESSON_MOST, LOCKS, SKILLS, type Attribute, type Lock, type Sheet, type Skill } from './skills.ts';
import { TEMPLATES, isAllowedStart, type Choice, type StartChoice, type Template } from './templates.ts';
import type { Direction, Point, Position } from './tiles.ts';

export const MAX_MESSAGE_BYTES = 1024;
/** Longest speech, in UTF-16 units as counted by `length` and by HTML's maxlength. */
export const MAX_SPEECH = 200;

export type ClientMessage =
  /**
   * Enters the world with a character of the account that the connection belongs to, or a new one.
   * The choice only counts for a character who has none yet. Without it, `choose` may be the answer.
   * `version` is the script of the page, so that an old page can be told to reload itself.
   */
  | { type: 'login'; name: string; choice?: Choice; version?: string }
  /** `epoch` is the one from the latest `correct`; the server ignores steps planned before it. */
  | { type: 'step'; direction: Direction; run: boolean; epoch: number }
  /** The text must already be as `cleanSpeech` leaves it. */
  | { type: 'say'; text: string }
  /** Says something to one player anywhere. Without `to`, the text begins with the name. */
  | { type: 'tell'; to?: string; text: string }
  /** Says something to all in the sender's guild who are playing. */
  | { type: 'guildSay'; text: string }
  /** Founds, joins or leaves a guild, or changes something in it. */
  | ({ type: 'guild' } & GuildCommand)
  /** Hears no more from whoever plays this character, or hears them again. */
  | { type: 'mute'; name: string }
  | { type: 'unmute'; name: string }
  /** Tells the admins about someone, together with what the sender lately heard. */
  | { type: 'report'; name: string; reason: string }
  /** An admin gives itself something new. For everyone else there is no such command. */
  | { type: 'give'; kind: ItemKind; amount: number }
  /** Moves some or all of an item once the steps sent before have been taken. */
  | { type: 'move'; id: number; amount: number; to: Destination }
  /** Asks to see into a bag, and to be told what changes in it until it is closed. Below 0 it is the id of a vendor, whose goods are shown in the same way. */
  | { type: 'open'; id: number }
  | { type: 'close'; id: number }
  /** Works on a tile with a tool, again and again, until something ends it. Any step does. */
  | { type: 'use'; id: number; x: number; y: number }
  /** Makes one thing at its station, which is on a tile; what needs none is made on one's own. Without a material, of the plain one. Like other work, any step ends it. */
  | { type: 'craft'; kind: Craftable; material?: Material; x: number; y: number }
  /** Repairs an item the character carries or wears, likewise, itself or with a repair contract that it carries. */
  | { type: 'repair'; id: number; x: number; y: number; contract?: number }
  /** Asks the shopkeeper for an order of a craft. */
  | { type: 'askOrder'; skill: Craft }
  /** Hands in what is in the backpack for an order there: what it asks for, or only what is better than that. */
  | { type: 'handIn'; id: number; better: boolean }
  /** Writes a repair contract for a craft. */
  | { type: 'write'; skill: Craft }
  /** Turns an item in the backpack back into some of its material, likewise. */
  | { type: 'recycle'; id: number; x: number; y: number }
  /** From the shopkeeper, for gold in the backpack. Things that do not stack go one at a time. */
  | { type: 'buy'; kind: Ware; amount: number }
  /** To the shopkeeper: some or all of an item directly in the backpack. */
  | { type: 'sell'; id: number; amount: number }
  /** Pays the shopkeeper to teach a skill up to so many tenths of a point. */
  | { type: 'learn'; skill: Skill; to: number }
  /** Asks someone to trade, or says yes to whoever asked. */
  | { type: 'trade'; id: number }
  /** Offers so many of an item in the open trade, instead of any offered before. None takes it back. */
  | { type: 'offer'; id: number; amount: number }
  /** Agrees to the offers as they were in this version. If they have changed since, it means nothing. */
  | { type: 'accept'; version: number }
  /** Puts the sender's house into the open trade, or takes it back. */
  | { type: 'offerHouse'; on: boolean }
  /** Ends the trade, or says no to whoever asked. */
  | { type: 'cancel' }
  /** Fights a monster, or in the Lawless Lands a character, until it is dead or out of sight, or something else begins. */
  | { type: 'attack'; id: number }
  /** Lets the next blow or shot that hits be the special move of the weapon in hand, or takes that back. */
  | { type: 'ready'; on: boolean }
  /** Breaks a barrel or the like that stands there. */
  | ({ type: 'smash' } & Point)
  /** Takes whatever fits out of a corpse. */
  | { type: 'takeAll'; id: number }
  /** Puts a bandage on a character, which may be the sender's own. */
  | { type: 'bandage'; id: number }
  /** Casts a spell from the spellbook at whom `attack` can fight, or on a character, which may be the sender's own. */
  | { type: 'cast'; spell: Spell; id: number }
  /** Drinks a potion directly in the backpack. */
  | { type: 'drink'; id: number }
  /** Puts a potion of poison directly in the backpack on a blade in the backpack or in hand. */
  | { type: 'envenom'; id: number; weapon: number }
  /** Tries lockpicks, again and again, on a practice lock in the backpack or on the locked chest at a tile. */
  | ({ type: 'pick'; id: number } & ({ lock: number } | Point))
  /** Draws a map of where the sender stands, with a pen, on paper or over a map drawn before. */
  | { type: 'draw'; id: number; on: number; size: DrawnSize }
  /** Looks at a map the sender carries, or tries to read it if nobody has yet. */
  | { type: 'look'; id: number }
  /** Whether a ghost lets the one who asked bring it back. */
  | { type: 'answer'; yes: boolean }
  /** Asks the healer or the hermit for life, whoever is near. */
  | { type: 'healer' }
  /** Pulls in the line while fishing. */
  | { type: 'pull' }
  /** Asks the forester how the deer are. */
  | { type: 'forester' }
  /** Builds the house of a deed in the backpack. */
  | ({ type: 'build'; id: number; design: HouseDesign; door: DoorSide } & Point)
  /** Changes the sender's house: its name, whether everyone may enter, and who is a friend, by name. */
  | { type: 'house'; name?: string; open?: boolean; befriend?: string; unfriend?: string }
  /** Puts someone out of the sender's house. */
  | { type: 'evict'; id: number }
  /** Pays the upkeep of any house, at its sign. */
  | { type: 'upkeep'; id: number; weeks: number }
  /** Fixes an item where it lies in the sender's house, a bag for whom it says, or releases it. */
  | { type: 'fix'; id: number; access: Access | null }
  /** Turns a piece of furniture that is not fixed by a quarter, on the floor of the sender's own house. */
  | { type: 'turn'; id: number }
  /** Places a vendor where the sender stands in its own house. */
  | { type: 'hire' }
  /** At the sign of its own house: how many spots for vendors others can rent there, and for how much a day. Running agreements stay as they are. */
  | { type: 'let'; spots: number; rent: number }
  /** Rents a spot where the sender stands in a house, for the rent it saw or not at all. */
  | { type: 'rent'; id: number; rent: number }
  /** Ends the agreement with the renter of a vendor in 7 days. */
  | { type: 'notice'; id: number }
  /** Takes the rent that waits at the sign. */
  | { type: 'collectRent' }
  /** What follows works only while the vendor is open. Of these, all but `purchase` are for its owner. */
  | { type: 'dress'; id: number; name: string; looks: Looks }
  /** Sends a vendor away that has nothing left. */
  | { type: 'dismiss'; id: number }
  /** Gives some or all of an item to a vendor, for a price, or changes the price of what it has. */
  | { type: 'stock'; id: number; item: number; amount: number; price: number; each: boolean }
  /** Takes some or all of a vendor's goods back. */
  | { type: 'unstock'; item: number; amount: number }
  /** Leaves gold with a vendor for its fee, or collects what it has. */
  | { type: 'leaveGold'; id: number; amount: number }
  | { type: 'collectGold'; id: number; amount: number }
  /** Buys from a vendor, for the price that the sender saw or not at all. */
  | { type: 'purchase'; item: number; amount: number; price: number; each: boolean }
  /** Takes the sender's house down for good. */
  | { type: 'demolish' }
  /** Sets whether a skill or attribute may rise, gives way at the cap, or stays as it is. */
  | { type: 'lock'; what: Skill | Attribute; lock: Lock }
  /** Knows what may happen in the Lawless Lands, and may enter them until the sender leaves the world. */
  | { type: 'agree' }
  /** Reports someone whom `murdered` named, or lets them off. */
  | { type: 'accuse'; id: number; yes: boolean }
  /** Tries to hide or, when hidden, to get back all steps unseen. */
  | { type: 'hide' }
  /** Looks for people who hide nearby. */
  | { type: 'search' }
  /** Asks what is near, also out of sight. */
  | { type: 'track' }
  /** Follows one of the latest `tracks`, or none any more. */
  | { type: 'follow'; id: number | null }
  /** Ends work, a spell and a fight. */
  | { type: 'stop' };

/** Why something the player asked for did not happen. */
export type Refusal = 'gone' | 'far' | 'full' | 'bankFull' | 'busy' | 'inside' | 'deep' | 'worn' | 'unwearable' | 'weak' | 'poor' | 'unwanted' | 'untaught' | 'unwilling' | 'capped'
  | 'locked' | 'trading' | 'absent' | 'soon' | 'over' | 'takeoff' | 'crowded' | 'peaceful' | 'claimed' | 'owned' | 'fixed'
  | 'dead' | 'ghost' | 'bandage' | 'healthy' | 'healing' | 'tended' | 'unskilled' | 'restarting' | 'housed' | 'homeless' | 'materials' | 'outside' | 'secured' | 'forbidden' | 'houseFull' | 'friendsFull' | 'paidAhead'
  | 'vendorsFull' | 'occupied' | 'stocked' | 'vendors' | 'filled' | 'vendorFull' | 'sold' | 'repriced' | 'idle'
  | 'novice' | 'cloth' | 'noOrder' | 'unready' | 'unasked'
  | 'empty' | 'hunted' | 'padlocked'
  | 'spellbook' | 'noHerbs' | 'mana' | 'unlearned' | 'casting' | 'unseen' | 'inhuman' | 'lifeless'
  | 'unpoisoned' | 'immune' | 'useless' | 'sated' | 'blunt' | 'coated'
  | 'moveless' | 'untrained' | 'resting' | 'steadfast'
  | 'criminal' | 'murderer' | 'stunned'
  | 'weary' | 'fighting' | 'watched' | 'engaged' | 'strangeHouse'
  | 'standing' | 'furnished' | 'blocking' | 'loose' | 'laden' | 'crateFull'
  | 'apart' | 'oneHouse' | 'rented' | 'private' | 'indoors' | 'ownSpot' | 'oneSpot' | 'noSpot' | 'newRent' | Obstacle
  | 'guilded' | 'guildless' | 'rank' | 'belongs' | 'guildFull' | 'officersFull' | 'uninvited' | 'reservedName' | 'nameTaken' | 'signTaken' | 'leaving'
  | 'unknownGuild' | 'ownGuild' | 'atWar' | 'warsFull' | 'theirWarsFull' | 'outsider' | 'truce';

/** Why a character cannot be entered or made. */
export type Denial = 'taken' | 'reserved' | 'full' | 'playing' | 'agree' | 'crowded';

/** Why work did not begin or did not go on. */
export type Hindrance = 'tool' | 'needed' | 'target' | 'far' | 'empty' | 'heavy' | 'materials' | 'skill'
  | 'unrepairable' | 'spent' | 'whole' | 'unrecyclable' | 'takeoff' | 'locked' | 'craft' | 'beyond' | 'nolock'
  | 'emptied' | 'hunted' | 'tooHard' | 'hurt'
  | 'nospot' | 'paper' | 'sheet' | 'underground' | 'unreadable' | 'dugUp' | 'opened' | 'digger' | 'mapless';

/** Someone or something that can be followed, and about how many tiles away it is. */
export interface Track {
  id: number;
  name: string;
  monster?: MonsterKind;
  away: number;
}

/** One side of a trade. */
export interface TradeSide {
  offers: Offer[];
  house?: HouseOffer;
  accepted: boolean;
}
/** A house that is offered in a trade, with what goes along. */
export interface HouseOffer extends Pick<HouseView, 'id' | 'name' | 'size'> {
  /** All that is fixed in it, and what is in that, added up. */
  inside: NonNullable<Offer['inside']>;
  /** What each rented spot brings a day. */
  rents: number[];
  /** Gold from renters that waits to be collected. */
  earned: number;
}
/** How many deer a wood can still bring forth, in the forester's words: above two thirds, above one, or less. */
export type Herd = 'plenty' | 'scarce' | 'gone';
/** How a trade ended. Only `done` moved anything. */
export type TradeEnd = 'done' | 'declined' | 'cancelled' | 'far' | 'left' | 'died';
/** Why a bandage came to nothing. */
export type HealingEnd = 'hurt' | 'far' | 'declined' | 'silent' | 'bandage' | 'left' | 'outsider';

export type ServerMessage =
  /** The login did not work, and the connection ends. `name` plays instead, for so many seconds after it was left. */
  | { type: 'denied'; reason: Denial; name?: string; seconds?: number }
  /** The login needs a choice, of a start too if `start`. `looks` are the present ones of a character who exists already. */
  | { type: 'choose'; looks: Looks | null; start: boolean }
  | ({ type: 'welcome'; id: number; name: string; looks: Looks; worn: Worn; direction: Direction } & Position)
  /** Houses anywhere in the world: all of them on arrival, if there are any, and each that is put up or changed later. */
  | { type: 'houses'; houses: HouseView[] }
  | { type: 'houseGone'; id: number; collapsed?: true }
  /** The receiver opened a chest, and has all this now or at its feet. */
  | { type: 'chest'; contents: Pick<ItemView, 'kind' | 'amount' | 'material' | 'properties'>[]; to?: string }
  /** A monster that the receiver may search carried this magic item. */
  | { type: 'found'; on: MonsterKind; golden?: true; kind: ItemKind; properties: Properties }
  /** How the altar stands that the receiver is near, after every change, or null once it is no longer near. */
  | { type: 'altar'; state: AltarState | null }
  /** The champion of the altar has come, or fell to those named. Everyone in the world reads it. */
  | { type: 'champion'; is: 'risen' }
  | { type: 'champion'; is: 'fallen'; by: string[] }
  /** What someone at the altar got for the fall of its champion. */
  | { type: 'spoils'; id: number; name: string; gold: number; starmetal: number; finds: Pick<ItemView, 'kind' | 'properties'>[] }
  /** The receiver was in a house where it may no longer be, and now stands before the door. */
  | { type: 'putOut' }
  /** Monsters have negative ids, so they never equal those of characters. */
  | ({
    type: 'enter'; id: number; name: string; direction: Direction; working: boolean;
    /** Missing for monsters. */
    looks?: Looks;
    worn?: Worn;
    /** What it works with, if it does. */
    tool?: Worn[number];
    /** Where its line is, if it fishes. */
    spot?: Point;
    /** What it is casting, if it is. */
    casting?: Spell;
    monster?: MonsterKind; golden?: true; ghost?: boolean; poisoned?: boolean;
    crime?: Crime;
    /** What its highest skill makes it, if that is high enough. */
    title?: string;
    /** Of its guild. */
    sign?: string;
  } & Position)
  /** Someone in view, or the receiver, now wears and holds this. */
  | { type: 'worn'; id: number; worn: Worn }
  /** The title of someone in view changed. */
  | { type: 'title'; id: number; title: string | null }
  /** What everyone sees of the crimes of someone in view, or of the receiver, changed. */
  | { type: 'crime'; id: number; crime: Crime | null }
  /** Someone in view joined the guild with this sign, or left one. */
  | { type: 'sign'; id: number; sign: string | null }
  /** Someone in view is, or no longer is, a fighter of a guild at war with that of the receiver, who is a fighter too. */
  | { type: 'enemy'; id: number; enemy: boolean }
  /** The guild of the receiver as it is now, or none, and which guilds ask it to join. */
  | { type: 'guild'; guild: GuildView | null; invitations: InvitationView[] }
  /** Something happened in the guild of the receiver, to this character or with this other guild. */
  | { type: 'guildNews'; news: GuildNews; name?: string; id?: number }
  | { type: 'guildSay'; name: string; text: string }
  /** Everyone in the world is told. */
  | { type: 'warOver'; winner: string; loser: string; how: Victory }
  /** The receiver is hidden and can walk so many steps unseen, or can be seen, with what became of it unless it did something itself. */
  | { type: 'hidden'; steps: number; most: number }
  | { type: 'hidden'; steps: null; why?: 'failed' | 'found' }
  /** How many people the receiver found who were hidden. */
  | { type: 'searched'; found: number }
  /** What the receiver found, nearest first: one of each kind of monster, and players only in the Lawless Lands. */
  | { type: 'tracks'; near: Track[] }
  /** Which way the one is that the receiver follows, on the screen, or why that is over. */
  | { type: 'trail'; name: string; direction: Direction; away: number }
  | { type: 'trail'; name: string; over: 'inSight' | 'lost' }
  /** The receiver was stopped at the border of the Lawless Lands, because it has not agreed yet. */
  | { type: 'border' }
  /** The receiver died innocent. These wounded it, and it can `accuse` each of them. */
  | { type: 'murdered'; by: { id: number; name: string }[] }
  /** How many murders of the receiver are remembered. */
  | { type: 'murders'; count: number }
  /** The guards of the town are killing this murderer. */
  | { type: 'guards'; id: number }
  /** A monster that died leaves in its own way. */
  | { type: 'leave'; id: number; died?: boolean }
  | ({ type: 'step'; id: number; direction: Direction; run: boolean } & Position)
  /** Someone in view, or the receiver, began to work, facing this way. Ore is smelted without a tool. */
  | { type: 'work'; id: number; direction: Direction; tool?: Worn[number]; spot?: Point }
  /** A fish bites at the line of someone in view, or of the receiver. */
  | { type: 'bite'; id: number }
  /** And the line came in, and goes out again. Only whoever fishes is told with what. */
  | { type: 'haul'; id: number; what?: Haul }
  /** Every fishing spot in view, after each change. */
  | { type: 'spots'; spots: Point[] }
  /** And stopped, or could not begin. Only the worker is told why, unless it chose to. */
  /** `tool` is what is missing when something is `needed`. */
  | { type: 'rest'; id: number; reason?: Hindrance; tool?: ItemKind }
  /** Every rock and tree in the world that is empty, and everything smashed, on arrival, if there is any. */
  | { type: 'broken'; tiles: Point[] }
  /** One of them broke just now, at the blow of the character `by` if it was smashed. */
  | ({ type: 'breaks'; by?: number } & Point)
  /** One of them is whole again. */
  | ({ type: 'mends' } & Point)
  /** Where the receiver works there is something better, which it is not skilled enough to get out. */
  | { type: 'better'; material: Material; skill: Skill }
  /** The health of the receiver, or of whom it is fighting. */
  | { type: 'health'; id: number; health: number; maximum: number }
  /** What the receiver fights now, if anything. */
  | { type: 'target'; id: number | null }
  /** Someone struck or shot at someone, facing this way. Without damage, it missed or a shield `blocked` it. With a `move`, that worked. */
  | { type: 'swing'; id: number; direction: Direction; target: number; damage: number; shot: boolean; blocked: boolean; move?: Move }
  /** A monster in view draws breath, facing this way. Its fire follows as a `swing`, if its target is still there. */
  | { type: 'breath'; id: number; direction: Direction; target: number }
  /** Someone in view lost so much to an earlier Rend. */
  | { type: 'torn'; id: number; damage: number }
  /** Whether the receiver's next hit is a special move, and how many milliseconds must still pass before it can ready another. */
  | { type: 'ready'; on: boolean; rest: number }
  /** The receiver holds a bow but has no arrows in its backpack. */
  | { type: 'noArrows' }
  /** Someone in view, or the receiver, died here or returned to life. */
  | { type: 'ghost'; id: number; ghost: boolean }
  /** Where the receiver's own corpse lies with its belongings, for how long still, or null when there is none. */
  | { type: 'remains'; at: Point | null; left: number }
  /** The healer has nothing to do for the receiver, who is alive. */
  | { type: 'well' }
  /** What the forester knows of each wood with deer, and where its middle is. */
  | { type: 'woods'; woods: (Point & { herd: Herd; /** Whether its wolves are. */ hungry: boolean })[] }
  /** Those of a wood have become hungry or calm, or this character has come where hungry ones roam. */
  | { type: 'wolves'; are: 'hungry' | 'calm' | 'near' }
  /** Someone puts a bandage on someone, perhaps itself. */
  | { type: 'healing'; id: number; patient: number }
  /** That worked, and gave back so much health or ended poison, or failed when it did neither. */
  | { type: 'healed'; id: number; patient: number; amount: number; cured?: true }
  /** Someone in view, or the receiver, was poisoned, or no longer is. Death ends it without a word. */
  | { type: 'poisoned'; id: number; poisoned: boolean }
  /** Someone in view, or the receiver, drank this. It gave back so much health or mana. */
  | { type: 'drank'; id: number; kind: Potion; amount: number }
  /** So many doses are now on a blade of the receiver, or none any more. */
  | { type: 'coated'; kind: ItemKind; doses: number }
  /** The receiver's bandage came to nothing. */
  | { type: 'healingEnded'; reason: HealingEnd }
  /** The mana of the receiver. */
  | { type: 'mana'; mana: number; maximum: number }
  /** Someone in view, or the receiver, began to cast a spell. */
  | { type: 'casting'; id: number; spell: Spell }
  /** And stopped before it was done. Only the caster is told why, unless a refusal says so or it chose to. */
  | { type: 'castingEnded'; id: number; reason?: 'hurt' }
  /** The spell is done, facing this way. It gave back or took so much health, or failed, or missed. */
  | { type: 'spell'; id: number; spell: Spell; target: number; direction: Direction; result: 'works' | 'fails' | 'misses'; amount: number }
  /** Someone wants to bring the receiver back to life, or null when that is over. */
  | { type: 'offerLife'; name: string | null }
  /** How the receiver's attempt to make this ended. A failure costs half the materials. */
  | { type: 'made'; kind: ItemKind; material?: Material; result: 'failed' | 'ordinary' | 'exceptional' }
  /** How the receiver's repair ended. Either way the maximum is lower than before. */
  | { type: 'repaired'; kind: ItemKind; success: boolean }
  /** The receiver recycled this, which always works. */
  | { type: 'recycled'; kind: ItemKind; material?: Material }
  /** How the receiver's attempt at a lock ended. `left` is how many lockpicks remain, if one broke. */
  | { type: 'picked'; success: boolean; left?: number }
  /** How the receiver's attempt to draw or read a map ended. */
  | { type: 'charted'; how: 'drawn' | 'read'; success: boolean }
  /** What is on a map that the receiver carries and looks at. */
  | { type: 'chart'; id: number; kind: ItemKind; chart: Chart }
  /** What the receiver dug up, or that nobody opened it in time. */
  | { type: 'dug'; result: 'chest' | 'nothing' | 'gone' }
  /** An item of the receiver is nearly worn out, or was destroyed. */
  | { type: 'wear'; kind: ItemKind; broken: boolean }
  /** The receiver bought or sold this for so much gold in all. */
  | { type: 'bought' | 'sold'; kind: ItemKind; material?: Material; amount: number; gold: number }
  /** The receiver paid for a lesson. What it learned came before, as `learned`. */
  | { type: 'taught'; skill: Skill; gold: number }
  /** The receiver paid the upkeep of a house. */
  | { type: 'paid'; weeks: number; gold: number }
  /** What only its owner is told of a vendor that is open: for how much longer its fee is paid, below 0 when it is owed, and what it sold. */
  | { type: 'ledger'; id: number; left: number; sales: Sale[] }
  /** These vendors of the receiver left, because nobody paid for them or, with `notice`, because the owner of the house had ended the agreement. What they had lies on the floor for an hour. */
  | { type: 'vendorsLeft'; names: string[]; notice?: true }
  /** The receiver's trade as it is now: sent when it is asked for, when it opens and after every change. */
  | {
    type: 'trade'; id: number; name: string; state: 'asking' | 'asked' | 'open';
    version: number; yours: TradeSide; theirs: TradeSide;
  }
  | { type: 'tradeEnded'; reason: TradeEnd }
  /** Also sent to the speaker, so everyone sees the same. */
  | { type: 'say'; id: number; text: string }
  /** Said to the receiver alone. */
  | { type: 'tell'; name: string; text: string }
  /** What the receiver said to someone alone, and to whom. */
  | { type: 'told'; name: string; text: string }
  /** Nobody of this name is in the world, so nobody was told. */
  | { type: 'absent'; name: string }
  /** Nobody has this name. */
  | { type: 'unknown'; name: string }
  /** Whom the receiver does not hear, on arrival and after every change. */
  | { type: 'mutes'; names: string[] }
  | { type: 'outcome'; of: 'reported' | 'tooManyReports' | 'tooManyMutes' | 'failed' | 'noCommand' }
  /** What the receiver, an admin, gave itself. */
  | { type: 'given'; kind: ItemKind; amount: number }
  /** For how many milliseconds the orders have been counted that wait at the shopkeeper. */
  | { type: 'orders'; age: number }
  /** So many were handed in for an order, and this is what came of it if that was the last of it. */
  | { type: 'handedIn'; kind: ItemKind; amount: number; left: number; gold?: number; tool?: ItemKind }
  /** From an admin to everyone. */
  | { type: 'announce'; text: string }
  /** The world restarts in so many seconds, or not after all. */
  | { type: 'restart'; seconds: number | null }
  /** The receiver spoke too often, and nobody heard the last thing said. */
  | { type: 'unheard' }
  /** Items that came into view or changed: on the ground, on the receiver or in an open bag. */
  | { type: 'items'; items: ItemView[] }
  /** Items that no longer exist or are out of the receiver's sight. */
  | { type: 'gone'; ids: number[] }
  /** What is in a bag, or in its bank box, that the receiver opened. */
  | { type: 'opened'; id: number; items: ItemView[] }
  /** Bags the receiver no longer looks into, by its own choice or because it cannot any more. */
  | { type: 'closed'; ids: number[] }
  /** What the receiver is good at, on arrival. */
  | ({ type: 'sheet'; template: StartChoice['template'] } & Sheet)
  /** A skill or attribute of the receiver rose to this value. */
  | { type: 'learned'; what: Skill | Attribute; value: number }
  /** What the receiver set, now in force. */
  | { type: 'lock'; what: Skill | Attribute; lock: Lock }
  /** What the receiver carries and could carry, in hundredths of a stone. */
  | { type: 'load'; weight: number; limit: number }
  /** Every `move`, `buy`, `sell` and `learn` is answered by this or, when it worked, by `load`. */
  | { type: 'refused'; reason: Refusal; /** Until it would be possible. */ seconds?: number }
  /** The receiver's own character is here, whatever its client predicted. */
  | ({ type: 'correct'; epoch: number; direction: Direction } & Position);

/** The server sends at least an empty batch this often, so that silence means a dead connection. */
export const HEARTBEAT_MS = 5_000;

/** Reasons the server gives when it closes a connection. */
export const CLOSE = {
  invalid: 1008,
  replaced: 4001,
  /** By an admin. */
  kicked: 4002,
  /** The session has ended, or there never was one. */
  signedOut: 4003,
  banned: 4004,
  /** The page is older than the server. */
  outdated: 4005,
  /** Something went wrong here. Trying again may help. */
  failed: 1011,
  /** The world comes back by itself. */
  restarting: 1012,
} as const;

const NAME = /^[A-Za-z][A-Za-z' -]{0,14}[A-Za-z]$/;

export function isValidName(name: string): boolean {
  return NAME.test(name);
}

const RESERVED = new Set([
  'admin', 'admins', 'administrator', 'moderator', 'mod', 'gm', 'gamemaster', 'staff', 'support', 'official', 'system', 'server',
  'penultima', 'healer', 'shopkeeper', 'banker', 'forester', 'hermit', 'guard', 'guards',
]);

/** Whether a name could pass for the game itself, or for that of another player, because two spaces look like one. */
export function isReservedName(name: string): boolean {
  if (name.includes('  ')) return true;
  const words = name.toLowerCase().split(/[' -]+/);
  return [...words, words.join('')].some((word) => RESERVED.has(word));
}

/** Removes line breaks, invisible controls and needless spaces. Empty when nothing visible is left. */
export function cleanSpeech(text: string): string {
  const clean = text.toWellFormed()
    // The numbered ones reverse the direction of text and could disguise what a line says.
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim();
  return /[^\s\p{Cf}\p{M}\u3164\u115f\u1160\uffa0]/u.test(clean) ? clean : '';
}

/** What `give` cannot make: these say or show something, or stay where they are. */
const UNGIVABLE: ItemKind[] = ['map', 'fadedmap', 'ancientmap', 'contract', 'order', 'treasurechest', 'corpse'];
export const GIFTS = (Object.keys(ITEM_KINDS) as ItemKind[]).filter((kind) => !UNGIVABLE.includes(kind));

/** Things that do not stack go one at a time. */
export function isGift(gift: { kind: unknown; amount: unknown }): gift is { kind: ItemKind; amount: number } {
  const kind = GIFTS.find((one) => one === gift.kind);
  return kind !== undefined && isWhole(gift.amount, 1, kindOf({ kind }).stacks ? MAX_STACK : 1);
}

/** Checks an incoming message completely; null means it is not one we understand. */
export function parseClientMessage(text: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const message = value as Record<string, unknown>;

  if (message.type === 'login') {
    const { name, version } = message;
    if (!isName(name) || (version !== undefined && (typeof version !== 'string' || version.length > 100))) return null;
    const choice = message.choice === undefined ? undefined : parseChoice(message.choice);
    return choice === null ? null : { type: 'login', name, ...(choice && { choice }), ...(version !== undefined && { version }) };
  }
  if (message.type === 'say') {
    const { text } = message;
    return isSpeech(text) ? { type: 'say', text } : null;
  }
  if (message.type === 'tell') {
    const { to, text } = message;
    return isSpeech(text) && (to === undefined || isName(to)) ? { type: 'tell', text, ...(to !== undefined && { to }) } : null;
  }
  if (message.type === 'guildSay') return isSpeech(message.text) ? { type: 'guildSay', text: message.text } : null;
  if (message.type === 'guild') return parseGuildCommand(message);
  if (message.type === 'mute' || message.type === 'unmute') {
    return isName(message.name) ? { type: message.type, name: message.name } : null;
  }
  if (message.type === 'report') {
    const { name, reason } = message;
    return isName(name) && isSpeech(reason) ? { type: 'report', name, reason } : null;
  }
  if (message.type === 'step') {
    const { direction, run, epoch } = message;
    return Number.isInteger(direction) && (direction as number) >= 0 && (direction as number) < 8
      && typeof run === 'boolean' && Number.isInteger(epoch)
      ? { type: 'step', direction: direction as Direction, run, epoch: epoch as number }
      : null;
  }
  if (message.type === 'move') {
    const { id, amount } = message;
    const to = parseDestination(message.to);
    return isWhole(id, 1, MAX_ID) && isWhole(amount, 1, MAX_STACK) && to
      ? { type: 'move', id, amount, to } : null;
  }
  if (message.type === 'open' || message.type === 'close' || message.type === 'takeAll' || message.type === 'bandage' || message.type === 'drink') {
    const least = message.type === 'open' || message.type === 'close' ? -MAX_ID : 1;
    return isWhole(message.id, least, MAX_ID) ? { type: message.type, id: message.id } : null;
  }
  if (message.type === 'use' || message.type === 'recycle') {
    const { id, x, y } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID)
      ? { type: message.type, id, x, y } : null;
  }
  if (message.type === 'smash') {
    const { x, y } = message;
    return isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID) ? { type: 'smash', x, y } : null;
  }
  if (message.type === 'repair') {
    const { id, x, y, contract } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID) && (contract === undefined || isWhole(contract, 1, MAX_ID))
      ? { type: 'repair', id, x, y, ...(contract && { contract }) } : null;
  }
  if (message.type === 'write') return CRAFTS.includes(message.skill as Craft) ? { type: 'write', skill: message.skill as Craft } : null;
  if (message.type === 'askOrder') return CRAFTS.includes(message.skill as Craft) ? { type: 'askOrder', skill: message.skill as Craft } : null;
  if (message.type === 'handIn') {
    const { id, better } = message;
    return isWhole(id, 1, MAX_ID) && typeof better === 'boolean' ? { type: 'handIn', id, better } : null;
  }
  if (message.type === 'craft') {
    const { kind, material, x, y } = message;
    return typeof kind === 'string' && Object.hasOwn(RECIPES, kind) && (material === undefined || (isMaterial(material) && choicesFor(kind as Craftable).includes(material))) && isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID)
      ? { type: 'craft', kind: kind as Craftable, x, y, ...(material && { material }) } : null;
  }
  if (message.type === 'give') {
    const gift = { kind: message.kind, amount: message.amount };
    return isGift(gift) ? { type: 'give', ...gift } : null;
  }
  if (message.type === 'buy') {
    const { kind, amount } = message;
    return typeof kind === 'string' && isWare(kind) && isWhole(amount, 1, kindOf({ kind }).stacks ? MAX_STACK : 1)
      ? { type: 'buy', kind, amount } : null;
  }
  if (message.type === 'learn') {
    const { skill, to } = message;
    return typeof skill === 'string' && Object.hasOwn(SKILLS, skill) && isWhole(to, 1, LESSON_MOST) ? { type: 'learn', skill: skill as Skill, to } : null;
  }
  if (message.type === 'sell') {
    const { id, amount } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(amount, 1, MAX_STACK) ? { type: 'sell', id, amount } : null;
  }
  if (message.type === 'trade') return isWhole(message.id, 1, MAX_ID) ? { type: 'trade', id: message.id } : null;
  if (message.type === 'offer') {
    const { id, amount } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(amount, 0, MAX_STACK) ? { type: 'offer', id, amount } : null;
  }
  if (message.type === 'accept') {
    return isWhole(message.version, 1, Number.MAX_SAFE_INTEGER) ? { type: 'accept', version: message.version } : null;
  }
  if (message.type === 'offerHouse') return typeof message.on === 'boolean' ? { type: 'offerHouse', on: message.on } : null;
  if (message.type === 'cancel') return { type: 'cancel' };
  if (message.type === 'attack') return isWhole(message.id, -MAX_ID, MAX_ID) ? { type: 'attack', id: message.id } : null;
  if (message.type === 'ready') return typeof message.on === 'boolean' ? { type: 'ready', on: message.on } : null;
  if (message.type === 'cast') {
    const { spell, id } = message;
    return isSpell(spell) && isWhole(id, -MAX_ID, MAX_ID) ? { type: 'cast', spell, id } : null;
  }
  if (message.type === 'envenom') {
    const { id, weapon } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(weapon, 1, MAX_ID) ? { type: 'envenom', id, weapon } : null;
  }
  if (message.type === 'pick') {
    const { id, lock, x, y } = message;
    if (!isWhole(id, 1, MAX_ID)) return null;
    if (lock === undefined) return isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID) ? { type: 'pick', id, x, y } : null;
    return isWhole(lock, 1, MAX_ID) ? { type: 'pick', id, lock } : null;
  }
  if (message.type === 'look') return isWhole(message.id, 1, MAX_ID) ? { type: 'look', id: message.id } : null;
  if (message.type === 'draw') {
    const { id, on, size } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(on, 1, MAX_ID) && isDrawnSize(size) ? { type: 'draw', id, on, size } : null;
  }
  if (message.type === 'answer') return typeof message.yes === 'boolean' ? { type: 'answer', yes: message.yes } : null;
  if (message.type === 'healer' || message.type === 'pull' || message.type === 'forester' || message.type === 'agree' || message.type === 'hide' || message.type === 'search' || message.type === 'track') return { type: message.type };
  if (message.type === 'follow') return message.id === null || isWhole(message.id, -MAX_ID, MAX_ID) ? { type: 'follow', id: message.id } : null;
  if (message.type === 'accuse') {
    const { id, yes } = message;
    return isWhole(id, 1, MAX_ID) && typeof yes === 'boolean' ? { type: 'accuse', id, yes } : null;
  }
  if (message.type === 'lock') {
    const { what, lock } = message;
    return typeof what === 'string' && (Object.hasOwn(SKILLS, what) || Object.hasOwn(ATTRIBUTES, what)) && LOCKS.includes(lock as Lock)
      ? { type: 'lock', what: what as Skill | Attribute, lock: lock as Lock } : null;
  }
  if (message.type === 'stop' || message.type === 'demolish' || message.type === 'hire' || message.type === 'collectRent') return { type: message.type };
  if (message.type === 'build') {
    const { id, x, y, design, door } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID) && typeof design === 'string' && Object.hasOwn(HOUSE_DESIGNS, design) && (door === 'S' || door === 'E')
      ? { type: 'build', id, x, y, design: design as HouseDesign, door } : null;
  }
  if (message.type === 'house') {
    const { name, open, befriend, unfriend } = message;
    return (name === undefined || isHouseName(name)) && (open === undefined || typeof open === 'boolean')
      && (befriend === undefined || isName(befriend)) && (unfriend === undefined || isName(unfriend))
      ? {
        type: 'house', ...(name !== undefined && { name }), ...(open !== undefined && { open }),
        ...(befriend !== undefined && { befriend }), ...(unfriend !== undefined && { unfriend }),
      } : null;
  }
  if (message.type === 'dress') {
    const { id, name } = message;
    const looks = parseLooks(message.looks);
    return isWhole(id, 1, MAX_ID) && isName(name) && looks ? { type: 'dress', id, name, looks } : null;
  }
  if (message.type === 'dismiss' || message.type === 'notice') return isWhole(message.id, 1, MAX_ID) ? { type: message.type, id: message.id } : null;
  if (message.type === 'let') {
    const { spots, rent } = message;
    return isWhole(spots, 0, VENDORS.medium) && isWhole(rent, 1, MAX_RENT) ? { type: 'let', spots, rent } : null;
  }
  if (message.type === 'rent') {
    const { id, rent } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(rent, 1, MAX_RENT) ? { type: 'rent', id, rent } : null;
  }
  if (message.type === 'leaveGold' || message.type === 'collectGold') {
    const { id, amount } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(amount, 1, MAX_ID) ? { type: message.type, id, amount } : null;
  }
  if (message.type === 'stock' || message.type === 'purchase' || message.type === 'unstock') {
    const { id, item, amount, price, each } = message;
    if (!isWhole(item, 1, MAX_ID) || !isWhole(amount, 1, MAX_STACK)) return null;
    if (message.type === 'unstock') return { type: 'unstock', item, amount };
    if (!isWhole(price, 1, MAX_PRICE) || typeof each !== 'boolean') return null;
    if (message.type === 'purchase') return { type: 'purchase', item, amount, price, each };
    return isWhole(id, 1, MAX_ID) ? { type: 'stock', id, item, amount, price, each } : null;
  }
  if (message.type === 'evict' || message.type === 'turn') return isWhole(message.id, 1, MAX_ID) ? { type: message.type, id: message.id } : null;
  if (message.type === 'upkeep') {
    const { id, weeks } = message;
    return isWhole(id, 1, MAX_ID) && isWhole(weeks, 1, MOST_WEEKS + NEGLECT_MS / WEEK_MS) ? { type: 'upkeep', id, weeks } : null;
  }
  if (message.type === 'fix') {
    const { id, access } = message;
    return isWhole(id, 1, MAX_ID) && (access === null || ACCESS.includes(access as Access)) ? { type: 'fix', id, access: access as Access | null } : null;
  }
  return null;
}

/** The largest number the database can store as an id or a coordinate. */
const MAX_ID = 2 ** 31 - 1;

function isWhole(value: unknown, low: number, high: number): value is number {
  return Number.isInteger(value) && (value as number) >= low && (value as number) <= high;
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && isValidName(value);
}

export function isHouseName(value: unknown): value is string {
  return isSpeech(value) && value.length <= MAX_HOUSE_NAME;
}

function isSpeech(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_SPEECH && value === cleanSpeech(value);
}

function parseGuildCommand({ do: what, name, sign, id, yes, on, rank }: Record<string, unknown>): ClientMessage | null {
  const type = 'guild';
  if (what === 'leave' || what === 'disband') return { type, do: what };
  if (what === 'found') return isGuildName(name) && isGuildSign(sign) ? { type, do: what, name, sign } : null;
  if (what === 'invite') return isName(name) ? { type, do: what, name } : null;
  if (what === 'challenge') return isGuildName(name) || isGuildSign(name) ? { type, do: what, name } : null;
  if (what === 'fight') return typeof on === 'boolean' ? { type, do: what, on } : null;
  if (!isWhole(id, 1, MAX_ID)) return null;
  if (what === 'answer' || what === 'war') return typeof yes === 'boolean' ? { type, do: what, id, yes } : null;
  if (what === 'rank') return RANKS.includes(rank as Rank) ? { type, do: what, id, rank: rank as Rank } : null;
  return what === 'remove' || what === 'peace' || what === 'giveUp' ? { type, do: what, id } : null;
}

function parseChoice(value: unknown): Choice | null {
  if (typeof value !== 'object' || value === null) return null;
  const { template, skills, attributes, ...rest } = value as Record<string, unknown>;
  const looks = parseLooks(rest.looks);
  if (!looks) return null;
  if (template === undefined) return { looks };
  if (typeof template !== 'string') return null;
  if (template !== 'custom') return Object.hasOwn(TEMPLATES, template) ? { looks, template: template as Template } : null;
  if (typeof skills !== 'object' || !skills || typeof attributes !== 'object' || !attributes) return null;
  const start = { skills, attributes };
  return isAllowedStart(start) ? { looks, template, ...start } : null;
}

function parseDestination(value: unknown): Destination | null {
  if (typeof value !== 'object' || value === null) return null;
  const to = value as Record<string, unknown>;
  if (to.in === 'stack') return isWhole(to.id, 1, MAX_ID) ? { in: 'stack', id: to.id } : null;
  if (to.in === 'ground') {
    const { x, y } = to;
    return isWhole(x, 0, MAX_ID) && isWhole(y, 0, MAX_ID) ? { in: 'ground', x, y } : null;
  }
  if (to.in === 'worn') return { in: 'worn' };
  const at = parseSpot(to.at);
  if (at === undefined) return null;
  if (to.in === 'bag') return isWhole(to.id, 1, MAX_ID) ? { in: 'bag', id: to.id, at } : null;
  return to.in === 'pack' || to.in === 'bank' ? { in: to.in, at } : null;
}

/** A spot inside a container, null for any spot, or undefined when it is neither. */
function parseSpot(value: unknown): Point | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'object') return undefined;
  const { x, y } = value as Record<string, unknown>;
  return isWhole(x, 0, PACK_SIZE.width - ITEM_SIZE) && isWhole(y, 0, PACK_SIZE.height - ITEM_SIZE)
    ? { x, y } : undefined;
}
