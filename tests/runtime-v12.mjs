import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const moduleSource = fs.readFileSync(new URL("../pf1-v12/custom-vars.mjs", import.meta.url), "utf8");
const defaultSystem = path.join(process.env.LOCALAPPDATA ?? "", "FoundryVTT/Data/systems/pf1");
const defaultReference = path.join(process.env.TEMP ?? "", "pf1-custom-variables-v12-reference/module");

export function readPF1(relative) {
  const root = process.env.PF1_V12_SOURCE;
  if (root) return fs.readFileSync(path.join(root, relative), "utf8");
  const mapPath = path.join(process.env.PF1_V12_SYSTEM ?? defaultSystem, "pf1.mjs.map");
  if (fs.existsSync(mapPath)) {
    const map = JSON.parse(fs.readFileSync(mapPath, "utf8"));
    const index = map.sources.findIndex((name) => name.endsWith("/module/" + relative));
    if (index >= 0 && map.sourcesContent[index]) return map.sourcesContent[index];
  }
  if (fs.existsSync(path.join(defaultReference, relative))) return fs.readFileSync(path.join(defaultReference, relative), "utf8");
  throw new Error("PF1 v12 sources required. Set PF1_V12_SOURCE to its module directory, or PF1_V12_SYSTEM to the installed system.");
}

class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
  filter(fn) { return [...this.values()].filter(fn); }
  map(fn) { return [...this.values()].map(fn); }
  some(fn) { return [...this.values()].some(fn); }
}

export function loadRuntimeV12() {
  const counts = { actorBuilds: 0, itemBuilds: 0, rolls: 0 };
  const events = {};
  const Hooks = {
    events,
    on(name, fn) { const list = events[name] ??= []; const id = list.length + 1; list.push({ id, fn }); return id; },
    once(name, fn) { return this.on(name, fn); },
    callAll(name, ...args) { for (const entry of [...(events[name] ?? [])]) entry.fn(...args); },
    onError(_name, error) { throw error; },
  };
  const getProperty = (object, key) => key.split(".").reduce((value, part) => value?.[part], object);
  const setProperty = (object, key, value) => {
    const parts = key.split(".");
    const last = parts.pop();
    for (const part of parts) object = object[part] ??= {};
    object[last] = value;
    return true;
  };
  const targets = {
    str: { label: "Strength", sort: 100, category: "ability" },
    mhp: { label: "HP", sort: 200, category: "misc" },
    attack: { label: "Attack", sort: 300, deferred: true, category: "attack" },
    damage: { label: "Damage", sort: 400, deferred: true, category: "damage" },
    landSpeed: { label: "Land speed", sort: 500, category: "speed" },
    skills: { label: "Skills", sort: 600, deferred: true, category: "skill" },
    cl: { label: "Caster level", sort: 700, deferred: true, category: "spell" },
  };
  class ApplicationV2 {
    constructor() { this.options = { tag: "form" }; }
    async _prepareContext() { return {}; }
    _onRender() {}
  }
  class DocumentSheetV2 extends ApplicationV2 {
    constructor(options) { super(); this.document = options.document; }
    get isEditable() { return this.document.isOwner; }
    render(options) {
      this.document.apps.variables = this;
      this.lastRenderOptions = options;
    }
  }
  const settings = new Map();
  const notices = [];
  const context = vm.createContext({
    console, structuredClone, Hooks, counts,
    foundry: {
      utils: {
        getProperty, setProperty, isEmpty: (o) => Object.keys(o).length === 0,
        deepClone: structuredClone,
        slugify: (s) => String(s).toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
        randomID: () => "randomid", Collection,
      },
      applications: { api: { ApplicationV2, DocumentSheetV2, HandlebarsApplicationMixin: (base) => base }, handlebars: { getTemplate: async () => () => "" } },
    },
    game: {
      user: { isGM: true }, actors: new Collection(), modules: new Map([["pf1-custom-variables", {}]]),
      i18n: { localize: (s) => s, format: (s) => s },
      settings: {
        get: (scope, key) => settings.get(scope + "." + key) ?? { rules: [] },
        set: async (scope, key, value) => settings.set(scope + "." + key, value),
        register() {}, registerMenu() {},
      },
    },
    ui: { notifications: { error: (message) => notices.push(message), warn: (message) => notices.push(message) } },
    DocumentLikeModel: class {
      constructor(data) { this._source = { ...data }; Object.assign(this, data); this.prepareData?.(); }
      get id() { return this._id; }
      get document() { return undefined; }
      reset() { Object.assign(this, this._source); this.prepareData?.(); }
    },
    ReplaceableSourceMixin: (base) => base, CompactingMixin: (base) => base,
    pf1: {
      models: { components: {} },
      config: {
        buffTargets: targets, buffTargetCategories: { skill: { label: "Skills" }, spell: { label: "Spells" } },
        bonusTypes: { untyped: "Untyped", enh: "Enhancement", morale: "Morale", dodge: "Dodge" },
        stackingBonusTypes: new Set(["untyped", "dodge"]), acBuffTargets: new Set(),
      },
      dice: { RollPF: { safeRollSync: () => { counts.rolls++; return { total: 17 }; } } },
      utils: {
        rollData: { addStatic() {} },
        formula: { combineFlavor: (value, flavor) => `${value}[${flavor}]` },
        internal: { getBuffTargets: () => ({ ...targets }) },
        getAbilityModifier: (value) => Math.floor((value - 10) / 2),
      },
    },
  });
  const stripImports = (s) => s.replace(/^import[\s\S]*?;\r?\n/gm, "").replace(/^export /gm, "").replaceAll("import.meta.env.DEV", "false");
  vm.runInContext("Math.clamp = (n, min, max) => Math.min(Math.max(n, min), max); Array.prototype.findSplice = function (fn) { const i=this.findIndex(fn); if(i>=0) this.splice(i,1); }; Array.prototype.filterJoin = function (sep) { return this.filter(Boolean).join(sep); };", context);
  const migrationData = readPF1("migration/migration-data.mjs");
  // Use PF1's actual legacy skill map and compatibility helper.
  vm.runInContext(stripImports(migrationData), context);
  vm.runInContext(stripImports(readPF1("utils/compatibility.mjs")) + "\npf1.utils.compat = { getSkillId };", context);
  vm.runInContext(stripImports(readPF1("utils/apply-changes.mjs")) + "\npf1.utils.changes = { applyChanges, getChangeFlat, sortChanges, getHighestChanges };", context);
  vm.runInContext(stripImports(readPF1("models/components/change.mjs")) + "\npf1.models.components = { Change, MetaChange };", context);
  // Exercise the real v12 actor-specific targets, including skills and casting profiles.
  const actorModel = readPF1("models/actor/abstract/base-character-model.mjs");
  const targetStart = actorModel.indexOf("  getChangeTargets(target, type, value) {");
  const targetEnd = actorModel.indexOf("\n  /**", targetStart + 1);
  vm.runInContext("class BaseTargets { getChangeTargets(target, type, value) { return pf1.utils.changes.getChangeFlat(this.parent, target, type, value); } }; class CharacterTargets extends BaseTargets { " + actorModel.slice(targetStart, targetEnd) + " }; globalThis.CharacterTargets = CharacterTargets;", context);
  vm.runInContext(moduleSource.replace("import.meta.url", JSON.stringify(import.meta.url)), context);
  return { api: context, context, hooks: Hooks, counts, notices, targets, Collection };
}

