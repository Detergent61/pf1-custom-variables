# Validation - 2.0.0-alpha.5

Date: 2026-12-18. Reference versions: Foundry 14.371 and PF1 12.0.

- Both module entry points pass Node syntax checks.
- All 23 existing PF1 v11/performance regression checks pass.
- All 23 added PF1 v12 checks pass, using released upstream change application, target resolution and skill compatibility code with lightweight document and DataModel fixtures.
- Ten additional checks cover the actual Foundry package loader, the native header-menu click workflow, actor/NPC controls, observer permissions, limited views, window reuse, source rows and template preloading.
- Three export checks cover current unsaved values, rule order, empty exports, validation, and avoiding world-setting writes.
- Five import checks cover export/import round trips, delayed world-setting writes, empty imports, malformed and partially invalid files, legacy references, absent profile targets, file selection, cancellation and read errors. The complete suite has 64 passing checks.
- The original module runtime, assets, manifest and documentation were compared against their pre-update SHA-256 hashes.
- The archives are built separately with matching manifests and exclude source references and development tests.

The native v12 checks cover hook registration, modifier stacking, sorted rule evaluation, roll sources, HP, zero Set changes, priority, missing variables, morale immunity, skill/profile/movement targets, legacy path translation, remote edits, inactive buffs, source stacking, dependencies, full item contexts, energy-drained class levels, synthesized item caster level, and configuration targets.

The new loader regression reproduced alpha.1 failing with PF1 12.0 before the manifest fix. The updated manifest passes the same native loader for 12.0, 12.0.1, 12.1 and 12.11, and rejects 11.11 and 13.0.

## Calculation workload

Instrumented fixtures: 40 variable-bearing buffs, 20 universal rules, 10 preparations.

| Formula | Full actor roll-data builds | Full item roll-data builds |
| --- | ---: | ---: |
| `@item.level` | 0 | 0 |
| `@classes.fighter.level` | 200 | 0 |
| `@cl` | 8,200 | 8,000 |

Full item contexts call native actor roll data internally, which is included in the v12 actor-build count. These counts measure the fixture workload, not real-world freezes or browser performance. Native class data is deliberately used for class formulas because PF1 v12 adjusts those levels for energy drain. Complex item-context formulas retain the existing conservative evaluation path.

## Remaining checks

No live world was changed. Full-world migration, actual Foundry sheet rendering, connected-player permissions and end-to-end profiling have not been tested. This release remains alpha pending those checks.
