import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";
import { fixtureV12, loadRuntimeV12 } from "./runtime-v12.mjs";

function fixture() {
  const r = loadRuntimeV12();
  return { ...r, ...fixtureV12(r) };
}

test("character and NPC sheets add one dedicated Toggle Controls entry", () => {
  const r = fixture();
  for (const type of ["character", "npc"]) {
    r.actor.type = type;
    const sheet = { actor: r.actor };
    const controls = [{ action: "settings" }];
    r.hooks.callAll("getHeaderControlsActorSheetPF", sheet, controls);
    r.hooks.callAll("getHeaderControlsActorSheetPF", sheet, controls);
    assert.equal(controls.length, 2);
    assert.equal(controls[0].label, "PF1CustomVariables.Title");
    assert.equal(controls[0].ownership, "OBSERVER");
    assert.equal(typeof controls[0].onClick, "function");
    assert.equal(controls[1].action, "settings");
  }
});

test("native Foundry header-menu click opens and reuses the actor window", () => {
  const r = fixture();
  const coreRoot = process.env.FOUNDRY_APP_DIRECTORY ?? path.join(process.env.LOCALAPPDATA, "Programs/Foundry Virtual Tabletop/resources/app");
  const source = fs.readFileSync(path.join(coreRoot, "client/applications/api/application.mjs"), "utf8");
  const start = source.indexOf("  *_headerControlContextEntries() {");
  const end = source.indexOf("\n  /* -------------------------------------------- */", start);
  vm.runInContext(`class NativeMenuFixture { ${source.slice(start, end)} }; globalThis.NativeMenuFixture = NativeMenuFixture;`, r.api);
  const controls = [];
  r.hooks.callAll("getHeaderControlsActorSheetPF", { actor: r.actor }, controls);
  const menu = new r.api.NativeMenuFixture();
  menu.options = { actions: {} };
  menu._headerControlButtons = () => controls;
  const entry = [...menu._headerControlContextEntries()][0];
  entry.onClick({}, {});
  const first = r.actor.apps.variables;
  assert.ok(first instanceof r.api.foundry.applications.api.DocumentSheetV2);
  assert.equal(first.document, r.actor);
  assert.equal(first.lastRenderOptions.force, true);
  assert.equal(first.lastRenderOptions.focus, true);
  entry.onClick({}, {});
  assert.equal(r.actor.apps.variables, first);
});

test("limited views and insufficient actor permissions do not expose variables", () => {
  const r = fixture();
  const controls = [];
  r.hooks.callAll("getHeaderControlsActorSheetPF", { actor: r.actor, limited: true }, controls);
  assert.equal(controls.length, 0);
  r.actor.testUserPermission = () => false;
  r.hooks.callAll("getHeaderControlsActorSheetPF", { actor: r.actor }, controls);
  assert.equal(controls.length, 0);
  assert.equal(r.api.openActorVariables(r.actor), null);
});

test("unrelated actor types and item sheets receive no actor control", () => {
  const r = fixture();
  const controls = [];
  r.actor.type = "vehicle";
  r.hooks.callAll("getHeaderControlsActorSheetPF", { actor: r.actor }, controls);
  r.hooks.callAll("getHeaderControlsActorSheetPF", { item: r.item }, controls);
  assert.equal(controls.length, 0);
});

test("new window preserves actor and active item source rows and totals", () => {
  const r = fixture();
  r.actor.flags["pf1-custom-variables"] = { vars: { power: { formula: "3" } } };
  const inactive = { ...r.item, id: "inactive", uuid: "Actor.actor.Item.inactive", system: { active: false } };
  r.actor.items.set(inactive.id, inactive);
  vm.runInContext("renderVariableEditor = (options) => options;", r.api);
  const result = r.api.createActorCustomVarEditor(r.actor, { editable: true });
  assert.equal(result.sources.size, 2);
  assert.equal(result.sources.get("actor").document, r.actor);
  assert.equal(result.sources.get("item.item").document, r.item);
  assert.equal(result.emptySourceKey, "actor");
  assert.equal(result.showSource, true);
  assert.equal(result.rollData.var.power, 5);
  const rows = r.api.buildRows(result.sources, result);
  assert.equal(rows.filter((row) => row.slug === "power").length, 2);
  assert.deepEqual(Array.from(rows.filter((row) => row.slug === "power").map((row) => row.value)), [3, 2]);
});

test("observer window uses a read-only variable editor", async () => {
  const r = fixture();
  r.actor.isOwner = false;
  const app = r.api.openActorVariables(r.actor);
  let rendered;
  app.element = { querySelector: () => ({ replaceChildren: (editor) => { rendered = editor; } }) };
  vm.runInContext("renderVariableEditor = (options) => options;", r.api);
  await app._onRender({}, {});
  assert.equal(rendered.isEditable, false);
  assert.equal(rendered.sources.get("actor").editable, false);
});

test("actor window waits for the shared editor template before initial render", async () => {
  const r = fixture();
  let release;
  let requests = 0;
  r.api.foundry.applications.handlebars.getTemplate = () => {
    requests++;
    return new Promise((resolve) => { release = resolve; });
  };
  const preload = r.api.loadEditorTemplate();
  const app = r.api.openActorVariables(r.actor);
  const prepared = app._prepareContext({});
  await Promise.resolve();
  assert.equal(requests, 1);
  const compiled = () => "<div></div>";
  release(compiled);
  await Promise.all([preload, prepared]);
  assert.equal(await r.api.loadEditorTemplate(), compiled);
});

test("actor window template contains a dedicated scrolling editor area", () => {
  const template = fs.readFileSync(new URL("../pf1-v12/actor-variables.hbs", import.meta.url), "utf8");
  assert.match(template, /class="variables-body"/);
  assert.doesNotMatch(template, /<form/);
});
