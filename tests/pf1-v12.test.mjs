import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { fixtureV12, loadRuntimeV12, prepareV12, ruleV12 } from "./runtime-v12.mjs";

function fixture(formula = "2", rules = [ruleV12()]) {
  const runtime = loadRuntimeV12();
  const documents = fixtureV12(runtime, formula);
  runtime.api.setUniversalRulesCache({ rules });
  return { ...runtime, ...documents };
}

test("v12 uses native hooks and loads without deprecated globals", () => {
  const { hooks, api } = fixture();
  for (const name of ["pf1.rollData", "pf1.change.defaults", "pf1.actor.prepareDerivedData", "getHeaderControlsActorSheetPF", "renderItemSheetPF"]) assert.ok(hooks.events[name]);
  for (const name of ["pf1GetRollData", "pf1AddDefaultChanges", "pf1PrepareDerivedActorData", "renderActorSheetPF"]) assert.equal(hooks.events[name], undefined);
  assert.equal(api.Actor, undefined);
  assert.equal(api.FormApplication, undefined);
  assert.equal(api.RollPF, undefined);
});

test("universal changes are applied by PF1 v12 with native stacking", () => {
  const r = fixture("2", [ruleV12({ modifier: "enh" }), ruleV12({ id: "stronger", formula: "@var.power * 2", modifier: "enh" })]);
  const changes = prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 4);
  assert.equal(r.actor.changeOverrides["system.attributes.attack.general"].add.enh.value, 4);
  assert.equal(changes.length, 2);
  assert.equal(r.actor.changes.size, 2);
  assert.equal(r.counts.actorBuilds, 0);
});

test("native sorted changes evaluate after earlier targets and keep roll sources", () => {
  const r = fixture("@item.level + @attributes.attack.general", [ruleV12(), ruleV12({ id: "damage", target: "damage" })]);
  const changes = prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 2);
  assert.equal(r.actor.system.attributes.damage.general, 4);
  assert.equal(changes[1].value, 4);
  assert.ok(changes[1].isEvaluated);
  assert.equal(changes[1].formula, "@var.power");
  assert.ok(changes[1].formulaPart.startsWith("4"));
});

test("HP rules use the same native pass and update dependent HP values", () => {
  const r = fixture("2", [ruleV12({ target: "mhp" })]);
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.hp.max, 12);
  assert.equal(r.actor.system.attributes.hp.value, 10);
});

test("Set rules apply an evaluated zero", () => {
  const r = fixture("2", [ruleV12({ operator: "set", formula: "@var.power - 2" })]);
  r.actor.system.attributes.attack.general = 8;
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 0);
});

test("native priority controls rule order before target order", () => {
  const r = fixture("@item.level + @attributes.attack.general", [ruleV12(), ruleV12({ id: "damage", target: "damage", priority: 1 })]);
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.damage.general, 2);
  assert.equal(r.actor.system.attributes.attack.general, 2);
});

test("rules missing any referenced variable are skipped before evaluation", () => {
  const r = fixture("2", [ruleV12({ formula: "@var.power + @var.missing" })]);
  assert.equal(prepareV12(r, r.actor).length, 0);
  assert.equal(r.counts.rolls, 0);
});

test("native change flag handling skips morale bonuses", () => {
  const r = fixture("2", [ruleV12({ modifier: "morale" })]);
  r.actor.changeFlags.add("immuneToMorale");
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 0);
});

test("v11 skill and spellbook targets translate without losing saved settings", () => {
  const r = fixture("2", [ruleV12({ target: "skill.kpl" }), ruleV12({ id: "profile", target: "cl.book.primary" })]);
  const rules = r.api.getUniversalRules();
  assert.equal(rules[0].target, "skill.knowledge.planes");
  assert.equal(rules[1].target, "cl.profile.primary");
  assert.equal(rules.length, 2);
});

test("legacy formula paths are translated using PF1's actual skill map", () => {
  const { api } = fixture();
  assert.equal(api.normalizeFormula("@skills.kpl.rank + @skills.crf.subSkills.alchemy.mod + @attributes.speed.land.total + @attributes.spells.spellbooks.primary.cl.total + @spellbook.cl.total"),
    "@skills.knowledge.subSkills.planes.rank + @skills.craft.subSkills.alchemy.mod + @movement.land.total + @spells.primary.cl.total + @spellcasting.cl.total");
  assert.equal(api.normalizeFormula("@var.speed + @item.level"), "@var.speed + @item.level");
});

test("v12 skill targets use real nested skill paths and remain roll changes", () => {
  const r = fixture("2", [ruleV12({ target: "skill.kpl" })]);
  r.actor.system.skills.knowledge = { subSkills: { planes: { mod: 3 } } };
  const changes = prepareV12(r, r.actor);
  assert.equal(r.actor.system.skills.knowledge.subSkills.planes.mod, 5);
  assert.deepEqual(Array.from(changes[0].getTargets(r.actor)), ["system.skills.knowledge.subSkills.planes.mod"]);
  assert.equal(r.api.pf1.utils.changes.getHighestChanges(changes)[0].value, 2);
});

