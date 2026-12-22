# Changelog — PF1 v12 distribution

## 2.0.0-alpha.5 - 2026-12-18

- Moved item Custom Variables below Script Calls and above Active Effects on the Advanced tab.
- Matched the native Flags and Script Calls heading and divider styling.
- Moved Custom Variables directly above Settings in actor sheets' Toggle Controls menu.

## 2.0.0-alpha.4 - 2026-12-18

- Added **Import JSON** beside Export JSON in Universal Variable Rules.
- Validated the complete file before replacing the editor list. Imported rules are applied to the world only when Save Rules is clicked.
- Supported exported files and plain rule arrays, preserving their order and translating legacy PF1 references.
- Kept imported custom skill/profile targets selected even when the corresponding actor is absent.
- Left the current list unchanged when a file is invalid, unreadable or the file picker is cancelled.

## 2.0.0-alpha.3 - 2026-12-18

- Added **Export JSON** to Universal Variable Rules. The download includes the current editor values and rule order, including unsaved edits, without updating world settings.
- Used the same validation for Save and Export, omitting blank draft rows and excluding derived runtime data from the file.
- Removed the descriptive text from the Universal Variable Rules window and its module settings entry.

## 2.0.0-alpha.2 — 2026-12-18

- Fixed the PF1 system compatibility maximum so Foundry's package loader accepts PF1 12.0 and later v12 releases. The first alpha used `12`, which the loader compared as an exact version rather than a generation bound.
- Added **Toggle Controls → Custom Variables** to character and NPC sheets, opening a dedicated actor variable window with existing actor and active owned-item entries.
- Kept owner editing and observer read-only access, hid the entry in limited sheet views, and reused the actor's open editor window.
- Registered the window as a document sheet so actor updates refresh its contents.
- Waited for the shared editor template before initial rendering.
- Added regression checks against Foundry v14's actual supported-system loader and header-menu callback, plus editor routing, permissions, source rows and template loading.

## 2.0.0-alpha.1 — 2026-12-18

- Created a dedicated PF1 12.x / Foundry v14 distribution; preserved the PF1 v11 runtime and manifest.
- Updated PF1 hooks to `pf1.rollData`, `pf1.change.defaults` and `pf1.actor.prepareDerivedData`.
- Registered every universal rule as a transient native v12 `MetaChange`, evaluated during PF1's sorted application pass. Removed the separate post-preparation application and v11 source-info/override emulation.
- Preserved native bonus stacking, HP handling, zero-valued Set changes, source breakdown and deferred roll support.
- Switched full actor/item roll data to PF1 v12's returned-object APIs, retaining derived skills, casting profiles, item caster level and class levels affected by energy drain.
- Retained dependency-aware variable evaluation and deterministic formula caches, with conservative native evaluation for model-transformed fields.
- Rebuilt variable definitions at the native change collection point so remote changes enter the same preparation.
- Moved actor variables into the new Character Settings window and adapted item editing to v12's sheet editability.
- Converted the universal rule configuration to ApplicationV2 with native Handlebars loading and namespaced dice APIs.
- Added custom skill/profile targets and in-memory translation of legacy formula paths and change target IDs.
- Preserved existing module flags, world settings and public module API.
