import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { actorWithItems, loadPF1Changes, loadRuntime, rules } from "./runtime.mjs";

const hasPF1Source = existsSync(new URL("../_pf1-v11-ref/module/components/change.mjs", import.meta.url));

function fixture(formula = "2") {
  const runtime = loadRuntime();
  loadPF1Changes(runtime);
  const actor = actorWithItems(formula);
  actor.system.attributes = { attack: { general: 0 }, damage: { general: 0 }, hp: { max: 10 } };
  actor.changeFlags = {};
  actor.sourceInfo = {};
  actor.changeOverrides = {};
  actor.changes = new Map();
  actor.getRollData = () => { throw new Error("Numeric changes must not request PF1 roll data"); };
  return { ...runtime, actor };
}

test("PF1 v11 applies non-stacking universal bonuses on a new override target", { skip: !hasPF1Source }, () => {
  const { api, actor } = fixture();
  api.setUniversalRulesCache({ rules: [
    { ...rules()[0], modifier: "enh" },
    { ...rules()[0], id: "stronger", formula: "@var.power * 2", modifier: "enh" },
  ] });
  api.applyPreparedUniversalChanges(actor);
  assert.equal(actor.system.attributes.attack.general, 4);
  assert.equal(actor.sourceInfo["system.attributes.attack.general"].positive.length, 1);
});

test("later rules see actor fields altered by earlier rules", { skip: !hasPF1Source }, () => {
  const { api, actor } = fixture("@item.level + @attributes.attack.general");
  api.setUniversalRulesCache({ rules: [
    rules()[0], { ...rules()[0], id: "damage", target: "damage" },
  ] });
  api.applyPreparedUniversalChanges(actor);
  assert.equal(actor.system.attributes.attack.general, 2);
  assert.equal(actor.system.attributes.damage.general, 4);
  assert.equal(actor.changes.size, 1);
  for (const change of actor.changes.values()) change.applyChange(actor);
  assert.equal(actor.system.attributes.damage.general, 4);
  actor.system.attributes.attack.general = 0;
  actor.system.attributes.damage.general = 0;
  actor.sourceInfo = {};
  actor.changeOverrides = {};
  api.applyPreparedUniversalChanges(actor);
  assert.equal(actor.system.attributes.damage.general, 4);
});

test("HP pipeline changes and zero Set rules keep native PF1 application", { skip: !hasPF1Source }, () => {
  const { api, actor } = fixture();
  api.setUniversalRulesCache({ rules: [
    { ...rules()[0], target: "mhp" },
    { ...rules()[0], id: "zero", operator: "set", formula: "@var.power - 2" },
  ] });
  const changes = [];
  api.appendActorPipelineUniversalChanges(actor, changes);
  assert.equal(changes.length, 1);
  const targets = api.ensureUniversalChangeOverrides(actor, changes[0]);
  api.applyUniversalChange(actor, changes[0], targets);
  assert.equal(actor.system.attributes.hp.max, 12);
  actor.system.attributes.attack.general = 8;
  api.applyPreparedUniversalChanges(actor);
  assert.equal(actor.system.attributes.attack.general, 0);
});
