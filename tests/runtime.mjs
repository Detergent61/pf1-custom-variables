import { readFileSync } from "node:fs";
import vm from "node:vm";

const moduleSource = readFileSync(new URL("../custom-vars.mjs", import.meta.url), "utf8");

export function loadRuntime() {
  const counts = { clones: 0, actorBuilds: 0, itemBuilds: 0, snapshots: 0, evaluations: 0, rolls: 0 };
  const getProperty = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);
  const setProperty = (object, path, value) => {
    const parts = path.split(".");
    const key = parts.pop();
    for (const part of parts) object = object[part] ??= {};
    object[key] = value;
  };
  const events = {};
  const Hooks = {
    events,
    on(name, fn) { (events[name] ??= []).push(fn); },
    once() {},
    callAll(name, ...args) { for (const fn of events[name] ?? []) fn(...args); },
  };
  const targets = {
    attack: { label: "Attack", sort: 1 },
    damage: { label: "Damage", sort: 2, deferred: true },
    mhp: { label: "HP", sort: 3 },
  };
  const context = vm.createContext({
    console, structuredClone, counts, Hooks,
    Actor: class {}, Item: class {}, FormApplication: class {},
    game: { i18n: { localize: (s) => s }, settings: { get: () => ({ rules: [] }) } },
    foundry: { utils: {
      getProperty, setProperty, isEmpty: (o) => Object.keys(o).length === 0,
      deepClone: (o) => { counts.clones++; return structuredClone(o); },
    } },
    pf1: {
      components: { ItemChange: class { constructor(data) { Object.assign(this, data); } getTargets() { return []; } } },
      config: { buffTargets: targets, bonusTypes: { untyped: "Untyped", enh: "Enhancement" }, stackingBonusTypes: ["untyped"] },
      utils: { rollData: { addStatic() {} }, internal: { getBuffTargets: () => targets } },
    },
    RollPF: { safeRollSync: () => { counts.rolls++; return { total: counts.rolls }; } },
  });
  vm.runInContext(moduleSource.replace("import.meta.url", JSON.stringify(import.meta.url)), context);
  vm.runInContext(`
    for (const [name, counter] of [
      ["buildFreshActorRollDataWithCustomVars", "actorBuilds"],
      ["buildItemRollData", "itemBuilds"],
      ["buildActorVariableSnapshot", "snapshots"],
      ["evaluateVariablesWithDependencies", "evaluations"],
    ]) {
      const original = globalThis[name];
      globalThis[name] = function (...args) { counts[counter]++; return original(...args); };
    }
  `, context);
  return { context, counts, hooks: Hooks, api: context, resetCounts() { for (const key of Object.keys(counts)) counts[key] = 0; } };
}

export function actorWithItems(formula = "@item.level", count = 1) {
  const actor = {
    documentName: "Actor", type: "character", id: "actor", uuid: "Actor.actor", name: "Actor",
    flags: {}, system: { abilities: { str: { mod: 3 } }, attributes: { attack: 0, damage: 0 }, details: {} },
    classes: { fighter: { level: 4 } }, items: [], resetCount: 0,
    getFlag(scope, key) { return this.flags[scope]?.[key]; },
    reset() { this.resetCount++; },
  };
  for (let index = 0; index < count; index++) {
    const item = {
      documentName: "Item", type: "buff", actor, id: `item${index}`, uuid: `Actor.actor.Item.item${index}`, name: "Item",
      flags: { "pf1-custom-variables": { vars: { power: { formula, priority: 0 } } } },
      system: { active: true, level: 2 },
      getFlag: actor.getFlag,
      _addTypeRollData(result) { result.cl = result.item.level; },
    };
    item._source = { system: structuredClone(item.system) };
    actor.items.push(item);
  }
  return actor;
}

export function rules(count = 1, formula = "@var.power") {
  return Array.from({ length: count }, (_, index) => ({
    id: `rule${index}`, label: `Rule ${index}`, formula, priority: 0, operator: "add", target: "attack", modifier: "untyped",
  }));
}

export function loadPF1Changes(runtime) {
  const base = new URL("../_pf1-v11-ref/module/", import.meta.url);
  const stripImports = (source) => source.replace(/^import .*;\r?$/gm, "").replace(/^export /gm, "");
  runtime.context.foundry.abstract = { DataModel: class { constructor(data) { this._source = data; Object.assign(this, data); } } };
  vm.runInContext("const ReplaceableSourceMixin = (base) => base; const CompactingMixin = (base) => base;", runtime.context);
  vm.runInContext(stripImports(readFileSync(new URL("documents/actor/utils/apply-changes.mjs", base), "utf8")), runtime.context);
  vm.runInContext(stripImports(readFileSync(new URL("components/change.mjs", base), "utf8")) + "\npf1.components.ItemChange = ItemChange;", runtime.context);
}
