# 11: Skills, attributes and starting templates

Status: ready-for-agent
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

- [ ] Tests with a fixed random source show that gains become rarer as a skill climbs and that no cap can be passed.
- [ ] A test reports how many attempts take a skill from 50 to 60 and from 90 to 100, so the pace can be judged. Record it under Comments.
- [ ] Creating a character twice, or choosing a template again for an existing one, never gives a second set of gear.
- [ ] Skills, attributes and gear survive a restart.
- [ ] In the browser: create one character of each template and see the right skills, gear and tasks.