export function fixtureV12(runtime, formula = "2") {
  const { api, hooks, counts, Collection } = runtime;
  const actor = {
    documentName: "Actor", type: "character", id: "actor", uuid: "Actor.actor", name: "Actor", isOwner: true,
    flags: {}, apps: {}, items: new Collection(), itemTypes: { skill: [], spellcasting: [] },
    system: {
      abilities: { str: { total: 10, mod: 0, damage: 0, penalty: 0 } },
      attributes: { attack: { general: 0 }, damage: { general: 0 }, hp: { max: 10, offset: -2, value: 8 }, energyDrain: 0 },
      movement: { land: { total: 30, base: 30 } }, skills: {}, spells: {}, details: {},
    },
    changeFlags: new Set(), changes: new Collection(), changeOverrides: {}, classes: {}, skills: new Collection(),
    _skillTargets: [], resetCount: 0,
    getFlag(scope, key) { return this.flags[scope]?.[key]; },
    testUserPermission(_user, permission) { return permission === "OBSERVER"; },
    reset() { this.resetCount++; },
    _refreshDerivedData() { this.system.attributes.hp.value = this.system.attributes.hp.max + this.system.attributes.hp.offset; },
    getChangeTargets(target, type, value) { return model.getChangeTargets(target, type, value); },
    getRollData(options = {}) {
      counts.actorBuilds++;
      const result = structuredClone(this.system);
      result.classes = structuredClone(this.classes);
      for (const cls of Object.values(result.classes)) cls.level = Math.max(0, cls.unlevel - this.system.attributes.energyDrain);
      hooks.callAll("pf1.rollData", this, result);
      return result;
    },
  };
  const model = new api.CharacterTargets();
  model.parent = actor;
  const item = {
    documentName: "Item", type: "buff", id: "item", uuid: "Actor.actor.Item.item", name: "Buff", actor,
    flags: { "pf1-custom-variables": { vars: { power: { formula, priority: 0 } } } },
    system: { active: true, level: 2 }, getFlag: actor.getFlag,
    getRollData(options) {
      counts.itemBuilds++;
      const result = { ...actor.getRollData(options), item: { ...this.system, cl: 9, size: 4 }, cl: this.system.level + 5, sl: 3, spellcasting: { cl: { total: 7 } } };
      hooks.callAll("pf1.rollData", this, result);
      return result;
    },
  };
  actor.items.set(item.id, item);
  return { actor, item };
}

export const ruleV12 = (overrides = {}) => ({ id: "rule1", label: "Power", formula: "@var.power", operator: "add", target: "attack", modifier: "untyped", priority: 0, ...overrides });

export function prepareV12(runtime, actor) {
  const { api, hooks } = runtime;
  actor.changes.clear();
  actor.changeOverrides = {};
  const changes = [];
  hooks.callAll("pf1.change.defaults", actor, changes);
  for (const change of changes) {
    actor.changes.set(change.uniqueId, change);
    for (const target of change.getTargets(actor)) {
      actor.changeOverrides[target] ??= { add: {}, set: {} };
      for (const modifier of Object.keys(api.pf1.config.bonusTypes)) {
        actor.changeOverrides[target].add[modifier] ??= { value: null, sources: [] };
        actor.changeOverrides[target].set[modifier] ??= { value: null, sources: [] };
      }
    }
  }
  api.pf1.utils.changes.applyChanges(actor, { simple: true });
  api.pf1.utils.changes.applyChanges(actor);
  hooks.callAll("pf1.actor.prepareDerivedData", actor);
  return changes;
}
