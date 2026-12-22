import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { loadRuntimeV12, ruleV12 } from "./runtime-v12.mjs";

function fixture() {
  const runtime = loadRuntimeV12();
  const initial = [ruleV12({ label: "Existing rules" })];
  runtime.api.setUniversalRulesCache({ rules: initial });
  const writes = [], downloads = [], messages = [];
  runtime.api.game.settings.set = async (scope, key, value) => writes.push({ scope, key, value });
  runtime.api.foundry.utils.saveDataToFile = (data) => downloads.push(data);
  runtime.api.ui.notifications.info = (message) => messages.push(message);
  const app = vm.runInContext("new UniversalRulesConfig()", runtime.api);
  app.rules = initial;
  app._readRules = () => app.rules;
  app.renderCount = 0;
  app.render = () => { app.renderCount++; };
  return { ...runtime, app, initial, writes, downloads, messages };
}

test("an exported rules file imports with its full content and order before Save", async () => {
  const r = fixture();
  const exported = [ruleV12({ id: "last", label: "Damage", target: "damage", priority: -1 }), ruleV12({ id: "first", operator: "set", priority: 1 })];
  r.app.rules = exported;
  r.app._exportRules();
  const json = r.downloads[0];
  r.app.rules = r.initial;
  assert.equal(r.app._importRules(json), true);
  r.app._exportRules();
  assert.deepEqual(JSON.parse(r.downloads[1]), JSON.parse(json));
  assert.equal(r.app.renderCount, 1);
  assert.equal(r.writes.length, 0);
  assert.equal(r.api.getUniversalRules()[0].label, "Existing rules");
  await r.app._updateObject();
  assert.equal(r.writes.length, 1);
  assert.equal(r.writes[0].key, "universalRules");
  assert.deepEqual(Array.from(r.writes[0].value.rules.map((rule) => rule.id)), ["last", "first"]);
});

test("an empty JSON rules array clears the editor and waits for Save", () => {
  const r = fixture();
  assert.equal(r.app._importRules("[]"), true);
  assert.equal(r.app.rules.length, 0);
  assert.equal(r.writes.length, 0);
  assert.equal(r.api.getUniversalRules().length, 1);
});

test("malformed or partially invalid imports preserve the complete existing list", () => {
  const r = fixture();
  const invalid = [
    "{", "null", '"text"', "{}", '{"rules":{}}', '{"rules":[null]}',
    JSON.stringify({ rules: [ruleV12(), ruleV12({ id: "bad", target: "unknown" })] }),
    JSON.stringify({ rules: [ruleV12({ formula: "42" })] }),
    JSON.stringify({ rules: [ruleV12({ formula: 42 })] }),
    JSON.stringify({ rules: [ruleV12({ formula: "" })] }),
  ];
  for (const json of invalid) {
    assert.equal(r.app._importRules(json), false);
    assert.equal(r.app.rules, r.initial);
  }
  assert.equal(r.app.renderCount, 0);
  assert.equal(r.writes.length, 0);
  assert.equal(r.notices.length, invalid.length);
});

test("legacy references and absent custom profiles remain available after import", async () => {
  const r = fixture();
  const data = { rules: [
    ruleV12({ target: "cl.book.custom", formula: "@var.power + @attributes.speed.land.total" }),
    ruleV12({ id: "skill", target: "skill.kpl" }),
  ] };
  assert.equal(r.app._importRules("\uFEFF" + JSON.stringify(data)), true);
  assert.equal(r.app.rules[0].target, "cl.profile.custom");
  assert.equal(r.app.rules[0].formula, "@var.power + @movement.land.total");
  assert.equal(r.app.rules[1].target, "skill.knowledge.planes");
  const context = await r.app._prepareContext({});
  const targets = context.rules[0].targetGroups.flatMap((group) => group.targets);
  assert.ok(targets.some((target) => target.value === "cl.profile.custom" && target.selected));
  assert.equal(r.writes.length, 0);
});

test("Import JSON selects and reads a file and handles cancellation and read errors", async () => {
  const r = fixture();
  const listeners = {};
  let selected = 0, reads = 0;
  const file = { name: "rules.json" };
  const input = {
    files: [file], value: "rules.json", click: () => { selected++; },
    addEventListener: (name, callback) => { listeners[name] = callback; },
  };
  const button = { addEventListener: (_name, callback) => { listeners.open = callback; } };
  r.app.element = {
    querySelector: (selector) => selector === "[data-rule-import-file]" ? input
      : selector === '[data-rule-action="import"]' ? button : null,
    querySelectorAll: () => [],
  };
  r.api.foundry.utils.readTextFromFile = async (selectedFile) => {
    assert.equal(selectedFile, file);
    reads++;
    return JSON.stringify({ rules: [ruleV12({ label: "From file" })] });
  };
  r.app._onRender({}, {});
  listeners.open();
  assert.equal(selected, 1);
  await listeners.change();
  assert.equal(r.app.rules[0].label, "From file");
  assert.equal(input.value, "");
  const imported = r.app.rules;
  input.files = [];
  await listeners.change();
  assert.equal(reads, 1);
  assert.equal(r.app.rules, imported);
  input.files = [file];
  r.api.foundry.utils.readTextFromFile = async () => { throw new Error("Read failed"); };
  await listeners.change();
  assert.equal(r.app.rules, imported);
  assert.equal(r.notices.length, 1);
  assert.equal(r.writes.length, 0);
});
