# PF1 Custom Variables distributions

| Track | Source | Module version | Foundry | PF1 |
| --- | --- | --- | --- | --- |
| PF1 v11 | Existing project root | 1.4.6 | 12–13 | 11.10–11.11 |
| PF1 v12 | `pf1-v12/` | 2.0.0-alpha.5 | 14.370-14.x | 12.x |

The project root's existing module files are preserved. The legacy archive includes the current local 1.4.6 source, including its existing Unreleased performance work. Each distribution has its own manifest. Both retain the ID `pf1-custom-variables` to preserve flag and setting access across upgrades.

Build both archives and matching manifests:

```powershell
./scripts/build-dist.ps1
```

Or build one track with `-Target pf1-v11` or `-Target pf1-v12`. Outputs are written beneath `dist/pf1-v11/` and `dist/pf1-v12/`. Each ZIP contains only its own installable `pf1-custom-variables/` directory. Source references, tests and the other distribution are excluded.

The generated manifests are local distribution manifests. Published `manifest` and `download` URLs have not been configured; a release host and separate update channels would be needed to support Foundry's automatic updater.

## Verification

```powershell
node --check custom-vars.mjs
node --check pf1-v12/custom-vars.mjs
node --test --experimental-test-isolation=none tests/performance.test.mjs tests/pf1-v11.test.mjs tests/pf1-v12.test.mjs tests/foundry-v14-compatibility.test.mjs tests/actor-variables-v14.test.mjs tests/universal-rules-export.test.mjs tests/universal-rules-import.test.mjs
node tests/benchmark.mjs
node tests/benchmark-v12.mjs
```

The isolation option avoids spawning test subprocesses in restricted environments. These tests make no changes to a live world. The v11 integration tests use `_pf1-v11-ref`; the v12 tests use released source from an installed PF1 source map or source checkout. Set `PF1_V12_SYSTEM` to the installed system directory or `PF1_V12_SOURCE` to its source `module` directory when needed. The v12 tests fail explicitly when its sources are unavailable.

The v12 tests execute upstream Change, MetaChange, change sorting/application, skill compatibility and character target resolution with lightweight Foundry/document fixtures. They cover native hooks, bonus stacking, priority, HP, zero Set, morale immunity, missing variables, skill/profile/movement targets, migrated paths, cross-source dependencies, returned item context, energy-drained class levels, remote definition edits and buff activation. The additional Foundry tests execute its actual package loader and header-menu click code. Set `FOUNDRY_APP_DIRECTORY` to the Foundry `resources/app` directory if it is installed outside the default location.

These checks do not substitute for running a migrated world, rendering sheets in Foundry, checking permissions as connected players or profiling a real game. Version 2.0.0-alpha.5 remains an initial compatibility release pending those checks.

## Sources reviewed

- [Foundry v14 public API](https://foundryvtt.com/api/v14/), including the locally installed 14.371 ApplicationV2 and Handlebars code.
- [Foundry 14.370](https://foundryvtt.com/releases/14.370) and [14.371](https://foundryvtt.com/releases/14.371) release notes.
- [PF1 v12.0 release notes](https://gitlab.com/foundryvtt_pathfinder1e/foundryvtt-pathfinder1/-/releases/v12.0), plus the installed 12.0 manifest and sources embedded in its source map.
- PF1 v12 source: `documents/actor.mjs`, `documents/item.mjs`, actor/item data models, `models/components/change.mjs`, `utils/apply-changes.mjs`, `utils/internal.mjs`, `utils/compatibility.mjs`, Character Settings and item sheet implementations/templates.
- Existing PF1 v11.11 reference checkout and the module's regression suite.
