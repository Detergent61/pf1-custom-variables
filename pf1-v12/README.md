# PF1 Custom Variables — PF1 v12 distribution

Version **2.0.5** targets **PF1 12.x** on **Foundry VTT 14.370 or later within v14**. The reference versions are PF1 **12.0** and Foundry **14.371**.

This is an initial compatibility release. Automated checks use PF1 12.0's released change and target code with lightweight document fixtures. Full Foundry world operation and visual rendering still require in-world testing.

## Installation and saved data

Extract the `pf1-custom-variables` folder into Foundry's `Data/modules` directory, replacing the prior distribution of this module. The two distributions share the same module ID and cannot be enabled together in one installation.

Actor and item variables retain the flag scope `flags.pf1-custom-variables.vars`. World rules retain the `pf1-custom-variables.universalRules` setting. Installing this release performs no bulk writes to actors, items or settings.

The PF1 v11 distribution remains separately available. Use it with its declared PF1 11.10–11.11 / Foundry 12–13 compatibility range.

## Custom variables

On a character or NPC sheet, open **Toggle Controls → Custom Variables**. This opens a dedicated actor window with the actor's variables and contributions from active owned items. It reuses the existing flag data and updates with its actor. Owners can edit; observers can view read-only values. The control is hidden in limited sheet views.

The Custom Variables control appears directly above Settings. On an item, use the **Advanced** tab; Custom Variables appears below Script Calls, using the same native section heading and dividers as Flags and Script Calls. Item editing follows the sheet's Play/Edit mode and document permissions.

Use variables in formulas as `@var.slug`. Actor and owned-item entries with the same slug add together, including duplicate entries on one document. Inactive buffs do not contribute. Item flags travel with copied, exported and compendium items. Variables on unowned items are evaluated locally.

Early, Normal and Late priorities order entries whose dependencies are ready. Referenced variables resolve first. Legacy self-referencing entries without an explicit priority retain their Late behavior.

## Universal variable rules

As GM, open **Configure Rules** in this module's settings. A rule contains a label, formula, Add/Set operator, PF1 change target, modifier type and priority. New worlds start with no rules; existing rules remain available.

Click **Export JSON** to download the current editor rules, including unsaved edits, as `pf1-custom-variables-universal-rules.json`. The file contains a `rules` array with each rule's editable fields in their displayed order. Export uses the same validation as Save, skips blank draft rows, and leaves world settings unchanged.

Click **Import JSON** and choose an exported rules file to replace the editor's list. Review the imported rules, then click **Save Rules** to apply them to the world. A plain rules array is also accepted. Invalid files leave the current list unchanged. Existing PF1 v11 references are translated as usual, and custom skill/profile targets remain selectable even when their actors are absent.

Every referenced `@var` must exist on the actor or an active owned item before a rule is added. Rules are transient PF1 v12 `MetaChange` instances in the native change pipeline. PF1 handles change order, modifier stacking, derived statistics, health processing and roll sources. Values are evaluated when the sorted native pass reaches that rule, so later rules can use earlier changes.

The target list includes PF1's global targets, world actors' custom skills and spellcasting profiles, and saved profile targets whose actors are absent. Synthetic actors already available through Foundry's actor collection are included.

## Legacy paths

Stored module formulas and universal targets are translated in memory when read. Existing document and world-setting data remain untouched until explicitly saved through the editor.

| PF1 v11 reference | PF1 v12 reference |
| --- | --- |
| `skill.kpl` target | `skill.knowledge.planes` |
| `skill.crf.subSkills.alchemy` target | `skill.craft.alchemy` |
| `cl.book.primary` target | `cl.profile.primary` |
| `concentration.book.primary` target | `concentration.profile.primary` |
| `@skills.kpl.rank` | `@skills.knowledge.subSkills.planes.rank` |
| `@attributes.speed.land.total` | `@movement.land.total` |
| `@attributes.spells.spellbooks.primary.cl.total` | `@spells.primary.cl.total` |
| `@spellbook` | `@spellcasting` |

Skill translation uses PF1's own compatibility map. Review formulas relying on other changed PF1 internals or custom data supplied by another module.

## API

```js
const api = game.modules.get("pf1-custom-variables").api;
api.getVariables(actorOrItem);
api.getUniversalRules();
api.openActorVariables(actor);
await api.resetActor(actor); // Remove actor variable flags
await api.resetItem(item);  // Remove item variable flags
```

## Activation and PF1 Content

The first alpha incorrectly declared a PF1 system maximum of `12`. Foundry v14's module manager treats that as a major-version bound, while its package loader uses an exact version comparison and rejects PF1 `12.0`. This release declares the upper bound as `12.999.999`, retaining separation from PF1 v13 while allowing PF1 v12 releases.

An error mentioning `pf1RegisterSources` with a failing `pf-content.js` callback comes from PF1 Content's legacy registry integration. This module does not register that hook or depend on PF1 Content. Its compatibility issue is separate from the corrected activation manifest.

## Reference material

- [PF1 v12.0 release notes](https://gitlab.com/foundryvtt_pathfinder1e/foundryvtt-pathfinder1/-/releases/v12.0)
- [Foundry v14 API](https://foundryvtt.com/api/v14/)
- [Foundry 14.370 release notes](https://foundryvtt.com/releases/14.370)
- [Foundry 14.371 release notes](https://foundryvtt.com/releases/14.371)
