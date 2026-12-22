# Changelog

## Unreleased

- Reused cached actor variable totals for fast owned-item formulas that only need referenced `@item.*` fields.
- Narrowed owned-item variable invalidation so unrelated item system updates no longer force variable-value recalculation.
- Fixed nested update matching: editing a buff's description no longer counts as an activation or variable-definition change.
- Made slim item evaluation copy only referenced fields, and allowed deterministic universal rules to populate their cache without a complete actor-data clone. Class, size, and item-flag aliases can use this path as well.
- Removed repeated universal-rule sorting, duplicate dependency serialization, and cached copies of complete roll data held separately for each rule formula.
- Avoided recovery resets when completed item operations already match the prepared variable definitions; detect stale snapshots on remote actor updates and pre-update snapshot refills.
- Skip inactive or empty variable sources during item lifecycle invalidation, and write only changed variable slugs from the editor.
- Fixed the PF1 v11 numeric change-override structure and reused isolated source-info handling for parentless universal changes.
- Keep unsupported functions and PF1-synthesized item fields on their full evaluation path, and refresh dynamic actor filters instead of retaining stale applicability.
- Added regression tests, checks against PF1 v11.11 change application, and a reproducible calculation benchmark. See PERFORMANCE.md for measured scope and remaining limitations.

## 1.4.6

- Added up and down controls to reorder universal variable rules in the settings window.
- Confirmed new worlds still start with an empty universal-rule list and no built-in HP rule is registered.

## 1.4.5

- Fixed universal Hit Points rules by injecting them through PF1's `pf1AddDefaultChanges` hook, the same generated-change path used by PF1's Constitution HP change.

## 1.4.4

- Removed the built-in universal-rule templates; new worlds now start with an empty rule list while saved world rules remain unchanged.
- Fixed expanded PF1 targets recording the same universal-rule source once per target path.

## 1.4.3

- Fixed variables on unowned world and compendium items displaying as unresolved zeroes.
- Removed the pre-release universal-rule defaults migration.

## 1.4.2

- Changed each default `movement-speed` rule to add one third of the variable, rounded up to the next 5-foot increment.

## 1.4.1

- Rounded each default `movement-speed` rule up to the next 5-foot increment.

## 1.4.0

- Added Early, Normal, and Late evaluation priority to every actor and item variable.
- Kept cross-variable dependencies authoritative while ordering currently ready variables by priority and source order.
- Replaced the fixed self-reference pass with the unified priority-aware dependency scheduler.
- Preserved the previous Late behavior for legacy self-referencing variables that have no stored priority.

## 1.3.0

- Cached complete normalized actor variable plans, so repeated roll-data requests no longer rescan every owned item.
- Removed the duplicate actor-specific PF1 target-map build from universal-rule preparation and cached applicable rule sets across unchanged preparations.
- Reused prepared variable roll data across universal rules and shared identical deterministic formula results.
- Replaced quadratic variable dependency scheduling with an order-preserving dependency queue.
- Limited item invalidation to variable definitions, buff activation, and formulas that actually depend on item roll data.
- Retained a one-reset fallback when an actor or item operation leaves universal-rule preparation incomplete.
- Changed actor result storage to weak caches and corrected fallback change-override and specific-skill deferred handling.

## 1.2.4

- Fixed first-time variables added through owned items when PF1 had refreshed the variable definition cache without completing derived universal-rule application.
- Tracked completed universal-rule preparation separately from cached variable definitions.
- Made item create, update, and delete hooks recover the owning actor from the completed operation instead of relying only on the pre-operation item object.

## 1.2.3

- Fixed the first variable added to an already loaded actor or owned item retaining a stale empty universal-rule context.
- Added exact variable-definition invalidation with a single post-update preparation fallback when Foundry has not already prepared the new definitions.
- Cached empty actor variable snapshots and skipped PF1 target-map construction for actors without variables.

## 1.2.2

- Fixed priority select values becoming strings after an Add/Delete rerender and falling back to Early.
- Restored all non-acceleration defaults to Normal priority and acceleration defaults to Late.
- Made Normal the defensive first option for malformed legacy priority data.

## 1.2.1

- Changed all existing universal rules to Normal priority except rules referencing `@var.acceleration`, which remain Late.
- Made the Universal Variable Rules list scroll independently within a viewport-bounded, resizable window.
- Fixed the Set operator label displaying as a raw PF1 localization key.

## 1.2.0

- Added default automation for lethality, mortality, physical resistance, magical resistance, health, movement speed, and acceleration.
- Changed the untouched default ability-power spell attack and damage formulas from one point per 50 to one point per 100.

## 1.1.0

- Added a world-level Universal Variable Rules configuration menu.
- Included editable default rules for `attack-damage` and `ability-power`.
- Added PF1-style formulas and labels, the complete PF1 change target list, modifier types, Add/Set operators, and Early/Normal/Late priorities.
- Skipped rules before evaluation unless all referenced custom variables exist on the actor.
- Reused deterministic variable and rule results when their exact referenced values are unchanged.
- Added comparison, logical, and ternary support to the cached formula evaluator.
- Prevented numeric universal changes from rebuilding PF1 roll data during application.
- Applied prepared targets in one transient batch and retained deferred targets for PF1's normal roll handling.
- Avoided actor and item document updates for universal variable effects.

## 1.0.0

- Restored the actor custom variables editor for PF1 v11 / Foundry v13 sheets.
- Added item-stored custom variables with the same editor UI.
- Added item variables to owned actor `@var` roll data.
- Added stacking for actor and item variables with the same slug.
- Preserved legacy `mkah-pf1-custom-vars` flag reads and migrated saved data to `pf1-custom-variables`.
