import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { loadRuntimeV12, ruleV12 } from "./runtime-v12.mjs";

function fixture(rows) {
  const runtime = loadRuntimeV12();
  const downloads = [];
  runtime.api.foundry.utils.saveDataToFile = (data, type, filename) => downloads.push({ data, type, filename });
  runtime.api.game.settings.set = () => { throw new Error("Export must not save world settings"); };
  const app = vm.runInContext("new UniversalRulesConfig()", runtime.api);
  app._readRules = () => rows;
  return { ...runtime, app, downloads };
}

test("JSON export preserves current editor rules and order without saving settings", () => {
  const rows = [
    ruleV12({ id: "second", label: "Current unsaved label", formula: "@var.power * 3", priority: -1 }),
    ruleV12({ id: "first", operator: "set", priority: 1 }),
    ruleV12({ id: "blank", formula: " " }),
  ];
  const before = structuredClone(rows);
  const r = fixture(rows);
  r.app._exportRules();
  assert.equal(r.downloads.length, 1);
  assert.equal(r.downloads[0].type, "application/json");
  assert.equal(r.downloads[0].filename, "pf1-custom-variables-universal-rules.json");
  assert.deepEqual(JSON.parse(r.downloads[0].data), { rules: rows.slice(0, 2) });
  assert.deepEqual(rows, before);
  assert.match(r.downloads[0].data, /\n  "rules":/);
});

test("an empty rule list exports valid JSON", () => {
  const r = fixture([]);
  r.app._exportRules();
  assert.deepEqual(JSON.parse(r.downloads[0].data), { rules: [] });
});

test("invalid rules receive the same validation as Save and do not download", () => {
  const r = fixture([ruleV12({ formula: "42" })]);
  assert.throws(() => r.app._exportRules(), /Invalid universal variable rule/);
  assert.equal(r.downloads.length, 0);
  assert.equal(r.notices.length, 1);
});
