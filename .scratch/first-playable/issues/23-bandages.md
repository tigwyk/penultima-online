# 23: Bandages

Status: resolved
Blocked by: 21

Spec: `../spec.md`, Stage 3 (Healing, Resurrection).
## What to build

- Double-click a bandage, then a character within 2 steps: yourself or another player. H uses one on yourself **[default]**. Ticket 12's targets are tiles; this needs a character as the target.
- It takes 5 seconds, or 4 on another **[default]**, and uses one bandage. Healing decides whether it works and how much health returns. Both may walk while they stay within reach **[default]**.
- Damage to the one who applies it interrupts it, and the bandage is lost **[default]**. A blow that misses does not.
- One bandage at a time per healer, and on each patient **[default]**. Nobody at full health can be bandaged, so that Healing cannot be raised on the healthy.
- Resurrection: with at least 80 Healing, use a bandage on a ghost within reach. It takes 10 seconds **[default]**, and works at the chance the skill gives. The ghost's player is asked first **[default]**, and returns with a tenth of its health **[default]**.
- Everyone near sees who is healing whom.

## Done when

- [x] Amounts, times and chances follow the skill with a fixed random source.
- [x] Damage, distance, death or the disappearance of either one ends it, and never uses more than one bandage.
- [x] Below 80 Healing a ghost cannot be helped. At 80 it can, and only when its player agrees.
- [x] Two healers on one patient in the same tick: only one begins.
- [x] In two browsers: one heals the other, and brings the other back from death.

## Comments

### Checked on 2026-12-27

- **Tests** (`death.test.ts`): times, amounts and chances by skill; one bandage used whatever ends it; one at a time for healer and patient, also in the same tick; under 80 Healing refused, from 80 on only if the ghost's player agrees.
- **In two browsers:** a new Warrior gave a Smith 21 health back; a character with 100 Healing brought another back from death, after one failed attempt, with the question answered in the other window. H on oneself worked in a fight and after it.
- The chance to bring someone back is 0% at 80 Healing, 25% at 85 and 100% at 100, because that is the same rule as for all skills. That makes "at least 80" of little use right at 80.
