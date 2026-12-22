import assert from "node:assert/strict";
import test from "node:test";
import { actorWithItems, loadRuntime, rules } from "./runtime.mjs";

test("nested and flattened updates only match the changed field", () => {
  const { api } = loadRuntime();
  for (const changed of [{ system: { description: { value: "text" } } }, { "system.description.value": "text" }]) {
    assert.equal(api.changeIncludesPath(changed, "system.active"), false);
    assert.equal(api.changeIncludesPath(changed, "system.level"), false);
    assert.equal(api.changeIncludesPath(changed, "system.description"), true);
  }
  assert.equal(api.changeIncludesPath({ system: { "-=level": null } }, "system.level"), true);
  assert.equal(api.changeIncludesPath({ "system.-=uses": null }, "system.uses.max"), true);
  assert.equal(api.changeIncludesPath({ system: null }, "system.level"), true);
});

test("ordinary buff edits preserve variable caches", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems();
  const snapshot = api.getActorVariableSnapshot(actor);
  const item = actor.items[0];
  assert.equal(api.getItemVariableUpdateImpact(item, { system: { description: { value: "text" } } }), null);
  api.beginItemVariableUpdate(item, { system: { description: { value: "text" } } });
  assert.equal(api.getActorVariableSnapshot(actor), snapshot);
  assert.equal(api.getItemVariableUpdateImpact(item, { system: { level: 4 } }), "values");
  assert.equal(api.getItemVariableUpdateImpact(item, { system: { active: false } }), "definitions");
});

test("slim item evaluation never reads unrelated item data", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems();
  Object.defineProperty(actor.items[0]._source.system, "description", { enumerable: true, get() { throw Error("Unneeded description clone"); } });
  const data = api.buildItemRollDataForFormula(actor.items[0], {}, "@item.level");
  assert.equal(data.item.level, 2);
  assert.equal(Object.hasOwn(data.item, "description"), false);
});

test("deterministic universal rules do not clone the entire actor on a cold cache", () => {
  const { api, counts } = loadRuntime();
  const actor = actorWithItems();
  actor.system.details.biography = "x".repeat(100_000);
  api.setUniversalRulesCache({ rules: rules(20) });
  api.applyPreparedUniversalChanges(actor);
  assert.equal(counts.actorBuilds, 0);
  assert.equal(counts.evaluations, 1);
});

test("cached variables respond to changed fields, actor inputs and duplicate sources", () => {
  const { api, counts, resetCounts } = loadRuntime();
  const actor = actorWithItems("@item.level + @abilities.str.mod", 2);
  api.setUniversalRulesCache({ rules: rules() });
  const rule = api.getUniversalRules()[0];
  assert.equal(api.evaluateUniversalRule(rule, actor), 10);
  resetCounts();
  assert.equal(api.evaluateUniversalRule(rule, actor), 10);
  assert.equal(counts.evaluations, 0);
  actor.items[0].system.level = 5;
  assert.equal(api.evaluateUniversalRule(rule, actor), 13);
  actor.system.abilities.str.mod = 4;
  assert.equal(api.evaluateUniversalRule(rule, actor), 15);
});

test("actor-owned item references remain part of the actor cache signature", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems("2", 0);
  actor.flags = { "pf1-custom-variables": { vars: { power: { formula: "@item.level" } } } };
  const a = { item: { level: 3 } };
  api.applyActorVariables(actor, a);
  const b = { item: { level: 9 } };
  api.applyActorVariables(actor, b);
  assert.equal(a.var.power, 3);
  assert.equal(b.var.power, 9);
});

test("unsupported functions use PF1 and never become deterministic cached totals", () => {
  const { api } = loadRuntime();
  assert.equal(api.formulaUsesFastEvaluator("random()"), false);
  const actor = actorWithItems("random()");
  const a = {};
  const b = {};
  api.applyActorVariables(actor, a);
  api.applyActorVariables(actor, b);
  assert.notEqual(a.var.power, b.var.power);
});

test("dynamic rule filters can become applicable after an actor change", () => {
  const { api, context } = loadRuntime();
  context.pf1.config.buffTargets.attack.filters = { actor: { fn: (_definition, { actor }) => actor.system.enabled } };
  const actor = actorWithItems("2");
  actor.system.enabled = false;
  api.setUniversalRulesCache({ rules: rules() });
  assert.equal(api.getApplicableUniversalRules(actor).length, 0);
  actor.system.enabled = true;
  assert.equal(api.getApplicableUniversalRules(actor).length, 1);
});

test("fallback change overrides have the PF1 v11 numeric shape", () => {
  const { api } = loadRuntime();
  assert.equal(api.createUniversalChangeOverride().add.enh, null);
});

test("dependency order, stacking and late self references are preserved", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems("2", 2);
  actor.flags = { "pf1-custom-variables": { vars: {
    double: { formula: "@var.power * 2", priority: 1 },
    power: { formula: "@var.power / 2", priority: -1 },
  } } };
  const data = {};
  api.applyActorVariables(actor, data);
  assert.equal(data.var.power, 6);
  assert.equal(data.var.double, 12);
});

test("PF1 synthetic item fields retain the full item-data path", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems("@item.broken");
  const item = actor.items[0];
  item.isBroken = true;
  item._addTypeRollData = (data) => { data.item.broken = item.isBroken; };
  assert.equal(api.buildItemRollDataForFormula(item, {}, "@item.broken").item.broken, true);
  assert.equal(api.makeActorVariablePlan(actor, actor.system).cacheable, false);
});

