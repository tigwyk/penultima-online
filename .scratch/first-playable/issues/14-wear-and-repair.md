# 14: Wear and repair

Status: ready-for-agent
Blocked by: 13

Spec: `../spec.md`, Stage 2 (Wear). Read "Wear" in `GLOSSARY.md`.

## What to build

- Tools, weapons, shields and armour have durability and a maximum. In this stage only pickaxes and axes lose any, by being used. Weapons and armour follow in stage 3 through the same function.
- Repair at an anvil with Blacksmithing **[default]**: restores durability to the maximum, uses a few ingots, and permanently lowers the maximum. A failed repair lowers the maximum further **[default]**.
- At zero, the item is destroyed and its owner is told. Warn once when it is nearly worn out.
- Tooltips show durability.

## Done when

- [ ] Any mix of use and repair ends with the item destroyed.
- [ ] The tool that breaks during gathering stops the work, and the last result is still handed over once.
- [ ] Durability and maximum survive a restart.
- [ ] A test reports roughly how much ore one ordinary pickaxe brings in, with and without repairs. It must be clearly more than the pickaxe costs. Record it under Comments.
