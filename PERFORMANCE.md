# Performance Audit

Audited on 2026-09-09 against the module's current code and PF1 v11.11, using the existing `_pf1-v11-ref` reference checkout (release commit `418761d`). All production edits are in `custom-vars.mjs`. The module's manifest version remains unchanged; changes are recorded under Unreleased.

## Fixed Hotspots

- **Overbroad invalidation.** `changeIncludesPath` treated a nested `system` object as a replacement for every system field. A description edit on a buff therefore counted as an activation change and discarded definitions and evaluated totals. Matching now descends through nested updates and recognizes Foundry's deletion keys.
- **Whole-document copies.** The slim item path copied the complete item system even for `@item.level`. It now copies the referenced values only. Deterministic universal evaluation can populate its cache using a read-only view of prepared actor data without first cloning the whole actor. Aliases already supplied by the module, including `classes`, `size`, `dFlags`, and `bFlags`, participate in that check.
- **Repeated preparation overhead.** Applicable rules were merged and sorted again at every pipeline invocation. Static applicability and the already ordered pipeline lists are now reused. Variable dependencies are serialized once per evaluation request, without repeating unchanged path names and UUIDs. The redundant formula cache retaining complete actor roll-data objects was removed.
- **Unnecessary recovery resets.** Post-operation hooks invalidated already prepared definitions on remote operations, yet could miss old snapshots rebuilt between a pre-update hook and the actual update. Completion now compares the affected document's definitions against the snapshot before deciding whether to invalidate. Inactive buffs and items without usable variables skip lifecycle invalidation.
- **Redundant editor writes.** Saving one variable submitted all of its document's variable slugs. Saves now include only changed or deleted slugs and skip no-op updates.

## Correctness Checks

Optimizations also exposed existing correctness problems that were fixed:

- PF1 v11's `ItemChange.applyChange` uses numeric or null override entries. This module initialized new entries with a different object structure, which could produce NaN for non-stacking bonuses. Overrides now match v11 and parentless source information uses the existing isolated handler.
- Unsupported function calls could be classified as deterministic merely because the parser accepted their syntax. They now fall back to PF1 without being cached as fast formulas.
- The earlier item-field optimization removed actor-owned `@item.*` references from actor cache signatures. Actor and item reference ownership is now preserved.
- Dynamic rule filters were cached even after rejecting a rule, so a later actor change could not enable it. Dynamic filters are rechecked while static rule lists remain cached.
- PF1-synthesized item values such as `item.bFlags`, `item.size`, and `item.broken` use full item preparation; direct system values are not assumed equivalent.

## Measurement

`node tests/benchmark.mjs` exercises 40 variable-bearing buffs and 20 universal rules over 10 preparation calls, with unchanged inputs. These are instrumented module calls with mocked Foundry documents and change targets, not live-world timings or an end-to-end PF1 benchmark.

| Variable formula | Full actor builds before / after | Full item builds before / after | Variable evaluation batches before / after |
| --- | --- | --- | --- |
| `@item.level` | 1 / 0 | 0 / 0 | 1 / 1 |
| `@classes.fighter.level` | 200 / 0 | 0 / 0 | 1 / 1 |
| `@cl` | 200 / 200 | 8000 / 8000 | 200 / 200 |

The direct-item scenario also dropped its 40 complete item-system copies. Operation counts are the useful comparison; JavaScript runtime timings vary and exclude Foundry's preparation, rendering, network, and other modules.

## Remaining Cost

Full item-context formulas such as `@cl`, `@sl`, and `@class` still disable the actor-variable result cache. One such variable can make all universal rules use full evaluation. Dice and unsupported expressions also retain conservative evaluation. This remains a significant possible hotspot, as the `@cl` benchmark shows. Broadening that cache requires accounting for PF1's type-specific derived values and changes made by other modules, not simply retaining totals until variable flags change.

PF1 must still reapply transient numeric bonuses when it prepares an actor; skipping that application would lose the bonuses. Changes to actor inputs used by variable formulas must also recalculate even when the changed item itself contains no variables.

No live-world freeze measurement was performed. The tests demonstrate reduced calculation work on the specified paths and preservation of tested behavior, not elimination of the user's entire pause.

## Verification

```powershell
node --check custom-vars.mjs
node --test tests/performance.test.mjs tests/pf1-v11.test.mjs
node tests/benchmark.mjs
```

The 23 passing tests cover precise invalidation, cache reuse, changed inputs, source stacking and dependencies, item lifecycle events, remote updates, editor writes, HP pipeline rules, zero Set rules, non-stacking bonuses, and later rules observing earlier applied changes.

`tests/pf1-v11.test.mjs` executes the reference checkout's actual `ItemChange` and change-target code with a lightweight Foundry DataModel stub. Those three integration tests skip when the reference source is absent. They do not exercise the complete Foundry document lifecycle or sheet rendering.

Relevant upstream code is in `module/components/change.mjs`, `module/documents/actor/utils/apply-changes.mjs`, `module/documents/actor/actor-pf.mjs`, and `module/documents/item/item-pf.mjs` within the reference checkout.