test("null item fields override source data and objects are isolated", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems();
  const item = actor.items[0];
  item.system.level = null;
  item.system.uses = { value: 3 };
  const data = api.buildSlimItemRollData(item, {}, "@item.level + @item.uses");
  assert.equal(data.item.level, null);
  data.item.uses.value = 7;
  assert.equal(item.system.uses.value, 3);
});

test("deleting the module flag scope invalidates definitions", () => {
  const { api } = loadRuntime();
  for (const change of [
    { flags: { "-=pf1-custom-variables": null } },
    { "flags.pf1-custom-variables.-=vars": null },
    { "flags.pf1-custom-variables": { "vars.power.formula": "3" } },
  ]) assert.equal(api.hasVariableFlagChange(change), true);
  assert.equal(api.hasVariableFlagChange({ flags: { "another-module": { value: 2 } } }), false);
});

test("adding unrelated items neither rescans sources nor recalculates variables", () => {
  const { api, hooks, counts, resetCounts } = loadRuntime();
  const actor = actorWithItems("2");
  api.setUniversalRulesCache({ rules: rules() });
  api.applyPreparedUniversalChanges(actor);
  const unrelated = { ...actor.items[0], id: "unrelated", uuid: "Actor.actor.Item.unrelated", flags: {} };
  resetCounts();
  hooks.callAll("preCreateItem", unrelated, {}, { parent: actor });
  actor.items.push(unrelated);
  api.applyPreparedUniversalChanges(actor);
  hooks.callAll("createItem", unrelated, { parent: actor });
  assert.equal(counts.snapshots, 0);
  assert.equal(counts.evaluations, 0);
  assert.equal(actor.resetCount, 0);
});

test("inactive or empty variable items do not invalidate on create/delete", () => {
  const { api } = loadRuntime();
  const actor = actorWithItems();
  const item = actor.items[0];
  item.system.active = false;
  assert.equal(api.getItemVariableUpdateImpact(item, { flags: item.flags }, { lifecycle: true }), null);
  item.system.active = true;
  item.flags["pf1-custom-variables"].vars = {};
  assert.equal(api.getItemVariableUpdateImpact(item, { flags: item.flags }, { lifecycle: true }), null);
});

test("completed remote item edits do not reset an already prepared actor", () => {
  const { api, hooks } = loadRuntime();
  const actor = actorWithItems("2");
  api.setUniversalRulesCache({ rules: rules() });
  api.applyPreparedUniversalChanges(actor);
  hooks.callAll("updateItem", actor.items[0], { flags: actor.items[0].flags }, { parent: actor });
  assert.equal(actor.resetCount, 0);
});

test("pre-update snapshot refill cannot hide new definitions", () => {
  const { api, hooks } = loadRuntime();
  const actor = actorWithItems("2");
  const item = actor.items[0];
  api.setUniversalRulesCache({ rules: rules() });
  api.applyPreparedUniversalChanges(actor);
  const changed = { "flags.pf1-custom-variables.vars.power.formula": "9" };
  hooks.callAll("preUpdateItem", item, changed, { parent: actor });
  api.applyPreparedUniversalChanges(actor);
  item.flags["pf1-custom-variables"].vars.power.formula = "9";
  hooks.callAll("updateItem", item, changed, { parent: actor });
  assert.equal(api.evaluateUniversalRule(api.getUniversalRules()[0], actor), 9);
  assert.equal(actor.resetCount, 1);
});

test("removed variable items and inactive buffs stop contributing", () => {
  const { api, hooks } = loadRuntime();
  const actor = actorWithItems("2", 2);
  api.setUniversalRulesCache({ rules: rules() });
  api.applyPreparedUniversalChanges(actor);
  const removed = actor.items.pop();
  hooks.callAll("deleteItem", removed, { parent: actor });
  assert.equal(api.evaluateUniversalRule(api.getUniversalRules()[0], actor), 2);
  actor.items[0].system.active = false;
  hooks.callAll("updateItem", actor.items[0], { system: { active: false } }, { parent: actor });
  assert.equal(api.getApplicableUniversalRules(actor).length, 0);
});

test("remote actor flag edits refresh previously prepared definitions", () => {
  const { api, hooks } = loadRuntime();
  const actor = actorWithItems("2", 0);
  api.setUniversalRulesCache({ rules: rules() });
  api.applyPreparedUniversalChanges(actor);
  actor.flags = { "pf1-custom-variables": { vars: { power: { formula: "7" } } } };
  hooks.callAll("updateActor", actor, { flags: actor.flags });
  assert.equal(api.evaluateUniversalRule(api.getUniversalRules()[0], actor), 7);
});

test("variable editor saves only changed slugs and skips no-op updates", async () => {
  const { api } = loadRuntime();
  const actor = actorWithItems("2");
  const item = actor.items[0];
  item.flags["pf1-custom-variables"].vars.other = { formula: "3", priority: 0 };
  const updates = [];
  item.update = async (data) => updates.push(data);
  const source = api.makeSource({ key: "item", document: item, editable: true });
  await api.saveSource(source);
  assert.equal(updates.length, 0);
  source.variables.power.formula = "9";
  await api.saveSource(source);
  assert.deepEqual(Object.keys(updates[0]), ["flags.pf1-custom-variables.vars.power"]);
});
