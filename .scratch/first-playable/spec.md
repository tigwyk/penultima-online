# First Playable

Vocabulary: `GLOSSARY.md`. Decisions behind this spec: `docs/adr/0001` to `0008`.
Items marked **[default]** were chosen while writing the spec, not agreed in the design interview. Change them freely.

## Goal

Prove the game is worth continuing. In one small town and its surrounding wilderness, several players can walk around, chat, gather, craft a weapon, kill a monster, loot its corpse, and find everything still there after a server restart.

## Out of scope

Houses, upkeep and vendors (stage 5). Magic, reagents and mana use (stage 6). Lawless Lands, PvP, crime and guilds (stage 7). Also: ground height, visible equipment, sound, phones, player theft, and any global chat or auction house.

The whole first-playable map is Heartland, so players cannot attack each other.

## Foundations

- TypeScript on client and server. Phaser draws the world; windows and text are HTML elements over the canvas. Node.js server, plain WebSockets, PostgreSQL.
- The server decides everything. The client sends intentions (walk, use, attack, move item) and the server validates range, ownership, timing, weight and message shape for each. Malformed or excessive messages are rejected without harming the shard.
- The simulation takes commands, a clock and a random source as inputs, so tests can run it without a network, a database or real time.
- The simulation ticks 10 times per second **[default]**.
- A spatial grid determines what each player is told about. Players receive only what is within 20 tiles **[default]**.
- Every position stores x, y and height. Height is always 0 for now.

### Saving

- Between ticks, capture all changes since the last snapshot, then write them in one PostgreSQL transaction. Start at least every 60 seconds minus the time a write takes, so a crash loses at most 60 seconds.
- Only one snapshot is written at a time. If a write fails, its changes are kept for the next attempt and an error is logged.
- Never save one player or item separately, including at logout.
- On a normal shutdown signal: stop accepting commands, write a final snapshot, release the shard lock, exit.
- At startup: take an exclusive database lock before loading the world. If another process holds it, wait.

## Stage 1: walk, chat, survive a restart

- **Login:** type a name to get that character. This development login works only when the server is bound to the local machine; the server refuses to start with it enabled on any other address. Removed in stage 4.
- **Map:** 256 x 256 tiles **[default]**, generated once from a fixed seed, then hand-edited and committed. Contains a town with an inn, a smithy, a healer and a shopkeeper, plus forest, rock and water. Drawn in chunks, so cost depends on the screen and not the map size.
- **Scale:** tiles are 64 x 32 pixels and characters stand about 43 pixels tall, all shown at twice that size.
- **Movement:** tile by tile in 8 directions, smoothed between tiles. Hold a mouse button to walk towards the cursor, or use WASD. Walking takes 400 ms per tile and running 200 ms **[default]**. Terrain and objects block; characters do not block each other **[default]**. No diagonal steps between two blocked tiles **[default]**.
- **Chat:** speech appears over the speaker's head and reaches characters within 15 tiles **[default]**. Text is always displayed as plain text, never as markup, and is limited to 200 characters **[default]**.
- **Leaving:** a character vanishes at once inside the inn. Elsewhere it lingers for two minutes. Reconnecting takes control of the lingering character; a second login to the same character replaces the first.
- **Placeholder art:** SmallScaleInt's 2D Fantasy tileset, at half size, and its characters at natural size, tinted per character. Its license allows commercial use but not sharing the raw files, so they are never committed. The same creator's animal pack fits too, but get its license in writing before release.

### Done when

- Two browsers see each other walk and speak.
- After a normal restart, characters are exactly where they were. After a forced kill, they are where they were no more than 60 seconds earlier.
- Starting a second server for the same shard waits instead of loading the world.
- **Bot test:** 300 bots walking and talking for 10 minutes, both spread out and with 100 of them in one screen. The 95th percentile tick takes under 50 ms **[default]**, including during snapshots, and memory does not grow steadily. If this fails, revisit ADR 0001 before stage 2.
- **Art test:** characters stand and walk convincingly on 64 x 32 tiles. Passed on 2026-12-27.

## Stage 2: items, gathering, blacksmithing

