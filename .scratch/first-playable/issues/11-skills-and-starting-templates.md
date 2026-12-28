# 11: Skills, attributes and starting templates

Status: resolved
Blocked by: 10

Spec: `../spec.md`, Stage 2 (Skills, Attributes, Starting templates).

## What to build

- Seven skills from 0 to 100 in steps of 0.1 **[default]**, and three attributes. One function decides whether using a skill succeeds and whether it rises: the higher the skill, the rarer the gain, and tasks that are far too easy or impossible teach nothing. Randomness comes from the simulation's random source.
- Using a skill can also raise its attribute **[default]**: Swordsmanship, Mining, Lumberjacking and Blacksmithing raise Strength; Archery, Tactics and Healing raise Dexterity.
- Caps: 100 for each skill and 700 together; 100 for each attribute and 225 together. No skill locks yet.
- Strength now sets carrying capacity, replacing the fixed 50. Health and stamina are calculated and shown, but nothing uses them before stage 3.
- Character creation: typing an unused name offers a tint and a template before entering. An existing name logs straight in. Characters from stage 1 choose a template on their next visit and stay where they are.
- Templates **[default]**, all with 100 gold and a backpack:

| | Skills | Strength / Dexterity / Intelligence | Gear |
|---|---|---|---|
| Warrior | Swordsmanship 50, Tactics 40, Healing 30 | 45 / 25 / 10 | Sword, shield, bandages |
| Archer | Archery 50, Tactics 40, Healing 30 | 30 / 40 / 10 | Bow, arrows, bandages |
| Smith | Blacksmithing 50, Mining 50, Lumberjacking 30 | 50 / 20 / 10 | Pickaxe, axe, a few ingots |

- A skills window, a message when a skill rises, and a short list of suggested tasks for each template. The list names only things that already work; later tickets add to it.
- The bots choose templates too.

## Done when

- [x] Tests with a fixed random source show that gains become rarer as a skill climbs and that no cap can be passed.
- [x] A test reports how many attempts take a skill from 50 to 60 and from 90 to 100, so the pace can be judged. Record it under Comments.
- [x] Creating a character twice, or choosing a template again for an existing one, never gives a second set of gear.
- [x] Skills, attributes and gear survive a restart.
- [x] In the browser: create one character of each template and see the right skills, gear and tasks.

## Comments

### Built on 2026-12-27

- Rules are in `src/shared/skills.ts`, templates in `src/shared/templates.ts`. Later tickets call `Simulation.useSkill(id, skill, task)`. A task has two ends: the skill where it becomes possible (20% chance) and the skill where it cannot fail. Outside them it teaches nothing. A failed attempt can teach too.
- Nothing in the game uses a skill before ticket 12, so in the browser the message for a rising skill was only seen by feeding it in by hand.
- Pace, in attempts at a task that suits every skill, for each ten points from 0 to 100: 212, 239, 268, 310, 360, 443, 575, 814, 1,393, 5,204. So 50 to 60 takes 443, and 90 to 100 takes 5,204. At 2 seconds each, as ticket 12 plans, that is about 15 minutes and 2.9 hours. Change it with the constants at the top of `skills.ts`.
- Attributes rise by whole points, more rarely than skills. Health is 50 + half of Strength; stamina is Dexterity.
- A login may carry the choice of tint and template. The server uses it only for a character without a template, so repeating it does nothing. The browser sends it again when it reconnects, in case the server crashed before the new character was saved.
- Characters from before this ticket keep their place and items, are offered their old tint, and get the gear on top. That can overload them until they drop something.
- No template contains a bag, and nothing sells or makes one yet. Only older characters have them.
- One minute with 300 bots and 20,000 ground items: 95% of ticks under 7.2 ms spread out and 8.3 ms crowded, no corrections. Restart checks, normal and forced: 300 of 300.
- Checked in the browser: one new character of each template, an existing name, and an older character. Not tried: a screen reader, touch, and small screens.
