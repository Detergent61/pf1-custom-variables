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