- **Items:** every item is in exactly one place: on a tile, in a container, or worn. Moving one is a single step that either fully happens or does not.
- **Bags:** items are placed freely inside bags, which can hold other bags. Limits: 5 levels of nesting and 125 items per container **[default]**. A bag can never end up inside itself.
- **Weight:** carrying capacity comes from Strength. Being over the limit prevents walking **[default]**.
- **Ground items** vanish after one hour.
- **Trade:** two players exchange items in a window where both must accept. Any change clears both acceptances.
- **Skills:** 0 to 100 each, with a 700 cap, rising through use and more slowly as they climb. The first seven are Swordsmanship, Archery, Tactics, Healing, Mining, Lumberjacking and Blacksmithing. These cannot exceed 700 together, so skill locks wait until an eighth skill exists.
- **Attributes:** Strength, Dexterity and Intelligence, up to 100 each and 225 combined **[default]**. Strength sets health and carrying capacity; Dexterity sets stamina and swing speed. Intelligence is stored but does nothing yet.
- **Starting templates:** Warrior, Archer and Smith **[default]**, each setting relevant skills to 20-50. A player may change them, or put a start together: up to three skills of at most 50 points each and 120 together, and attributes of 10 to 60 that add up to 80. Basic gear and tools follow from the skills. New characters choose a name, tint and start, then arrive in town with a short list of suggested tasks.
- **Gathering:** use a pickaxe on rock or an axe on trees. Each rock and tree holds a limited amount of its own and regrows in about an hour.
- **Blacksmithing:** smelt ore into ingots at a forge, then craft from a menu at an anvil. Skill sets the chance of success and of exceptional quality, which adds the maker's name. Failure consumes some material **[default]**. Recipes: sword, axe, pickaxe, shield and one set of armour; axes and pickaxes also need wood **[default]**.
- **Wear:** use lowers durability. A repair restores it but permanently lowers the maximum. At zero the item is destroyed.
- **Shopkeeper:** buys basic goods cheaply and sells tools, bows, arrows and bandages.
- **Gold log:** every creation and destruction of gold is recorded with its reason and amount.

### Done when

- A new Smith can mine, smelt, craft, sell and repair using only the interface.
- Killing the server at any moment during trades and item moves never duplicates an item or saves half a trade.
- Two players grabbing the same ground item in the same tick results in exactly one of them holding it.
- The bot test still passes with 20,000 items on the ground **[default]**.

## Stage 3: combat, monsters, death

- **Combat:** choose a target and swing automatically on a weapon timer while in range. Hit chance comes from weapon skill, damage from the weapon, Strength and Tactics. Archery needs a clear line of sight and uses arrows.
- **Healing:** bandages take time to apply and are interrupted by damage **[default]**.
- **Monsters:** two kinds, one weak and one dangerous: skeletons and skeleton knights **[default]**. They wander, chase, and return home beyond a set distance. Spawn areas have a population limit and refill a few minutes after kills.
- **Loot:** monsters leave corpses with gold and materials. Only whoever dealt the most damage can loot one for the first two minutes, then anyone can **[default]**.
- **Player death:** the character becomes a ghost, which can walk and see but not act. Everything carried or worn stays on the corpse, which only its owner can loot. The corpse decays after 15 minutes with its contents. No skill loss.
- **Resurrection:** by the town healer for free **[default]**, or by another player with at least 80 Healing **[default]**.
- **Lingering characters** can be attacked and killed by monsters.

### Done when

- A player can craft a sword, kill a monster with it, loot the corpse, die, be resurrected and recover their belongings.
- A corpse, its contents and its remaining decay time survive a restart; so does a ghost.
- Closing the browser mid-fight does not save the character.
- The bot test still passes with all spawn areas full and bots fighting.
- **The real test:** a handful of friends play for an evening and want to come back. This needs stage 4's accounts if they are not on your local machine.

## Stage 4: accounts, moderation, a small public test

Not part of the first playable itself, but needed before anyone else can play it. Agreed in the design interview, except what is marked.

- **Accounts:** sign in with a link sent by email. No passwords. Two characters per account, one online at a time. That some people make extra accounts is accepted.
- **Talking:** private messages and mute, beside overhead speech. No global channel.
- **Moderation:** players can report. A simple admin tool can kick, ban and show chat logs.
- **Invitation only [default]:** only invited addresses can sign in during the test.
- **Privacy [default]:** chat logs are kept for 30 days. Players can read what is stored about them and why, and delete their account.
- **Hosting:** one Node.js service and PostgreSQL on Railway, with a daily backup. A planned restart is announced in the game with a countdown. Nothing is created there until the user asks.

### Done when

- Someone invited, on another network, signs in by email, makes a character and plays, with no development login anywhere.
- Nobody can enter as someone else's character, and nobody who is banned can enter.
- A deployment is announced, saves the world, and brings everyone back without anyone reloading the page.
- A backup has been restored and holds the world it should.
- The bot test passes on the real host, or the number of players it can carry is known and enforced.
- **The real test:** a handful of friends play for an evening and want to come back.

## Testing

- Rules are tested through the simulation's commands and results, with a fixed clock and random source.
- Saving is tested against a real PostgreSQL database, including forced kills.
- A few end-to-end tests connect through real WebSockets. The bot client is reused for these and for the load test.

## Risks

- One Node.js process for 300 players is unproven until the stage 1 bot test.
- The placeholder characters have their gear and shadows drawn in and no mining or woodcutting animations. An attack animation stands in for those. Checked for stage 3: `Attack3` is a bow shot and `Die` ends lying down, so archery and corpses are covered. Most attack sheets have white effects drawn into their later frames.
