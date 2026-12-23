# PF1 Custom Variables

## Project versions

| System | Source | Version |
| --- | --- | --- |
| PF1 v11 | repository root | 1.4.6 |
| PF1 v12 | `pf1-v12/` | 2.0.0-alpha.5 |

The versioned distributions are in `dist/`. Pre-release versions are marked `alpha`.


This is a Foundry VTT v13 retrofit inspired by MKAh/Mana's archived `mkah-pf1-custom-vars` module for Pathfinder 1e.

It targets PF1 v11.10-v11.11 on Foundry v13.

The module adds a Custom Variables editor to the Settings tab of PF1 character and NPC sheets. It also adds the same editor to the Advanced tab of PF1 item sheets. Variables are exposed in roll data as `@var.slug`.

## Actor and Item Variables

Actor variables are stored on the actor.

Item variables are stored on the item as document flags, so they travel with the item when it is copied, embedded, exported, or moved to a compendium. When an item with variables is owned by an actor, its variables are merged into that actor's `@var` roll data and shown on the actor's Custom Variables editor.

Variables on unowned world and compendium items are evaluated in their item sheets, including dependencies between variables on the same item.

Buff item variables only contribute to their owning actor while the buff is active.

If multiple actor or owned-item variables use the same slug, their evaluated totals are added together for actor roll data. This includes multiple entries with the same slug on the same actor or item.

Each variable has an **Evaluation Priority** of Early, Normal, or Late. Priority orders variables that are ready to evaluate; a referenced variable is still resolved first even when its dependent has an earlier priority. Same-priority variables retain source order.

New variables default to Normal. Existing self-referencing formulas such as `floor(@var.abilitypower * 0.5)` that predate this setting are treated as Late to preserve their previous behavior, and can then be changed manually.

## Universal Variable Rules

World GMs can open **Configure Rules** under the module's settings and create any number of world-wide PF1-style changes. Each row has the familiar change fields:

- **Label** controls the source name shown in the roll.
- **Formula** can use custom variables, such as `floor(@var.attack-damage / 50)`.
- **Operator** uses PF1's normal Add or Set behavior.
- **Target** uses PF1's normal change targets, including abilities, defenses, saves, skills, speeds, health, spell statistics, attacks, and damage.
- **Modifier** uses PF1's normal modifier types and stacking rules.
- **Priority** orders universal rules relative to other universal rules as Early, Normal, or Late.

New worlds start with an empty universal-rule list. Rules already saved in a world's module settings are preserved across upgrades.

A rule is skipped before formula evaluation unless every custom variable it references exists on the actor or an active owned item. Prepared targets are applied transiently during PF1 actor preparation, while deferred targets are handed to PF1's normal roll code. No actor or item documents are updated.

Supported deterministic arithmetic, comparison, logical, function, and ternary formulas are cached from their exact referenced values. An unrelated actor update can therefore reapply the existing numeric changes without rebuilding PF1 roll data or reevaluating those formulas. The cache is recalculated when a variable definition or one of its referenced values actually changes.

Both empty and populated actors cache their normalized variable definitions, owned-item sources, and applicable universal rules. Repeated roll-data requests do not rescan owned items, and universal-rule preparation does not rebuild PF1's actor-specific target dictionary. Rules with identical deterministic formulas share their prepared result when their referenced data is unchanged.

Unrelated item updates leave these caches intact. Variable flag edits, active buff changes, and item-data-dependent formulas invalidate only the affected actor state. If Foundry or PF1 completes only part of actor preparation during an update, the module detects that incomplete state and performs one recovery reset.

Direct item-field formulas copy only their referenced fields. Nested item updates are checked at the actual changed path, and completed operations that already match the prepared variable definitions do not cause another actor reset. Formulas needing PF1's full item context, such as `@cl`, remain on the conservative evaluation path. See [PERFORMANCE.md](PERFORMANCE.md) for the audit, benchmark, and test commands.

## Flags and API

Variables are stored by slug. A slug with one entry is stored as an object, and a slug with multiple entries is stored as an array:

```js
flags["pf1-custom-variables"].vars[slug] = { id, formula, priority };
flags["pf1-custom-variables"].vars[slug] = [{ id, formula, priority }, { id, formula, priority }];
```

This module intentionally does not read or migrate the archived module's old flag scope.

```js
game.modules.get("pf1-custom-variables").api.getVariables(actorOrItem);
game.modules.get("pf1-custom-variables").api.getUniversalRules();
game.modules.get("pf1-custom-variables").api.resetActor(actor);
game.modules.get("pf1-custom-variables").api.resetItem(item);
```
