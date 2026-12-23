# PF1 Custom Variables

Define named values on actors and items and use them in formulas as `@var.slug`. Matching actor and active-item variables combine, and dependency and priority ordering control evaluation.

---

## Requirements

- Pathfinder 1e 12.x on Foundry VTT 14 for the current release.

---

## Actor and Item Variables

Define named values on actors and items and use them in formulas as `@var.slug`. Matching actor and active-item variables combine, and dependency and priority ordering control evaluation.

---

## Universal Variable Rules

Define world-wide PF1 change rules using custom variables, targets, modifier types, and priorities. Rules can be exported to JSON and imported for review before saving.

---

> The following usage reference describes the PF1 v12 release. For PF1 v11, see the [earlier documentation](docs/previous-readme.md).

## Creating and Using Variables

On a character or NPC sheet, open **Toggle Controls → Custom Variables**. On an item, use **Advanced → Custom Variables**. Add a variable with a slug and a formula, then use it in PF1 formulas as `@var.slug`. For example, a variable with the slug `bonus` is available as `@var.bonus`.

Values with the same slug on an actor and its active owned items add together. Inactive buffs do not contribute. Item variables travel with the item when it is copied, exported or placed in a compendium. Early, Normal and Late priorities order variables whose dependencies are ready; referenced variables resolve before variables that depend on them.

### Universal variable rules

A GM can open **Configure Rules** in the module settings to create world-wide PF1 changes based on custom variables. Each rule has a formula, an Add or Set operator, a PF1 change target, modifier type and priority. Referenced `@var` values must exist on the actor or an active owned item for the rule to apply. PF1's native change processing handles ordering, stacking and derived statistics.

Available rule targets include PF1's global change targets, custom skills and spellcasting profiles, including saved profile targets whose actors are absent. The module translates supported older PF1 formula paths and targets in memory when read; it does not bulk-rewrite documents when enabled.

**Export JSON** saves the current editor values, including unsaved edits, without changing world settings. **Import JSON** replaces the editor's list after validation; review it and select **Save Rules** to apply it. Invalid files leave the existing editor list unchanged. The [PF1 v12 guide](pf1-v12/README.md) lists legacy formula translations and the module API.

For macros, `game.modules.get("pf1-custom-variables").api` provides `getVariables(actorOrItem)`, `getUniversalRules()` and `openActorVariables(actor)`, along with `resetActor(actor)` and `resetItem(item)` to remove the respective variable flags.

---

## Installation

- **PF1 v12:** version 2.0.5, source in [`pf1-v12/`](pf1-v12/).
- **PF1 v11:** version 1.4.6, source in the repository root.

Download the appropriate ZIP from the repository’s [Releases](../../releases) page. Shut down Foundry and extract it. Place the extracted module folder in `Data/modules`; if the archive contains files at its root, place those files inside a `Data/modules/pf1-custom-variables` folder. Confirm that `Data/modules/pf1-custom-variables/module.json` exists. Enable the module and its required dependencies in the world. Install only the distribution matching your PF1 and Foundry versions; both release lines use the same module ID.

These repositories are private, so Foundry cannot use an unauthenticated GitHub release URL as an automatic installation or update manifest. Download the ZIP from GitHub when updating.

---

## Usage

Open **Custom Variables** from an actor’s Toggle Controls or an item’s Advanced tab. GMs can open **Configure Rules** in the module settings. See the [PF1 v12 guide](pf1-v12/README.md) for rule evaluation and legacy paths.

---

## License

See [LICENSE](LICENSE) for the MIT license and original copyright notice.

---

## Credits

Inspired by MKAh/Mana’s archived `mkah-pf1-custom-vars`. See [LICENSE](LICENSE) for the original copyright notice.