test("profile caster levels use v12 spellcasting paths", () => {
  const r = fixture("2", [ruleV12({ target: "cl.book.primary" })]);
  r.actor.system.spells.primary = { cl: { total: 5 } };
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.spells.primary.cl.total, 7);
});

test("movement rules target the new movement model", () => {
  const r = fixture("2", [ruleV12({ target: "landSpeed" })]);
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.movement.land.total, 32);
});

test("remote new item variables are visible in the same preparation", () => {
  const r = fixture();
  r.item.flags["pf1-custom-variables"].vars = {};
  prepareV12(r, r.actor);
  r.item.flags["pf1-custom-variables"].vars.power = { formula: "3", priority: 0 };
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 3);
  r.hooks.callAll("updateItem", r.item, { flags: r.item.flags }, {});
  assert.equal(r.actor.resetCount, 0);
});

test("remote buff deactivation removes definitions without stale cached rules", () => {
  const r = fixture();
  prepareV12(r, r.actor);
  r.item.system.active = false;
  r.actor.system.attributes.attack.general = 0;
  assert.equal(prepareV12(r, r.actor).length, 0);
  assert.equal(r.actor.getRollData().var?.power, undefined);
});

test("same-name sources stack and dependency evaluation remains authoritative", () => {
  const r = fixture("@var.base * 2");
  r.actor.flags["pf1-custom-variables"] = { vars: { base: { formula: "3", priority: -1 }, power: { formula: "1" } } };
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 7);
  assert.equal(r.actor.getRollData().var.power, 7);
});

test("full item contexts use returned v12 roll data and preserve evaluated variables", () => {
  const r = fixture("@cl + @spellcasting.cl.total");
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 14);
  assert.ok(r.counts.itemBuilds > 0);
  const result = r.api.buildItemRollData(r.item, { var: { another: 6 } });
  assert.equal(result.var.another, 6);
  assert.equal(result.cl, 7);
  assert.equal(result.item.cl, 9);
});

test("class formulas use native roll-data levels after energy drain", () => {
  const r = fixture("@classes.fighter.level");
  r.actor.classes.fighter = { unlevel: 8, level: 8 };
  r.actor.system.attributes.energyDrain = 2;
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 6);
  assert.ok(r.counts.actorBuilds > 0);
});

test("unowned item hook evaluates its stored variables", () => {
  const r = fixture();
  r.item.actor = null;
  const result = { item: { level: 2 } };
  r.hooks.callAll("pf1.rollData", r.item, result);
  assert.equal(result.var.power, 2);
});

test("synthesized item caster level avoids the direct-field shortcut", () => {
  const r = fixture("@item.cl");
  r.item.system.cl = 1;
  prepareV12(r, r.actor);
  assert.equal(r.actor.system.attributes.attack.general, 9);
});

test("target menu includes custom actor skills and spellcasting profiles", async () => {
  const r = fixture();
  r.actor.itemTypes.skill.push({ system: { fullIdentifier: "customSkill", fullName: "Custom Skill" } });
  r.actor.itemTypes.spellcasting.push({ name: "Wizard", system: { identifier: "arcane" } });
  r.api.game.actors.set(r.actor.id, r.actor);
  const data = await vm.runInContext("new UniversalRulesConfig()._prepareContext({})", r.api);
  const targets = data.rules[0].targetGroups.flatMap((g) => g.targets);
  assert.ok(targets.some((t) => t.value === "skill.customSkill"));
  assert.ok(targets.some((t) => t.value === "cl.profile.arcane"));
});

test("saved custom targets remain selected when the relevant actor is absent", async () => {
  const r = fixture("2", [ruleV12({ target: "cl.profile.custom" })]);
  const data = await vm.runInContext("new UniversalRulesConfig()._prepareContext({})", r.api);
  assert.ok(data.rules[0].targetGroups.flatMap((g) => g.targets).some((t) => t.value === "cl.profile.custom" && t.selected));
});

test("v12 manifest and templates separate compatibility and use ApplicationV2 forms", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../pf1-v12/module.json", import.meta.url)));
  const legacy = JSON.parse(fs.readFileSync(new URL("../module.json", import.meta.url)));
  assert.equal(manifest.id, legacy.id);
  assert.equal(manifest.compatibility.minimum, "14.370");
  assert.equal(manifest.relationships.systems[0].compatibility.minimum, "12.0");
  assert.equal(legacy.relationships.systems[0].compatibility.maximum, "11.11");
  assert.equal(manifest.relationships.systems[0].compatibility.maximum, "12.999.999");
  const template = fs.readFileSync(new URL("../pf1-v12/universal-rules.hbs", import.meta.url), "utf8");
  assert.doesNotMatch(template, /<form/);
  assert.match(template, /<section/);
});
