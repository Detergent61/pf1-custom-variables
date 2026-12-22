const MODULE_ID = "pf1-custom-variables";
const FLAG_KEY = "vars";
const VAR_META = Symbol.for(`${MODULE_ID}.varMeta`);
const UNIVERSAL_RULES_SETTING = "universalRules";
const UNIVERSAL_RULE_OPERATORS = Object.freeze({
  add: "PF1CustomVariables.UniversalRules.OperatorAdd",
  set: "PF1CustomVariables.UniversalRules.OperatorSet",
});
const UNIVERSAL_RULE_PRIORITIES = Object.freeze([
  Object.freeze({ value: 0, label: "PF1.ChangePriority.Normal" }),
  Object.freeze({ value: 1, label: "PF1.ChangePriority.Early" }),
  Object.freeze({ value: -1, label: "PF1.ChangePriority.Late" }),
]);
const VARIABLE_PRIORITIES = UNIVERSAL_RULE_PRIORITIES;
/* global pf1:readonly */

const PACKAGE_ID = import.meta.url.match(/\/modules\/([^/]+)\//)?.[1] ?? MODULE_ID;
const TEMPLATE_PATH = `modules/${PACKAGE_ID}/editor.hbs`;
const UNIVERSAL_RULES_TEMPLATE_PATH = `modules/${PACKAGE_ID}/universal-rules.hbs`;
const ACTOR_VARIABLES_TEMPLATE_PATH = `modules/${PACKAGE_ID}/actor-variables.hbs`;

const utils = foundry.utils;
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

let rollDataHookId;
let suppressRollDataHook = 0;
let editorTemplate;
let editorTemplatePromise;
let universalRulesCache;
let universalRulesByVariable;
let universalTargetMapCache;
let universalTargetGroupsCache;
let universalChangeClass;
const universalChangeContext = new WeakMap();
let actorUniversalContextCache = new WeakMap();
let actorApplicableRulesCache = new WeakMap();
let actorUniversalValueCache = new WeakMap();
const actorVariableSnapshotCache = new WeakMap();
const pendingItemVariableActors = new WeakMap();
const universalRuleMeta = new WeakMap();
const formulaReferenceCache = new Map();
const rollDataReferenceCache = new Map();
const fastFormulaCache = new Map();
const actorVariableResultCache = new WeakMap();
const activeActorVariableEvaluations = new WeakSet();
const DICE_TERM_PATTERN = /(?:^|[^\w.])(?:\d+)?d(?:\d+|%)(?:\b|[^\w])/i;
const ITEM_ROLL_DATA_ROOTS = new Set(["item", "action", "cl", "sl", "class", "spellcasting", "ablMod"]);
const migratedFormulaCache = new Map();
const FAST_FORMULA_CONSTANTS = new Map([
  ["e", Math.E],
  ["pi", Math.PI],
]);
const FAST_FORMULA_FUNCTIONS = new Map([
  ["abs", Math.abs],
  ["acos", Math.acos],
  ["asin", Math.asin],
  ["atan", Math.atan],
  ["atan2", Math.atan2],
  ["ceil", Math.ceil],
  ["clamp", (value, min, max) => Math.min(Math.max(value, min), max)],
  ["cos", Math.cos],
  ["exp", Math.exp],
  ["floor", Math.floor],
  ["log", Math.log],
  ["log10", Math.log10],
  ["max", Math.max],
  ["min", Math.min],
  ["pow", Math.pow],
  ["round", Math.round],
  ["sign", Math.sign],
  ["sin", Math.sin],
  ["sqrt", Math.sqrt],
  ["tan", Math.tan],
  ["trunc", Math.trunc],
]);

async function loadEditorTemplate() {
  editorTemplatePromise ??= foundry.applications.handlebars.getTemplate(TEMPLATE_PATH);
  editorTemplate ??= await editorTemplatePromise;
  return editorTemplate;
}

Hooks.once("init", loadEditorTemplate);

function localize(key, data = {}) {
  const fullKey = `PF1CustomVariables.${key}`;
  return foundry.utils.isEmpty(data) ? game.i18n.localize(fullKey) : game.i18n.format(fullKey, data);
}

function clone(value) {
  if (value == null || typeof value !== "object") return value;
  if (utils.deepClone) return utils.deepClone(value);
  return structuredClone(value);
}

function slugify(value) {
  const string = String(value ?? "").trim();
  const slug = utils.slugify?.(string, { strict: true }) ?? string.slugify?.({ strict: true }) ?? string
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "");

  return slug.replace(/^\d+/, "");
}

function isValidSlug(slug) {
  return slug !== "" && slug === slugify(slug) && !slug.includes(".");
}

function sanitizeEntryId(value) {
  return String(value ?? "")
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeEntryId(value, used) {
  const base = sanitizeEntryId(value) || "entry";
  let id = base;
  let suffix = 2;

  while (used.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }

  used.add(id);
  return id;
}

function createEntryId(slug, variables) {
  const used = new Set(Object.keys(variables));
  const random = utils.randomID?.(8) ?? Math.random().toString(36).slice(2, 10);
  return makeEntryId(`${slug || "entry"}-${random}`, used);
}

function getFormulaVariableReferences(formula) {
  const key = String(formula ?? "");
  const cached = formulaReferenceCache.get(key);
  if (cached) return cached;

  const references = new Set();
  const pattern = /@var\.([A-Za-z0-9_-]+)/g;

  for (const match of key.matchAll(pattern)) {
    if (match[1]) references.add(match[1]);
  }

  formulaReferenceCache.set(key, references);
  return references;
}

function formulaReferencesVariable(formula, slug) {
  return getFormulaVariableReferences(formula).has(slug);
}

function getFormulaRollDataReferences(formula) {
  const key = String(formula ?? "");
  const cached = rollDataReferenceCache.get(key);
  if (cached) return cached;

  const references = new Set();
  const pattern = /@([A-Za-z0-9_.-]+)/g;

  for (const match of key.matchAll(pattern)) {
    const path = match[1];
    if (path && !path.startsWith("var.")) references.add(path);
  }

  rollDataReferenceCache.set(key, references);
  return references;
}

function formulaHasDiceTerms(formula) {
  return DICE_TERM_PATTERN.test(String(formula ?? ""));
}

function referencesNeedItemRollData(references, actorRollData = {}) {
  for (const path of references) {
    const root = path.split(".")[0];
    if (ITEM_ROLL_DATA_ROOTS.has(root)) return true;
    if (utils.getProperty(actorRollData, path) === undefined) return true;
  }

  return false;
}

function referencesNeedFullItemRollData(references, actorRollData = {}) {
  for (const path of references) {
    const root = path.split(".")[0];
    if (isDirectItemRollDataPath(path)) continue;
    if (ITEM_ROLL_DATA_ROOTS.has(root)) return true;
    if (utils.getProperty(actorRollData, path) === undefined) return true;
  }

  return false;
}

function isDirectItemRollDataPath(path) {
  if (!path.startsWith("item.")) return false;
  // These are transformed by PF1 v12's item models.
  return !["dFlags", "bFlags", "size", "auraStrength", "broken", "cl"].includes(path.split(".")[1]);
}

function getItemVariableSystemValue(item, path) {
  const value = utils.getProperty(item.system, path);
  return value === undefined ? utils.getProperty(item._source?.system, path) : value;
}

function getItemSystemReferencePaths(references) {
  const paths = [];
  for (const path of references) {
    if (!path.startsWith("item.")) continue;

    const itemPath = path.slice(5);
    if (itemPath) paths.push(itemPath);
  }
  return paths;
}

function formulaNeedsItemRollData(formula, actorRollData = {}) {
  return referencesNeedItemRollData(getFormulaRollDataReferences(formula), actorRollData);
}

function stableStringify(value) {
  if (value === undefined) return "undefined";
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;

  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
}

function tokenizeFastFormula(formula) {
  const tokens = [];
  let index = 0;

  while (index < formula.length) {
    const rest = formula.slice(index);
    const char = formula[index];

    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    const reference = rest.match(/^@([A-Za-z0-9_.-]+)/);
    if (reference) {
      tokens.push({ type: "ref", value: reference[1] });
      index += reference[0].length;
      continue;
    }

    const number = rest.match(/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i);
    if (number) {
      tokens.push({ type: "number", value: Number(number[0]) });
      index += number[0].length;
      continue;
    }

    const identifier = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identifier) {
      tokens.push({ type: "identifier", value: identifier[0].toLowerCase() });
      index += identifier[0].length;
      continue;
    }

    const multiOperator = ["===", "!==", "**", ">=", "<=", "==", "!=", "&&", "||"]
      .find((operator) => rest.startsWith(operator));
    if (multiOperator) {
      tokens.push({ type: "operator", value: multiOperator });
      index += multiOperator.length;
      continue;
    }

    if ("+-*/%^><!?:(),".includes(char)) {
      tokens.push({
        type: "(),".includes(char) ? "punctuation" : "operator",
        value: char,
      });
      index += 1;
      continue;
    }

    throw new Error(`Unsupported formula token '${char}'.`);
  }

  tokens.push({ type: "eof", value: "" });
  return tokens;
}

function parseFastFormula(formula) {
  const tokens = tokenizeFastFormula(formula);
  let position = 0;

  const peek = () => tokens[position];
  const match = (type, value = null) => {
    const token = peek();
    if (token.type !== type) return false;
    if (value !== null && token.value !== value) return false;
    position += 1;
    return token;
  };
  const expect = (type, value = null) => {
    const token = match(type, value);
    if (!token) throw new Error("Unexpected formula syntax.");
    return token;
  };

  const parsePrimary = () => {
    const number = match("number");
    if (number) return { type: "number", value: number.value };

    const reference = match("ref");
    if (reference) return { type: "reference", path: reference.value };

    const identifier = match("identifier");
    if (identifier) {
      if (match("punctuation", "(")) {
        if (!FAST_FORMULA_FUNCTIONS.has(identifier.value)) throw new Error("Unsupported formula function.");
        const args = [];

        if (!match("punctuation", ")")) {
          do {
            args.push(parseExpression(false));
          } while (match("punctuation", ","));

          expect("punctuation", ")");
        }

        return { type: "call", name: identifier.value, args };
      }

      if (!FAST_FORMULA_CONSTANTS.has(identifier.value)) throw new Error("Unsupported formula identifier.");
      return { type: "number", value: FAST_FORMULA_CONSTANTS.get(identifier.value) };
    }

    if (match("punctuation", "(")) {
      const expression = parseExpression(true);
      expect("punctuation", ")");
      return expression;
    }

    throw new Error("Unexpected formula term.");
  };

  const parseUnary = () => {
    const operator = match("operator", "+") || match("operator", "-") || match("operator", "!");
    if (operator) return { type: "unary", operator: operator.value, value: parseUnary() };
    return parsePrimary();
  };

  const parsePower = () => {
    const left = parseUnary();
    const operator = match("operator", "**") || match("operator", "^");
    if (!operator) return left;
    return { type: "binary", operator: operator.value, left, right: parsePower() };
  };

  const parseMultiplicative = () => {
    let node = parsePower();

    while (true) {
      const operator = match("operator", "*") || match("operator", "/") || match("operator", "%");
      if (!operator) return node;
      node = { type: "binary", operator: operator.value, left: node, right: parsePower() };
    }
  };

  const parseAdditive = () => {
    let node = parseMultiplicative();

    while (true) {
      const operator = match("operator", "+") || match("operator", "-");
      if (!operator) break;
      node = { type: "binary", operator: operator.value, left: node, right: parseMultiplicative() };
    }

    return node;
  };

  const parseComparison = () => {
    let node = parseAdditive();

    while (true) {
      const operator = match("operator", "<=")
        || match("operator", ">=")
        || match("operator", "<")
        || match("operator", ">");
      if (!operator) break;
      node = { type: "binary", operator: operator.value, left: node, right: parseAdditive() };
    }

    return node;
  };

  const parseEquality = () => {
    let node = parseComparison();

    while (true) {
      const operator = match("operator", "===")
        || match("operator", "!==")
        || match("operator", "==")
        || match("operator", "!=");
      if (!operator) break;
      node = { type: "binary", operator: operator.value, left: node, right: parseComparison() };
    }

    return node;
  };

  const parseLogicalAnd = () => {
    let node = parseEquality();
    while (match("operator", "&&")) {
      node = { type: "binary", operator: "&&", left: node, right: parseEquality() };
    }
    return node;
  };

  const parseLogicalOr = () => {
    let node = parseLogicalAnd();
    while (match("operator", "||")) {
      node = { type: "binary", operator: "||", left: node, right: parseLogicalAnd() };
    }
    return node;
  };

  const parseConditional = () => {
    const condition = parseLogicalOr();
    if (!match("operator", "?")) return condition;

    const consequent = parseConditional();
    expect("operator", ":");
    return {
      type: "conditional",
      condition,
      consequent,
      alternate: parseConditional(),
    };
  };

  function parseExpression(allowComma = true) {
    let node = parseConditional();
    if (!allowComma) return node;

    while (match("punctuation", ",")) {
      node = { type: "comma", left: node, right: parseConditional() };
    }

    return node;
  }

  const ast = parseExpression(true);
  expect("eof");
  return ast;
}

function getFastFormulaAst(formula) {
  const key = String(formula ?? "").trim();
  if (fastFormulaCache.has(key)) return fastFormulaCache.get(key);

  let ast = null;
  if (key && !formulaHasDiceTerms(key)) {
    try {
      ast = parseFastFormula(key);
    } catch (_error) {
      ast = null;
    }
  }

  fastFormulaCache.set(key, ast);
  return ast;
}

function coerceFastFormulaNumber(value) {
  if (typeof value === "number") {
    if (Number.isFinite(value)) return value;
    throw new Error("Non-finite formula value.");
  }

  if (typeof value === "boolean") return value ? 1 : 0;

  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }

  if (value && typeof value === "object") {
    if (Number.isFinite(value.total)) return value.total;
    if (Number.isFinite(value.value)) return value.value;
  }

  throw new Error("Formula value is not numeric.");
}

function evaluateFastFormulaAst(node, rollData) {
  switch (node.type) {
    case "number":
      return node.value;
    case "reference": {
      const value = utils.getProperty(rollData, node.path);
      if (value === undefined || value === null || value === "") return 0;
      return coerceFastFormulaNumber(value);
    }
    case "unary": {
      const value = evaluateFastFormulaAst(node.value, rollData);
      if (node.operator === "-") return -value;
      if (node.operator === "!") return value ? 0 : 1;
      return value;
    }
    case "comma":
      evaluateFastFormulaAst(node.left, rollData);
      return evaluateFastFormulaAst(node.right, rollData);
    case "conditional":
      return evaluateFastFormulaAst(
        evaluateFastFormulaAst(node.condition, rollData) ? node.consequent : node.alternate,
        rollData
      );
    case "binary": {
      const left = evaluateFastFormulaAst(node.left, rollData);

      if (node.operator === "&&") {
        return left ? evaluateFastFormulaAst(node.right, rollData) : 0;
      }
      if (node.operator === "||") {
        return left || evaluateFastFormulaAst(node.right, rollData);
      }

      const right = evaluateFastFormulaAst(node.right, rollData);

      switch (node.operator) {
        case "+":
          return left + right;
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return left / right;
        case "%":
          return left % right;
        case "**":
        case "^":
          return left ** right;
        case "<":
          return left < right ? 1 : 0;
        case "<=":
          return left <= right ? 1 : 0;
        case ">":
          return left > right ? 1 : 0;
        case ">=":
          return left >= right ? 1 : 0;
        case "==":
        case "===":
          return left === right ? 1 : 0;
        case "!=":
        case "!==":
          return left !== right ? 1 : 0;
        default:
          throw new Error("Unsupported formula operator.");
      }
    }
    case "call": {
      const fn = FAST_FORMULA_FUNCTIONS.get(node.name);
      if (!fn) throw new Error("Unsupported formula function.");

      const value = fn(...node.args.map((arg) => evaluateFastFormulaAst(arg, rollData)));
      return coerceFastFormulaNumber(value);
    }
    default:
      throw new Error("Unsupported formula node.");
  }
}

function evaluateFastFormula(formula, rollData) {
  const ast = getFastFormulaAst(formula);
  if (!ast) return null;

  try {
    const total = evaluateFastFormulaAst(ast, rollData);
    return Number.isFinite(total) ? { total } : null;
  } catch (_error) {
    return null;
  }
}

function formulaUsesFastEvaluator(formula) {
  return Boolean(getFastFormulaAst(formula));
}

function safeGetFlag(document, scope, key) {
  try {
    return document.getFlag(scope, key);
  } catch (error) {
    console.warn(`${MODULE_ID} | Could not read flag ${scope}.${key} through getFlag().`, error);
    return undefined;
  }
}

function getFlagVariables(document) {
  return normalizeVariables(safeGetFlag(document, MODULE_ID, FLAG_KEY) ?? {});
}

function normalizeFormula(formula) {
  const original = String(formula ?? "").trim();
  if (migratedFormulaCache.has(original)) return migratedFormulaCache.get(original);
  const migrated = original
    .replace(/@attributes\.spells\.spellbooks\./g, "@spells.")
    .replace(/@attributes\.speed\b/g, "@movement")
    .replace(/@spellbook\b/g, "@spellcasting")
    .replace(/@skills\.([A-Za-z0-9_-]+)(?:\.subSkills\.([A-Za-z0-9_-]+))?/g, (match, id, subskill) => {
      const skillId = subskill ? `${id}.${subskill}` : id;
      const path = pf1.utils.compat.getSkillId(skillId, { warn: false, path: true });
      return `@skills.${path}`;
    });
  migratedFormulaCache.set(original, migrated);
  return migrated;
}

function normalizeRuleTarget(value) {
  const target = String(value ?? "").replace(/\.book\./g, ".profile.");
  if (!target.startsWith("skill.")) return target;
  const id = target.slice(6);
  const prefix = id.startsWith("~") ? "~" : "";
  return `skill.${prefix}${pf1.utils.compat.getSkillId(id.replace(/^~/, ""), { warn: false })}`;
}

function normalizeEvaluationPriority(value) {
  const priority = Number(value);
  return priority === 1 || priority === -1 ? priority : 0;
}

function normalizeVariables(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};

  const variables = {};
  const used = new Set();
  for (const [slug, value] of Object.entries(raw)) {
    if (!isValidSlug(slug)) continue;

    const entries = Array.isArray(value) ? value : [value];
    entries.forEach((entry, index) => {
      const formula = typeof entry === "string" ? entry : entry?.formula;
      const normalizedFormula = normalizeFormula(formula);
      const hasStoredPriority = entry && typeof entry === "object" && hasOwn(entry, "priority");
      const preferredId = sanitizeEntryId(entry?.id) || (index === 0 ? slug : `${slug}-${index + 1}`);
      const id = makeEntryId(preferredId, used);
      variables[id] = {
        id,
        slug,
        formula: normalizedFormula,
        priority: hasStoredPriority
          ? normalizeEvaluationPriority(entry.priority)
          : getFormulaVariableReferences(normalizedFormula).has(slug) ? -1 : 0,
        error: {
          slug: false,
          formula: normalizedFormula === "",
        },
      };
    });
  }

  return variables;
}

function cleanVariables(variables) {
  const grouped = {};

  for (const entry of Object.values(variables)) {
    const slug = String(entry.slug ?? "").trim();
    const formula = String(entry.formula ?? "").trim();
    if (!isValidSlug(slug) || formula === "") continue;

    grouped[slug] ??= [];
    grouped[slug].push({
      id: sanitizeEntryId(entry.id) || createEntryId(slug, variables),
      formula: String(formula ?? "").trim(),
      priority: normalizeEvaluationPriority(entry.priority),
    });
  }

  const cleaned = {};
  for (const [slug, entries] of Object.entries(grouped)) {
    cleaned[slug] = entries.length === 1 ? entries[0] : entries;
  }

  return cleaned;
}

function getRenderElement(html) {
  if (html instanceof HTMLElement) return html;
  if (Array.isArray(html)) return html.find((element) => element instanceof HTMLElement) ?? null;
  if (html?.jquery) return html[0] ?? null;
  if (html?.[0] instanceof HTMLElement) return html[0];
  return null;
}

function lazyValue(callback) {
  let resolved = false;
  let value;

  return () => {
    if (!resolved) {
      value = callback();
      resolved = true;
    }

    return value;
  };
}

function getContextRollData(context) {
  const rollData = context?.rollData;
  return rollData && typeof rollData === "object" ? rollData : null;
}

function hasSourceVariables(sources) {
  for (const source of sources.values()) {
    if (!foundry.utils.isEmpty(source.variables)) return true;
  }

  return false;
}

function isSheetTabActive(root, tabName) {
  return Boolean(
    root.querySelector(`.tab.${tabName}.active`) ?? root.querySelector(`.tab[data-tab="${tabName}"].active`)
  );
}

function deferEditorUntilTab(root, tabName, callback) {
  if (isSheetTabActive(root, tabName)) return false;

  const controls = root.querySelectorAll(
    `.sheet-navigation [data-tab="${tabName}"], nav.tabs [data-tab="${tabName}"], [data-action="tab"][data-tab="${tabName}"]`
  );
  if (!controls.length) return false;

  const flag = `${tabName}CustomVariablesDeferred`;
  if (root.dataset[flag] === "true") return true;

  root.dataset[flag] = "true";
  const run = () => {
    delete root.dataset[flag];
    globalThis.setTimeout(callback, 0);
  };

  for (const control of controls) control.addEventListener("click", run, { once: true });
  return true;
}

function getDocument(sheet) {
  return sheet.document ?? sheet.actor ?? sheet.item ?? null;
}

function isActorDocument(document) {
  return document?.documentName === "Actor";
}

function isItemDocument(document) {
  return document?.documentName === "Item";
}

function itemGrantsActorVariables(item) {
  if (item?.type !== "buff") return true;
  return (item.system?.isActive ?? item.isActive ?? item.system?.active) === true;
}

function getDocumentUuid(document) {
  return document.uuid ?? `${document.documentName}.${document.id}`;
}

function ensureVarData(result) {
  if (!result.var || typeof result.var !== "object" || Array.isArray(result.var)) result.var = {};

  if (!hasOwn(result.var, VAR_META)) {
    Object.defineProperty(result.var, VAR_META, {
      value: {
        sources: new Map(),
      },
      enumerable: false,
      configurable: true,
    });
  }

  return result.var;
}

function addRollVariable(result, slug, total, source) {
  const vars = ensureVarData(result);
  const meta = vars[VAR_META];
  const numericTotal = Number(total) || 0;
  const sourcedTotal = { ...source, total: numericTotal };

  if (hasOwn(vars, slug)) {
    vars[slug] = (Number(vars[slug]) || 0) + numericTotal;
    const sources = meta.sources.get(slug) ?? [];
    sources.push(sourcedTotal);
    meta.sources.set(slug, sources);
    return true;
  }

  vars[slug] = numericTotal;
  meta.sources.set(slug, [sourcedTotal]);
  return true;
}

function getCustomVarMeta(result) {
  const vars = result?.var;
  if (!vars || typeof vars !== "object" || Array.isArray(vars)) return null;
  return vars[VAR_META] ?? null;
}

function removeCustomVarData(result) {
  const vars = result?.var;
  const meta = getCustomVarMeta(result);
  if (!vars || !meta?.sources) return;

  for (const [slug, sources] of meta.sources.entries()) {
    if (!hasOwn(vars, slug)) continue;

    const customTotal = sources.reduce((sum, source) => sum + (Number(source.total) || 0), 0);
    const remaining = (Number(vars[slug]) || 0) - customTotal;

    if (Math.abs(remaining) < 1e-9) delete vars[slug];
    else vars[slug] = remaining;
  }

  delete vars[VAR_META];
  if (Object.keys(vars).length === 0) delete result.var;
}

function ensureVariableBase(result, slug) {
  const vars = ensureVarData(result);
  if (!hasOwn(vars, slug)) vars[slug] = 0;
}

function getRollDataSourceTotal(rollData, slug, document, formula, entryId = null) {
  const sources = rollData?.var?.[VAR_META]?.sources?.get(slug);
  if (!Array.isArray(sources)) return null;

  const uuid = getDocumentUuid(document);
  const source = sources.find((entry) => {
    if (entry.uuid !== uuid) return false;
    if (entryId) return entry.entryId === entryId;
    return entry.formula === formula;
  });
  return source?.total ?? null;
}

function rollFormulaSync(formula, rollData, context, { notify = false } = {}) {
  const fastRoll = evaluateFastFormula(formula, rollData);
  if (fastRoll) return fastRoll;

  const roll = pf1.dice.RollPF.safeRollSync(formula, rollData, context, { suppressError: !notify });

  if (roll instanceof Promise) {
    throw new Error(`${MODULE_ID} requires a synchronous PF1 roll API for roll data hooks.`);
  }

  return roll;
}

function withSuppressedRollDataHook(callback) {
  suppressRollDataHook += 1;
  try {
    return callback();
  } finally {
    suppressRollDataHook -= 1;
  }
}

function cloneRollDataVarData(rollData = {}) {
  const vars = rollData.var;
  return vars && typeof vars === "object" && !Array.isArray(vars) ? { ...vars } : {};
}

function makeItemRollDataBase(actorRollData = {}) {
  return {
    ...actorRollData,
    var: cloneRollDataVarData(actorRollData),
  };
}

function canUseSlimItemRollData(formula, actorRollData = {}) {
  const references = getFormulaRollDataReferences(formula);
  if (references.size === 0) return false;

  for (const path of references) {
    const root = path.split(".")[0];
    if (isDirectItemRollDataPath(path)) continue;
    if (ITEM_ROLL_DATA_ROOTS.has(root)) return false;
    if (utils.getProperty(actorRollData, path) !== undefined) continue;
    return false;
  }

  return true;
}

function buildSlimItemRollData(item, actorRollData = {}, formula = "") {
  const result = makeItemRollDataBase(actorRollData);
  result.item = {};
  for (const path of getFormulaRollDataReferences(formula)) {
    if (!path.startsWith("item.")) continue;

    const itemPath = path.slice(5);
    const value = getItemVariableSystemValue(item, itemPath);
    if (value !== undefined) utils.setProperty(result.item, itemPath, clone(value));
  }
  return result;
}

function buildItemRollData(item, actorRollData = {}) {
  // PF1 v12 returns a new object; the model no longer mutates caller-supplied data.
  const native = withSuppressedRollDataHook(() => item.getRollData({ cache: false, refresh: true }));
  const result = { ...actorRollData, ...native };
  result.var = cloneRollDataVarData(actorRollData);
  if (!item.actor) pf1.utils.rollData.addStatic(result);
  return result;
}

function buildItemRollDataForFormula(item, actorRollData = {}, formula = "") {
  if (canUseSlimItemRollData(formula, actorRollData)) {
    return buildSlimItemRollData(item, actorRollData, formula);
  }

  return buildItemRollData(item, actorRollData);
}

function getDocumentVariableFormulas(document) {
  return Object.values(getFlagVariables(document))
    .map((entry) => entry.formula)
    .filter((formula) => formula)
    .join(",");
}

function buildFreshActorRollDataWithCustomVars(actor) {
  // Use the model for derived skills, profiles, conditions and drained class levels.
  const rollData = withSuppressedRollDataHook(() => actor.getRollData({ cache: false, refresh: true }));
  applyActorVariables(actor, rollData);
  return rollData;
}

function makeVariableEvaluation(document, slug, entry, { contextData, sourceType }) {
  const formula = entry.formula;
  const priority = normalizeEvaluationPriority(entry.priority);
  const references = getFormulaVariableReferences(formula);

  return {
    document,
    entryId: entry.id,
    slug,
    formula,
    priority,
    references,
    contextData,
    selfReferential: references.has(slug),
    source: {
      entryId: entry.id,
      uuid: getDocumentUuid(document),
      name: document.name,
      type: sourceType,
      formula,
      priority,
    },
  };
}

function evaluateVariable(evaluation, result) {
  const { contextData, document, formula, selfReferential, slug, source } = evaluation;

  if (selfReferential) ensureVariableBase(result, slug);

  try {
    const rollData = typeof contextData === "function" ? contextData() : contextData;
    if (selfReferential) ensureVariableBase(rollData, slug);

    const roll = rollFormulaSync(formula, rollData, { document, slug, formula });
    addRollVariable(result, slug, roll.total ?? 0, source);
  } catch (error) {
    console.error(`${MODULE_ID} | Failed to evaluate @var.${slug}`, error);
    addRollVariable(result, slug, 0, source);
  }
}

function evaluationIndexComesBefore(evaluations, left, right) {
  if (evaluations[left].priority !== evaluations[right].priority) {
    return evaluations[left].priority > evaluations[right].priority;
  }
  return left < right;
}

function pushEvaluationIndex(heap, value, evaluations) {
  heap.push(value);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (!evaluationIndexComesBefore(evaluations, value, heap[parent])) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = value;
}

function popEvaluationIndex(heap, evaluations) {
  if (heap.length === 0) return null;

  const minimum = heap[0];
  const tail = heap.pop();
  if (heap.length === 0) return minimum;

  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.length) break;
    const right = left + 1;
    const child = right < heap.length
      && evaluationIndexComesBefore(evaluations, heap[right], heap[left]) ? right : left;
    if (!evaluationIndexComesBefore(evaluations, heap[child], tail)) break;
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = tail;
  return minimum;
}

function evaluateVariablesWithDependencies(evaluations, result) {
  if (evaluations.length === 0) return;

  const pendingBySlug = new Map();
  const pending = new Array(evaluations.length).fill(true);
  const blocked = new Array(evaluations.length).fill(0);
  const dependentsBySlug = new Map();
  const ready = [];
  const pendingOrder = [];

  for (const evaluation of evaluations) {
    pendingBySlug.set(evaluation.slug, (pendingBySlug.get(evaluation.slug) ?? 0) + 1);
  }

  evaluations.forEach((evaluation, index) => {
    pushEvaluationIndex(pendingOrder, index, evaluations);
    for (const reference of evaluation.references) {
      if (reference === evaluation.slug || (pendingBySlug.get(reference) ?? 0) === 0) continue;
      blocked[index] += 1;
      const dependents = dependentsBySlug.get(reference) ?? [];
      dependents.push(index);
      dependentsBySlug.set(reference, dependents);
    }
    if (blocked[index] === 0) pushEvaluationIndex(ready, index, evaluations);
  });

  let remaining = evaluations.length;
  while (remaining > 0) {
    let index = popEvaluationIndex(ready, evaluations);
    while (index !== null && !pending[index]) index = popEvaluationIndex(ready, evaluations);

    if (index === null) {
      index = popEvaluationIndex(pendingOrder, evaluations);
      while (index !== null && !pending[index]) {
        index = popEvaluationIndex(pendingOrder, evaluations);
      }
    }

    const evaluation = evaluations[index];
    pending[index] = false;
    remaining -= 1;
    evaluateVariable(evaluation, result);

    const slugCount = Math.max(0, (pendingBySlug.get(evaluation.slug) ?? 1) - 1);
    pendingBySlug.set(evaluation.slug, slugCount);
    if (slugCount !== 0) continue;

    for (const dependent of dependentsBySlug.get(evaluation.slug) ?? []) {
      blocked[dependent] -= 1;
      if (pending[dependent] && blocked[dependent] === 0) {
        pushEvaluationIndex(ready, dependent, evaluations);
      }
    }
  }
}

function makeActorVariablePlan(actor, actorRollData = {}) {
  const snapshot = getActorVariableSnapshot(actor);
  let cacheable = snapshot.cacheable;

  if (cacheable) {
    cacheable = snapshot.itemReferenceSets.every((references) => {
      return !referencesNeedFullItemRollData(references, actorRollData);
    });
  }

  return {
    cacheable,
    definitionSignature: snapshot.definitionSignature,
    references: snapshot.references,
    referenceSignature: snapshot.referenceSignature,
    slugs: snapshot.slugs,
    sources: snapshot.sources,
  };
}

function getActorVariableReferenceSignature(rollData, plan) {
  const actorReferences = plan.referenceSignature.map((path) => utils.getProperty(rollData, path));

  const itemReferences = [];
  for (const source of plan.sources) {
    if (source.sourceType !== "Item" || !source.itemSystemReferences?.length) continue;

    itemReferences.push(source.itemSystemReferences.map((path) =>
      getItemVariableSystemValue(source.document, path)
    ));
  }

  return stableStringify([actorReferences, itemReferences]);
}

function canReuseCustomVarData(result, actor, plan, referenceSignature) {
  if (!plan.cacheable || !plan.sources.length) return false;

  const cache = getCustomVarMeta(result)?.cache;
  if (!cache) return false;

  return cache.documentUuid === getDocumentUuid(actor)
    && cache.definitionSignature === plan.definitionSignature
    && cache.referenceSignature === referenceSignature;
}

function getReusableActorVariableCache(result, actor, plan, referenceSignature = null) {
  if (!plan.cacheable || !plan.sources.length) return null;

  const cache = actorVariableResultCache.get(actor);
  if (!cache) return null;

  referenceSignature ??= getActorVariableReferenceSignature(result, plan);
  if (cache.definitionSignature !== plan.definitionSignature) return null;
  if (cache.referenceSignature !== referenceSignature) return null;

  return cache;
}

function applyActorVariableCache(result, cache) {
  for (const entry of cache.entries) {
    addRollVariable(result, entry.slug, entry.total, entry.source);
  }
}

function attachCustomVarCacheMetadata(result, cache) {
  const meta = ensureVarData(result)[VAR_META];
  meta.cache = {
    documentUuid: cache.documentUuid,
    definitionSignature: cache.definitionSignature,
    referenceSignature: cache.referenceSignature,
  };
}

function storeCustomVarCacheMetadata(result, actor, plan, referenceSignature) {
  const meta = ensureVarData(result)[VAR_META];
  const documentUuid = getDocumentUuid(actor);
  if (!plan.cacheable) {
    actorVariableResultCache.delete(actor);
    return;
  }

  const cache = {
    documentUuid,
    definitionSignature: plan.definitionSignature,
    referenceSignature,
  };

  meta.cache = cache;
  actorVariableResultCache.set(actor, {
    ...cache,
    entries: [...meta.sources.entries()].flatMap(([slug, sources]) =>
      sources.map((source) => ({
        slug,
        total: Number(source.total) || 0,
        source: { ...source },
      }))
    ),
  });
}

function collectDocumentVariables(
  document,
  {
    contextData,
    contextDataForEntry = null,
    sourceType = document.documentName,
    evaluations,
    variables = null,
  }
) {
  const documentVariables = variables ?? getFlagVariables(document);
  if (foundry.utils.isEmpty(documentVariables)) return;

  for (const entry of Object.values(documentVariables)) {
    const slug = entry.slug;
    if (!entry.formula) continue;

    const entryContextData = contextDataForEntry ? contextDataForEntry(entry) : contextData;
    const evaluation = makeVariableEvaluation(document, slug, entry, { contextData: entryContextData, sourceType });
    evaluations.push(evaluation);
  }
}

function applyDocumentVariables(
  document,
  result,
  { contextData = result, sourceType = document.documentName } = {}
) {
  const variables = getFlagVariables(document);
  if (foundry.utils.isEmpty(variables)) return;

  const evaluations = [];

  ensureVarData(result);
  collectDocumentVariables(document, {
    contextData,
    sourceType,
    evaluations,
    variables,
  });
  evaluateVariablesWithDependencies(evaluations, result);
}

function cloneRollDataForVariableEvaluation(rollData = {}) {
  const result = { ...rollData };
  const vars = rollData?.var;
  if (!vars || typeof vars !== "object" || Array.isArray(vars)) return result;

  result.var = { ...vars };
  const meta = getCustomVarMeta(rollData);
  if (!meta?.sources) return result;

  const clonedMeta = ensureVarData(result)[VAR_META];
  clonedMeta.sources = new Map(
    [...meta.sources.entries()].map(([slug, sources]) => [
      slug,
      sources.map((source) => ({ ...source })),
    ])
  );
  return result;
}

function removeDocumentVariableSources(result, document) {
  const vars = result?.var;
  const meta = getCustomVarMeta(result);
  if (!vars || !meta?.sources) return;

  const uuid = getDocumentUuid(document);
  for (const [slug, sources] of meta.sources.entries()) {
    const removed = sources.filter((source) => source.uuid === uuid);
    if (removed.length === 0) continue;

    const removedTotal = removed.reduce((sum, source) => sum + (Number(source.total) || 0), 0);
    const remainingTotal = (Number(vars[slug]) || 0) - removedTotal;
    if (Math.abs(remainingTotal) < 1e-9) delete vars[slug];
    else vars[slug] = remainingTotal;

    const retained = sources.filter((source) => source.uuid !== uuid);
    if (retained.length > 0) meta.sources.set(slug, retained);
    else meta.sources.delete(slug);
  }
}

function prepareDocumentVariableRollData(document, rollData) {
  const result = cloneRollDataForVariableEvaluation(rollData);
  removeDocumentVariableSources(result, document);
  applyDocumentVariables(document, result, { contextData: result, sourceType: document.documentName });
  return result;
}

function applyActorVariables(actor, result) {
  if (activeActorVariableEvaluations.has(actor)) return;
  activeActorVariableEvaluations.add(actor);

  try {
    if (getActorVariableSlugs(actor).size === 0) {
      removeCustomVarData(result);
      actorVariableResultCache.delete(actor);
      return;
    }

    const plan = makeActorVariablePlan(actor, result);
    const referenceSignature = plan.cacheable ? getActorVariableReferenceSignature(result, plan) : null;

    if (canReuseCustomVarData(result, actor, plan, referenceSignature)) return;

    removeCustomVarData(result);
    if (!plan.sources.length) {
      actorVariableResultCache.delete(actor);
      return;
    }

    const cached = getReusableActorVariableCache(result, actor, plan, referenceSignature);
    if (cached) {
      applyActorVariableCache(result, cached);
      attachCustomVarCacheMetadata(result, cached);
      return;
    }

    const evaluations = [];
    ensureVarData(result);
    for (const source of plan.sources) {
      const isActorSource = source.document === actor;

      collectDocumentVariables(source.document, {
        contextData: isActorSource ? () => result : () => buildItemRollData(source.document, result),
        contextDataForEntry: isActorSource
          ? null
          : (entry) => formulaNeedsItemRollData(entry.formula, result)
            ? lazyValue(() => buildItemRollDataForFormula(source.document, result, entry.formula))
            : () => result,
        sourceType: source.sourceType,
        evaluations,
        variables: source.variables,
      });
    }

    evaluateVariablesWithDependencies(evaluations, result);
    storeCustomVarCacheMetadata(result, actor, plan, referenceSignature);
  } finally {
    activeActorVariableEvaluations.delete(actor);
  }
}

function getRollDataWithCustomVars(document, result) {
  if (suppressRollDataHook > 0) return;
  if (!result || typeof result !== "object") return;

  if (isActorDocument(document)) {
    applyActorVariables(document, result);
    return;
  }

  if (isItemDocument(document)) {
    if (document.actor) return;
    applyDocumentVariables(document, result, { contextData: result, sourceType: "Item" });
  }
}

function normalizeUniversalRules(value) {
  const source = Array.isArray(value) ? value : value?.rules;
  if (!Array.isArray(source)) return [];

  const rules = [];
  const used = new Set();
  const targetMap = getUniversalTargetMap();
  for (const entry of source) {
    const label = String(entry?.label ?? "").trim();
    const formula = normalizeFormula(entry?.formula);
    const operator = String(entry?.operator ?? "add");
    const priority = Number(entry?.priority ?? 0);
    const target = normalizeRuleTarget(entry?.target);
    const modifier = String(entry?.modifier ?? "");
    const variables = [...getFormulaVariableReferences(formula)];
    if (formula === "") continue;
    if (variables.length === 0) continue;
    if (!hasOwn(UNIVERSAL_RULE_OPERATORS, operator)) continue;
    if (!Number.isFinite(priority)) continue;
    if (!isUniversalRuleTarget(target, targetMap)) continue;
    if (modifier === "") continue;
    if (pf1?.config?.bonusTypes && !hasOwn(pf1.config.bonusTypes, modifier)) continue;

    const id = makeEntryId(entry?.id ?? label ?? target, used);
    const rule = { id, label, formula, operator, priority, target, modifier, variables };
    const staticTarget = pf1?.config?.buffTargets?.[target];
    const targetDefinition = staticTarget ?? targetMap[target];
    let filterDefinition = staticTarget;
    if (!filterDefinition) {
      const category = target.startsWith("skill.") ? "skill" : targetDefinition?.category;
      filterDefinition = pf1?.config?.buffTargetCategories?.[category];
    }

    universalRuleMeta.set(rule, {
      deferred: Boolean(staticTarget?.deferred || /^skill\./.test(target)),
      filterDefinition,
      order: Number.MAX_SAFE_INTEGER,
      simple: Boolean(staticTarget?.simple),
      sort: targetDefinition?.sort ?? Number.MAX_SAFE_INTEGER,
      valueReferences: [
        ...variables.map((slug) => `var.${slug}`),
        ...getFormulaRollDataReferences(formula),
      ].sort(),
    });
    rules.push(rule);
  }

  return rules;
}

function setUniversalRulesCache(value) {
  const replaceActorContexts = universalRulesCache !== undefined;
  universalRulesCache = normalizeUniversalRules(value);
  universalRulesByVariable = new Map();
  actorApplicableRulesCache = new WeakMap();
  actorUniversalValueCache = new WeakMap();
  if (replaceActorContexts) actorUniversalContextCache = new WeakMap();

  const modifierOrder = new Map(
    Object.keys(pf1?.config?.bonusTypes ?? {}).map((modifier, index) => [modifier, index])
  );
  const sortedRules = [...universalRulesCache].sort((a, b) => {
    const priority = b.priority - a.priority;
    if (priority !== 0) return priority;

    const target = universalRuleMeta.get(a).sort - universalRuleMeta.get(b).sort;
    if (target !== 0) return target;
    return (modifierOrder.get(a.modifier) ?? Number.MAX_SAFE_INTEGER)
      - (modifierOrder.get(b.modifier) ?? Number.MAX_SAFE_INTEGER);
  });
  sortedRules.forEach((rule, order) => {
    universalRuleMeta.get(rule).order = order;
  });

  for (const rule of universalRulesCache) {
    for (const slug of rule.variables) {
      const rules = universalRulesByVariable.get(slug) ?? [];
      rules.push(rule);
      universalRulesByVariable.set(slug, rules);
    }
  }
}

function getUniversalRules() {
  if (universalRulesCache) return universalRulesCache;

  try {
    setUniversalRulesCache(game.settings.get(MODULE_ID, UNIVERSAL_RULES_SETTING));
  } catch (_error) {
    setUniversalRulesCache({ rules: [] });
  }

  return universalRulesCache;
}

function getUniversalTargetMap() {
  if (universalTargetMapCache) return universalTargetMapCache;

  try {
    const targets = pf1?.utils?.internal?.getBuffTargets?.("buffs");
    if (targets && typeof targets === "object") {
      // Actor-specific skills and casting profiles are absent from the global dictionary.
      const actors = new Set([...(game.actors ?? []), ...(game.actors?.tokens ? Object.values(game.actors.tokens) : [])]);
      for (const actor of actors) {
        for (const item of actor.itemTypes?.skill ?? []) {
          targets[`skill.${item.system.fullIdentifier}`] = { label: item.system.fullName, category: "skill" };
        }
        for (const profile of actor.itemTypes?.spellcasting ?? []) {
          const id = profile.system.identifier;
          for (const [target, label] of [
            [`cl.profile.${id}`, "PF1.CasterLevel.Label"],
            [`concentration.profile.${id}`, "PF1.Concentration.Label"],
            [`asf.${id}`, "PF1.ASF.Label"],
            [`castingClassLevel.${id}`, "PF1.Spellcasting.ClassLevel"],
          ]) targets[target] = { label: `${game.i18n.localize(label)} (${profile.name})`, category: "spell" };
        }
      }
      universalTargetMapCache = targets;
      return targets;
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | Could not build PF1 change target list.`, error);
  }

  const targets = pf1?.config?.buffTargets ?? {};
  universalTargetMapCache = targets;
  return targets;
}

function isUniversalRuleTarget(target, targetMap = getUniversalTargetMap()) {
  if (!target || target.startsWith("~") || targetMap[target]?.internal) return false;
  const definition = targetMap[target];
  return Boolean(definition?.label) || /^(?:skill\.~?[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?|(?:cl|concentration)\.profile\.[A-Za-z0-9_-]+|(?:asf|castingClassLevel)\.[A-Za-z0-9_-]+)$/.test(target);
}

function getUniversalRuleTargets(rules = universalRulesCache ?? []) {
  const targets = { ...getUniversalTargetMap() };
  for (const rule of rules) {
    if (!targets[rule.target] && isUniversalRuleTarget(rule.target, targets)) {
      targets[rule.target] = { label: rule.target, category: rule.target.startsWith("skill.") ? "skill" : "spell" };
    }
  }
  return Object.entries(targets)
    .filter(([value, target]) => !value.startsWith("~") && !target.internal && target?.label)
    .map(([value, target]) => {
      return {
        value,
        label: game.i18n.localize(target.label),
        category: target.category ?? "misc",
        sort: target?.sort ?? Number.MAX_SAFE_INTEGER,
      };
    })
    .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
}

function getUniversalRuleTargetGroups(rules) {
  if (universalTargetGroupsCache) return universalTargetGroupsCache;

  const categoryConfig = pf1?.config?.buffTargetCategories ?? {};
  const groups = new Map();

  for (const target of getUniversalRuleTargets(rules)) {
    const group = groups.get(target.category) ?? {
      key: target.category,
      label: categoryConfig[target.category]?.label
        ? game.i18n.localize(categoryConfig[target.category].label)
        : target.category,
      sort: target.sort,
      targets: [],
    };
    group.sort = Math.min(group.sort, target.sort);
    group.targets.push(target);
    groups.set(target.category, group);
  }

  universalTargetGroupsCache = [...groups.values()]
    .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
  return universalTargetGroupsCache;
}

function buildActorVariableSnapshot(actor) {
  let cacheable = true;
  const itemReferenceSets = [];
  const references = new Set();
  const slugs = new Set();
  const sources = [];
  const sourceByUuid = new Map();
  const signature = [];
  const varReferences = new Set();

  const addDocumentVariables = (document, sourceType) => {
    const entries = Object.values(getFlagVariables(document)).filter((entry) => entry.formula);
    if (entries.length === 0) return;

    const variables = Object.fromEntries(entries.map((entry) => [entry.id, entry]));
    const uuid = getDocumentUuid(document);
    const itemSystemReferences = new Set();

    for (const entry of entries) {
      const formulaReferences = getFormulaRollDataReferences(entry.formula);
      slugs.add(entry.slug);
      if (!formulaUsesFastEvaluator(entry.formula)) cacheable = false;
      if (sourceType === "Item") {
        itemReferenceSets.push(formulaReferences);
        for (const itemPath of getItemSystemReferencePaths(formulaReferences)) {
          itemSystemReferences.add(itemPath);
        }
      }
      for (const reference of getFormulaVariableReferences(entry.formula)) varReferences.add(reference);
      for (const reference of formulaReferences) {
        if (sourceType !== "Item" || !reference.startsWith("item.")) references.add(reference);
      }
    }

    const source = {
      document,
      sourceType,
      variables,
      definitionSignature: getVariableDefinitionSignature(variables),
      itemSystemReferences: [...itemSystemReferences].sort(),
    };

    sources.push(source);
    sourceByUuid.set(uuid, source);
    signature.push([
      sourceType,
      uuid,
      source.definitionSignature,
    ]);
  };

  addDocumentVariables(actor, "Actor");
  for (const item of actor.items ?? []) {
    if (itemGrantsActorVariables(item)) addDocumentVariables(item, "Item");
  }

  const referenceSignature = [...references];
  for (const reference of varReferences) {
    if (!slugs.has(reference)) referenceSignature.push(`var.${reference}`);
  }
  referenceSignature.sort();

  return {
    cacheable,
    definitionSignature: stableStringify(signature),
    itemReferenceSets,
    references,
    referenceSignature,
    slugs,
    sourceByUuid,
    sources,
  };
}

function getActorVariableSnapshot(actor) {
  let snapshot = actorVariableSnapshotCache.get(actor);
  if (!snapshot) {
    snapshot = buildActorVariableSnapshot(actor);
    actorVariableSnapshotCache.set(actor, snapshot);
  }
  return snapshot;
}

function getActorVariableSlugs(actor) {
  return getActorVariableSnapshot(actor).slugs;
}

function getVariableOwnerActor(document, operation = null) {
  if (isActorDocument(document)) return document;
  if (isItemDocument(document) && document.actor) return document.actor;

  const parent = operation?.parent?.syntheticActor ?? operation?.parent;
  if (isActorDocument(parent)) return parent;
  return null;
}

function invalidateActorVariableCaches(actor) {
  if (!actor) return;

  actorVariableSnapshotCache.delete(actor);
  actorApplicableRulesCache.delete(actor);
  invalidateActorVariableValues(actor);
}

function invalidateActorVariableValues(actor) {
  if (!actor) return;

  actorUniversalContextCache.delete(actor);
  actorUniversalValueCache.delete(actor);
  actorVariableResultCache.delete(actor);
}

function getVariableDefinitionSignature(variables) {
  return stableStringify(Object.values(variables)
    .filter((entry) => entry.formula)
    .map((entry) => [entry.id, entry.slug, entry.formula, entry.priority]));
}

function refreshDocumentVariableSnapshot(actor, document, included = true) {
  const snapshot = actorVariableSnapshotCache.get(actor);
  if (!snapshot) return;
  const source = snapshot.sourceByUuid.get(getDocumentUuid(document));
  const signature = included ? getVariableDefinitionSignature(getFlagVariables(document)) : "[]";
  if (signature !== (source?.definitionSignature ?? "[]")) invalidateActorVariableCaches(actor);
}

function ensureActorVariablePreparation(actor) {
  if (!actor) return;

  const context = actorUniversalContextCache.get(actor);
  const snapshot = getActorVariableSnapshot(actor);
  if (
    context?.variableDefinitionSignature === snapshot.definitionSignature
    && context?.preparedDefinitionSignature === snapshot.definitionSignature
  ) {
    actorVariableSnapshotCache.set(actor, snapshot);
    return;
  }

  invalidateActorVariableCaches(actor);
  actorVariableSnapshotCache.set(actor, snapshot);
  actor.reset?.();
}

function hasIncompleteUniversalPreparation(actor) {
  const context = actorUniversalContextCache.get(actor);
  return context?.actorVariableSlugs.size > 0
    && context.preparedDefinitionSignature !== context.variableDefinitionSignature;
}

function hasVariableFlagChange(changed) {
  return changeIncludesPath(changed, `flags.${MODULE_ID}.${FLAG_KEY}`);
}

function documentHasVariables(document) {
  const variables = safeGetFlag(document, MODULE_ID, FLAG_KEY);
  return variables && typeof variables === "object" && !foundry.utils.isEmpty(variables);
}

function changeIncludesPath(changed, path) {
  if (!changed || typeof changed !== "object") return false;

  for (const [key, value] of Object.entries(changed)) {
    const normalized = key.replace(/(^|\.)-=/g, "$1");
    if (normalized === path || normalized.startsWith(`${path}.`)) return true;
    if (!path.startsWith(`${normalized}.`)) continue;
    if (normalized !== key || value === null || typeof value !== "object" || Array.isArray(value)) return true;
    if (changeIncludesPath(value, path.slice(normalized.length + 1))) return true;
  }
  return false;
}

function itemSystemChangeAffectsVariableFormula(formula, changed, actorRollData = {}) {
  const references = getFormulaRollDataReferences(formula);
  if (references.size === 0) return false;
  if (referencesNeedFullItemRollData(references, actorRollData)) return true;

  return getItemSystemReferencePaths(references).some((path) => changeIncludesPath(changed, `system.${path}`));
}

function getItemVariableUpdateImpact(item, changed = null, { actor = null, lifecycle = false } = {}) {
  if (lifecycle) {
    if (!itemGrantsActorVariables(item) || !documentHasVariables(item)) return null;
    return Object.values(getFlagVariables(item)).some((entry) => entry.formula) ? "definitions" : null;
  }
  if (hasVariableFlagChange(changed)) return "definitions";
  if (!documentHasVariables(item)) return null;
  if (changeIncludesPath(changed, "type")) return "definitions";

  if (item.type === "buff" && changeIncludesPath(changed, "system.active")) {
    return "definitions";
  }
  if (!itemGrantsActorVariables(item) || !changeIncludesPath(changed, "system")) return null;

  const ownerActor = actor ?? getVariableOwnerActor(item);
  const source = actorVariableSnapshotCache.get(ownerActor)?.sourceByUuid.get(getDocumentUuid(item));
  const variables = source?.variables ?? getFlagVariables(item);
  const affectsItemData = Object.values(variables).some((entry) => {
    return entry.formula && itemSystemChangeAffectsVariableFormula(entry.formula, changed, ownerActor?.system ?? {});
  });
  return affectsItemData ? "values" : null;
}

function beginItemVariableUpdate(item, changed = null, operation = null, { lifecycle = false } = {}) {
  const actor = getVariableOwnerActor(item, operation);
  if (!actor) return;

  const impact = getItemVariableUpdateImpact(item, changed, { actor, lifecycle });
  if (!impact) return;

  pendingItemVariableActors.set(item, { actor, impact });
  if (impact === "definitions") invalidateActorVariableCaches(actor);
  else invalidateActorVariableValues(actor);
}

function finishItemVariableUpdate(item, { changed = null, operation = null, lifecycle = false } = {}) {
  const pending = pendingItemVariableActors.get(item);
  const actor = getVariableOwnerActor(item, operation) ?? pending?.actor;
  if (!actor) return;

  pendingItemVariableActors.delete(item);
  const impact = pending?.impact ?? getItemVariableUpdateImpact(item, changed, { actor, lifecycle });
  if (!impact) {
    if (hasIncompleteUniversalPreparation(actor)) ensureActorVariablePreparation(actor);
    return;
  }
  if (impact === "definitions") {
    const owned = actor.items?.has?.(item.id) ?? actor.items?.some?.((ownedItem) => ownedItem.id === item.id);
    refreshDocumentVariableSnapshot(actor, item, owned && itemGrantsActorVariables(item));
  } else if (!pending) {
    invalidateActorVariableValues(actor);
  }
  ensureActorVariablePreparation(actor);
}

function ruleVariablesExist(rule, actorVariableSlugs) {
  return rule.variables.length > 0 && rule.variables.every((slug) => actorVariableSlugs.has(slug));
}

function getActorUniversalContext(actor) {
  const snapshot = getActorVariableSnapshot(actor);
  let context = actorUniversalContextCache.get(actor);
  if (context && context.variableDefinitionSignature !== snapshot.definitionSignature) {
    invalidateActorVariableValues(actor);
    actorApplicableRulesCache.delete(actor);
    context = null;
  }
  if (!context) {
    context = {
      actorVariableSlugs: snapshot.slugs,
      preparedDefinitionSignature: null,
      variableDefinitionSignature: snapshot.definitionSignature,
      variableRollData: null,
    };
    actorUniversalContextCache.set(actor, context);
  }

  return context;
}

function isUniversalRuleValidForActor(rule, actor) {
  const definition = universalRuleMeta.get(rule)?.filterDefinition;
  if (!definition?.filters) return true;

  const validator = pf1?.utils?.internal?.isValidChangeTarget;
  if (typeof validator === "function") {
    return validator(definition, { actor }).valid !== false;
  }

  const actorFilters = definition.filters.actor;
  if (!actorFilters) return true;
  if (actorFilters.exclude?.includes(actor.type)) return false;
  if (actorFilters.include?.length && !actorFilters.include.includes(actor.type)) return false;
  return typeof actorFilters.fn !== "function" || actorFilters.fn(definition, { actor }) !== false;
}

function buildApplicableUniversalRules(actor, context) {
  const { actorVariableSlugs } = context;

  getUniversalRules();
  const cached = actorApplicableRulesCache.get(actor);
  if (
    cached?.actorType === actor.type
    && cached.definitionSignature === context.variableDefinitionSignature
  ) {
    return cached.rules;
  }

  const candidates = new Set();
  for (const slug of actorVariableSlugs) {
    for (const rule of universalRulesByVariable.get(slug) ?? []) candidates.add(rule);
  }

  const applicable = [...candidates]
    .filter((rule) => ruleVariablesExist(rule, actorVariableSlugs) && isUniversalRuleValidForActor(rule, actor))
    .sort((a, b) => universalRuleMeta.get(a).order - universalRuleMeta.get(b).order);

  const rules = {
    all: applicable,

  };
  const hasDynamicActorFilter = [...candidates].some((rule) => {
    return typeof universalRuleMeta.get(rule)?.filterDefinition?.filters?.actor?.fn === "function";
  });
  if (!hasDynamicActorFilter) {
    actorApplicableRulesCache.set(actor, {
      actorType: actor.type,
      definitionSignature: context.variableDefinitionSignature,
      rules,
    });
  }
  return rules;
}

function getApplicableUniversalRules(actor) {
  return buildApplicableUniversalRules(actor, getActorUniversalContext(actor)).all;
}

function hasRollDataPath(rollData, path) {
  return utils.getProperty(rollData, path) !== undefined;
}

function setRollDataPath(rollData, path, value) {
  const parts = path.split(".");
  const key = parts.pop();
  let target = rollData;

  for (const part of parts) {
    target[part] ??= {};
    target = target[part];
  }

  target[key] = value;
}

function getCachedActorVariableRollData(actor, rule) {
  const context = getActorUniversalContext(actor);
  // These aliases are assembled by buildFreshActorRollDataWithCustomVars too.
  // Keep nested system data read-only; variable evaluation owns only the var object.
  const input = { ...actor.system, classes: actor.classes, alignment: actor.alignment };
  input.var = cloneRollDataVarData(actor.system);
  input.dFlags = actor.itemFlags?.dictionary ?? {};
  input.bFlags = Object.fromEntries(Object.entries(actor.itemFlags?.boolean ?? {}).map(([key, value]) => [
    key, Array.isArray(value?.sources) ? (value.sources.length > 0 ? 1 : 0) : (value ? 1 : 0),
  ]));
  if (actor.system.traits?.size?.value !== undefined) {
    input.size = Math.min(Math.max(actor.system.traits.size.value, 0), pf1?.utils?.Size?.max ?? Number.MAX_SAFE_INTEGER);
  }
  pf1?.utils?.rollData?.addStatic?.(input);
  const plan = makeActorVariablePlan(actor, input);
  // These aliases are transformed by the v12 model and need its native roll-data path.
  const needsNative = (path) => /^(classes|alignment|spells)(\.|$)/.test(path)
    || /^attributes\.(hpAbility|speed)(\.|$)/.test(path);
  if ([...plan.references, ...getFormulaRollDataReferences(rule.formula)].some(needsNative)) return null;

  if (!plan.cacheable || !plan.sources.length) return null;
  for (const path of plan.references) {
    if (!hasRollDataPath(input, path)) return null;
  }

  const referenceSignature = getActorVariableReferenceSignature(input, plan);
  let baseRollData = context.variableRollData;
  if (
    !baseRollData
    || baseRollData.definitionSignature !== plan.definitionSignature
    || baseRollData.referenceSignature !== referenceSignature
  ) {
    const rollData = { var: cloneRollDataVarData(input) };
    const cache = getReusableActorVariableCache(input, actor, plan, referenceSignature);
    if (cache) applyActorVariableCache(rollData, cache);
    else {
      applyActorVariables(actor, input);
      rollData.var = input.var;
    }
    baseRollData = {
      definitionSignature: plan.definitionSignature,
      referenceSignature,
      rollData,
    };
    context.variableRollData = baseRollData;
  }

  const ruleReferences = getFormulaRollDataReferences(rule.formula);
  if (ruleReferences.size === 0) return baseRollData.rollData;

  const rollData = { ...baseRollData.rollData, var: baseRollData.rollData.var };
  for (const path of ruleReferences) {
    if (!hasRollDataPath(input, path)) return null;
    setRollDataPath(rollData, path, utils.getProperty(input, path));
  }

  return rollData;
}

function canUseCachedUniversalRollData(rule, rollData) {
  return Boolean(rollData && formulaUsesFastEvaluator(rule.formula));
}

function getUniversalRuleValueSignature(rule, rollData) {
  const references = universalRuleMeta.get(rule)?.valueReferences ?? [
    ...rule.variables.map((slug) => `var.${slug}`),
    ...getFormulaRollDataReferences(rule.formula),
  ].sort();

  return stableStringify([
    rule.formula,
    references.map((path) => [path, utils.getProperty(rollData, path)]),
  ]);
}

function evaluateUniversalRule(rule, actor) {
  let actorCache = null;
  let rollData = null;
  let signature = null;

  try {
    const cachedRollData = getCachedActorVariableRollData(actor, rule);
    rollData = canUseCachedUniversalRollData(rule, cachedRollData)
      ? cachedRollData
      : buildFreshActorRollDataWithCustomVars(actor);
    signature = getUniversalRuleValueSignature(rule, rollData);
    const cacheable = formulaUsesFastEvaluator(rule.formula) && !formulaHasDiceTerms(rule.formula);

    if (cacheable) {
      actorCache = actorUniversalValueCache.get(actor) ?? new Map();
      actorUniversalValueCache.set(actor, actorCache);

      const cached = actorCache.get(rule.formula);
      if (cached?.signature === signature) {
        return cached.value;
      }
    }

    const value = Number(rollFormulaSync(rule.formula, rollData, {
      actor,
      formula: rule.formula,
      target: rule.target,
      universalRule: rule,
    }).total) || 0;
    actorCache?.set(rule.formula, { signature, value });
    return value;
  } catch (error) {
    console.error(`${MODULE_ID} | Failed to evaluate universal rule ${rule.id}`, error);
    actorCache?.set(rule.formula, { signature, value: 0 });
    return 0;
  }
}

function makeUniversalChange(rule, actor) {
  const Change = pf1.models.components.MetaChange;
  universalChangeClass ??= class UniversalVariableChange extends Change {
    evaluate() {
      if (this.isEvaluated) return;
      const { rule, actor } = universalChangeContext.get(this);
      const formula = this.formula;
      // Evaluation happens in PF1's sorted application pass, after earlier changes.
      // Keep the source formula intact for reset(), and let PF1 mark it evaluated.
      this.formula = String(evaluateUniversalRule(rule, actor));
      try { super.evaluate({}); }
      finally { this.formula = formula; }
    }

    applyChange(actor, targets = null) {
      // The value evaluator obtains only the data needed by this rule.
      return super.applyChange(actor, targets, { rollData: {} });
    }
  };
  const change = new universalChangeClass({
    _id: rule.id,
    formula: rule.formula,
    operator: rule.operator,
    priority: rule.priority,
    target: rule.target,
    type: rule.modifier,
    flavor: rule.label || localize("UniversalRules.ModifierFlavor"),
  }, { strict: false });
  // Native virtual change IDs otherwise share the same namespace with other modules.
  Object.defineProperty(change, "uniqueId", { value: MODULE_ID + "-" + rule.id });
  universalChangeContext.set(change, { rule, actor });
  return change;
}

function appendActorPipelineUniversalChanges(actor, changes) {
  if (!Array.isArray(changes)) return;
  // Foundry has prepared embedded items before this hook, including remote updates.
  // Rebuild definitions once per actor preparation rather than relying on local pre-hooks.
  actorVariableSnapshotCache.delete(actor);
  const context = getActorUniversalContext(actor);
  for (const rule of buildApplicableUniversalRules(actor, context).all) {
    changes.push(makeUniversalChange(rule, actor));
  }
}

function finishUniversalPreparation(actor) {
  const context = getActorUniversalContext(actor);
  context.preparedDefinitionSignature = context.variableDefinitionSignature;
}

class UniversalRulesConfig extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  constructor(...args) {
    super(...args);
    this.rules = null;
  }

  static DEFAULT_OPTIONS = {
    id: MODULE_ID + "-universal-rules",
    classes: ["pf1", "pf1-custom-variable-rules"],
    tag: "form",
    window: { resizable: true, icon: "fa-solid fa-scale-balanced" },
    position: { width: 1180, height: 680 },
    form: {
      closeOnSubmit: true,
      handler: async function (event, form, formData) { await this._updateObject(event, formData); },
    },
  };

  static PARTS = { rules: { template: UNIVERSAL_RULES_TEMPLATE_PATH } };

  get title() {
    return localize("UniversalRules.Title");
  }

  async _prepareContext(options = {}) {
    const data = await super._prepareContext(options);
    universalTargetMapCache = undefined;
    universalTargetGroupsCache = undefined;
    const rules = this.rules ?? clone(getUniversalRules());
    const modifierTypes = pf1?.config?.bonusTypes ?? { untyped: "PF1.ModifierType.untyped" };
    const targetGroups = getUniversalRuleTargetGroups(rules);

    return {
      ...data,
      rules: rules.map((rule, index) => ({
        ...rule,
        canMoveDown: index < rules.length - 1,
        canMoveUp: index > 0,
        modifiers: Object.entries(modifierTypes).map(([value, label]) => ({
          value,
          label: game.i18n.localize(label),
          selected: value === rule.modifier,
        })),
        targetGroups: targetGroups.map((group) => ({
          ...group,
          targets: group.targets.map((target) => ({
            ...target,
            selected: target.value === rule.target,
          })),
        })),
        operators: Object.entries(UNIVERSAL_RULE_OPERATORS).map(([value, label]) => ({
          value,
          label: game.i18n.localize(label),
          selected: value === rule.operator,
        })),
        priorities: UNIVERSAL_RULE_PRIORITIES.map(({ value, label }) => ({
          value,
          label: game.i18n.localize(label),
          selected: value === Number(rule.priority),
        })),
      })),
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);

    const root = this.element;
    const importFile = root?.querySelector('[data-rule-import-file]');
    root?.querySelector('[data-rule-action="import"]')?.addEventListener("click", () => importFile?.click());
    importFile?.addEventListener("change", async () => {
      const file = importFile.files?.[0];
      importFile.value = "";
      if (!file) return;
      let json;
      try {
        json = await foundry.utils.readTextFromFile(file);
      } catch (_error) {
        ui.notifications.error(localize("UniversalRules.ImportReadError"));
        return;
      }
      this._importRules(json);
    });
    root?.querySelector('[data-rule-action="export"]')?.addEventListener("click", () => this._exportRules());
    root?.querySelector('[data-rule-action="add"]')?.addEventListener("click", () => {
      this.rules = this._readRules();
      this.rules.push({
        id: utils.randomID?.(8) ?? Math.random().toString(36).slice(2, 10),
        label: "",
        formula: "",
        operator: "add",
        priority: 0,
        target: "attack",
        modifier: "enh",
      });
      this.render();
    });

    for (const button of root?.querySelectorAll('[data-rule-action="delete"]') ?? []) {
      button.addEventListener("click", () => {
        const id = button.closest("[data-rule-id]")?.dataset.ruleId;
        this.rules = this._readRules().filter((rule) => rule.id !== id);
        this.render();
      });
    }

    for (const button of root?.querySelectorAll('[data-rule-action="move-up"], [data-rule-action="move-down"]') ?? []) {
      button.addEventListener("click", () => {
        const id = button.closest("[data-rule-id]")?.dataset.ruleId;
        const direction = button.dataset.ruleAction === "move-up" ? -1 : 1;
        this.rules = this._readRules();
        const index = this.rules.findIndex((rule) => rule.id === id);
        const targetIndex = index + direction;
        if (index < 0 || targetIndex < 0 || targetIndex >= this.rules.length) return;

        const [rule] = this.rules.splice(index, 1);
        this.rules.splice(targetIndex, 0, rule);
        this.render();
      });
    }
  }

  _readRules() {
    const rules = [];
    for (const row of this.form?.querySelectorAll("[data-rule-id]") ?? []) {
      const get = (field) => row.querySelector(`[data-rule-field="${field}"]`)?.value;
      rules.push({
        id: row.dataset.ruleId,
        label: get("label") ?? "",
        formula: get("formula") ?? "",
        operator: get("operator") ?? "add",
        priority: Number(get("priority") ?? 0),
        target: get("target") ?? "attack",
        modifier: get("modifier") ?? "enh",
      });
    }
    return rules;
  }

  _getValidatedRules() {
    const rawRules = this._readRules().filter((rule) => String(rule.formula).trim() !== "");
    const rules = normalizeUniversalRules({ rules: rawRules });
    if (rules.length !== rawRules.length) {
      ui.notifications.error(localize("UniversalRules.InvalidRule"));
      throw new Error(`${MODULE_ID} | Invalid universal variable rule.`);
    }
    return rules;
  }

  _exportRules() {
    const rules = this._getValidatedRules().map(({ id, label, formula, operator, priority, target, modifier }) => ({
      id, label, formula, operator, priority, target, modifier,
    }));
    foundry.utils.saveDataToFile(
      JSON.stringify({ rules }, null, 2),
      "application/json",
      `${MODULE_ID}-universal-rules.json`,
    );
  }

  _importRules(json) {
    let rules;
    try {
      const data = JSON.parse(json.replace(/^\uFEFF/, ""));
      const rawRules = Array.isArray(data) ? data : data?.rules;
      if (!Array.isArray(rawRules) || !rawRules.every((rule) => rule && typeof rule === "object"
        && !Array.isArray(rule) && typeof rule.formula === "string")) {
        throw new Error("Invalid rules file structure");
      }
      rules = normalizeUniversalRules({ rules: rawRules });
      if (rules.length !== rawRules.length) throw new Error("Invalid imported rules");
    } catch (_error) {
      ui.notifications.error(localize("UniversalRules.ImportInvalid"));
      return false;
    }

    this.rules = rules;
    this.render();
    ui.notifications.info(localize("UniversalRules.ImportSuccess", { count: rules.length }));
    return true;
  }

  async _updateObject(_event, _formData) {
    const rules = this._getValidatedRules();
    await game.settings.set(MODULE_ID, UNIVERSAL_RULES_SETTING, { rules });
    this.rules = null;
  }
}

function prepareValidationRollData(formula, rollData, selfSlug) {
  if (!selfSlug || !formulaReferencesVariable(formula, selfSlug)) return rollData;

  const data = {
    ...rollData,
    var: { ...(rollData.var ?? {}) },
  };

  if (!hasOwn(data.var, selfSlug)) data.var[selfSlug] = 0;
  return data;
}

function validateFormula(formula, rollData, { notify = true, selfSlug = null } = {}) {
  if (formula.length === 0) {
    if (notify) ui.notifications.warn(localize("Notifications.EmptyFormula"));
    return { result: false, total: 0 };
  }

  try {
    const data = prepareValidationRollData(formula, rollData, selfSlug);
    const roll = rollFormulaSync(formula, data, { formula }, { notify });
    if (roll.err) {
      if (notify) ui.notifications.error(roll.err.message ?? String(roll.err));
      return { result: false, total: roll.total ?? 0 };
    }

    return { result: true, total: roll.total ?? 0 };
  } catch (error) {
    console.error(`${MODULE_ID} | Formula validation failed`, error);
    if (notify) ui.notifications.error(error.message ?? String(error));
    return { result: false, total: 0 };
  }
}

async function saveSource(source) {
  if (!source.editable) return;

  for (const entry of Object.values(source.variables)) {
    const slug = entry.slug;

    if (entry.error?.slug) {
      ui.notifications.warn(localize("Notifications.BadSlug", { slug }));
      return;
    }

    if (entry.formula.length === 0) {
      ui.notifications.info(localize("Notifications.MissingFormula", { slug }));
      return;
    }

    if (entry.error?.formula) {
      ui.notifications.warn(localize("Notifications.BadFormula", { formula: entry.formula }));
      return;
    }
  }

  const cleaned = cleanVariables(source.variables);

  if (foundry.utils.isEmpty(cleaned)) {
    if (!foundry.utils.isEmpty(source.original ?? {})) await source.document.unsetFlag(MODULE_ID, FLAG_KEY);
    source.original = {};
    return;
  }

  const oldSlugs = Object.keys(source.original ?? {});
  const slugs = Object.keys(cleaned);
  const updateData = {};

  for (const [slug, value] of Object.entries(cleaned)) {
    if (stableStringify(value) !== stableStringify(source.original?.[slug])) {
      updateData[`flags.${MODULE_ID}.${FLAG_KEY}.${slug}`] = value;
    }
  }

  for (const slug of oldSlugs) {
    if (!slugs.includes(slug)) updateData[`flags.${MODULE_ID}.${FLAG_KEY}.-=${slug}`] = null;
  }

  if (!foundry.utils.isEmpty(updateData)) await source.document.update(updateData);
  source.original = clone(cleaned);
}

function makeSource({ key, document, type, name, editable, rollData, variables = null }) {
  const sourceVariables = variables ?? getFlagVariables(document);

  return {
    key,
    document,
    type,
    name,
    editable,
    variables: clone(sourceVariables),
    original: cleanVariables(sourceVariables),
    rollData,
  };
}

function buildRows(sources, { emptySourceKey, showSource, rollData = null }) {
  const rows = [];
  const slugCounts = new Map();
  const priorityOptions = VARIABLE_PRIORITIES.map(({ value, label }) => ({
    value,
    label: game.i18n.localize(label),
  }));

  for (const source of sources.values()) {
    for (const entry of Object.values(source.variables)) {
      const slug = entry.slug;
      const priority = normalizeEvaluationPriority(entry.priority);
      slugCounts.set(slug, (slugCounts.get(slug) ?? 0) + 1);
      const sourceTotal = rollData
        ? getRollDataSourceTotal(rollData, slug, source.document, entry.formula, entry.id)
        : null;

      rows.push({
        id: entry.id,
        sourceKey: source.key,
        sourceType: source.type,
        sourceName: source.name,
        slug,
        formula: entry.formula,
        priority,
        priorities: priorityOptions.map(({ value, label }) => ({
          value,
          label,
          selected: value === priority,
        })),
        value: sourceTotal ?? 0,
        resolved: sourceTotal != null,
        builtIn: false,
        stacked: false,
        canDelete: true,
        sourceIcon: source.type === "item" ? "fa-solid fa-cube" : "fa-solid fa-user",
        sourceTooltip: source.type === "item"
          ? localize("Source.ItemTooltip", { name: source.name })
          : localize("Source.ActorTooltip"),
      });
    }
  }

  for (const row of rows) {
    row.stacked = slugCounts.get(row.slug) > 1;
    row.stackedTooltip = row.stacked ? localize("StackedTooltip") : "";
  }

  rows.sort((a, b) => {
    const bySlug = a.slug.localeCompare(b.slug);
    if (bySlug !== 0) return bySlug;

    if (a.sourceType !== b.sourceType) return a.sourceType === "actor" ? -1 : 1;
    return a.sourceName.localeCompare(b.sourceName);
  });

  rows.push({
    id: "",
    sourceKey: emptySourceKey,
    sourceType: sources.get(emptySourceKey)?.type ?? "actor",
    sourceName: sources.get(emptySourceKey)?.name ?? localize("Source.Actor"),
    slug: "",
    formula: "",
    priority: 0,
    priorities: priorityOptions.map(({ value, label }) => ({
      value,
      label,
      selected: value === 0,
    })),
    value: 0,
    resolved: false,
    builtIn: true,
    stacked: false,
    canDelete: false,
    sourceIcon: "",
    sourceTooltip: "",
  });

  return rows.map((row) => ({ ...row, showSource }));
}

function updateDeletePlaceholder(container) {
  const rows = [...container.querySelectorAll(".custom-var")];
  const placeholder = rows.at(-1);
  if (!placeholder || placeholder.dataset.variableId) return;

  placeholder.querySelector("[data-custom-var-action='delete']")?.setAttribute("disabled", "");
  placeholder.classList.add("placeholder");
}

function rowRollData(row, sources, formula = "") {
  return sources.get(row.dataset.sourceKey)?.rollData?.(formula) ?? {};
}

function setRowValue(row, value) {
  row.querySelector(".value").textContent = `${Number(value) || 0}`;
}

function setInputError(input, message = "") {
  input.classList.toggle("error", message !== "");
  input.setCustomValidity(message);
  if (message) input.reportValidity();
}

function wireEditor(root, sources) {
  async function deleteVariable(event) {
    event.preventDefault();
    event.stopPropagation();

    const row = event.currentTarget.closest(".custom-var");
    const source = sources.get(row.dataset.sourceKey);
    const entryId = row.dataset.entryId;

    if (!source || !entryId) return;

    delete source.variables[entryId];
    await saveSource(source);
    row.remove();
  }

  async function changeSlug(event) {
    event.preventDefault();
    event.stopPropagation();

    const input = event.currentTarget;
    const row = input.closest(".custom-var");
    const source = sources.get(row.dataset.sourceKey);
    if (!source) return;

    const entryId = row.dataset.entryId;
    const slug = slugify(input.value);
    if (input.value !== slug) input.value = slug;

    if (!isValidSlug(slug)) {
      setInputError(input, localize("Validation.BadSlug"));
      if (entryId) source.variables[entryId].error.slug = true;
      return;
    }

    setInputError(input);

    const formulaInput = row.querySelector("[data-custom-var-input='formula']");
    const id = entryId || createEntryId(slug, source.variables);
    const entry = source.variables[id] ?? {
      id,
      formula: normalizeFormula(formulaInput?.value),
      priority: normalizeEvaluationPriority(
        row.querySelector("[data-custom-var-input='priority']")?.value
      ),
      error: { slug: false, formula: false },
    };

    entry.id = id;
    entry.slug = slug;
    entry.error.slug = false;
    source.variables[id] = entry;
    row.dataset.entryId = id;
    row.dataset.variableId = slug;
    row.classList.remove("placeholder");
    row.classList.remove("not-deletable");
    row.querySelector("[data-custom-var-action='delete']")?.removeAttribute("disabled");

    const formula = normalizeFormula(formulaInput?.value);
    if (formula.length === 0) {
      entry.error.formula = true;
      setInputError(formulaInput, localize("Validation.RequiredFormula"));
      return;
    }

    const { result, total } = validateFormula(formula, rowRollData(row, sources, formula), { selfSlug: slug });
    entry.error.formula = !result;
    setInputError(formulaInput, result ? "" : localize("Validation.BadFormula"));
    if (!result) return;

    await saveSource(source);
    row.dataset.resolved = "false";
    setRowValue(row, total);
  }

  async function changePriority(event) {
    event.preventDefault();
    event.stopPropagation();

    const input = event.currentTarget;
    const row = input.closest(".custom-var");
    const source = sources.get(row.dataset.sourceKey);
    const entry = source?.variables?.[row.dataset.entryId];
    if (!entry) return;

    entry.priority = normalizeEvaluationPriority(input.value);
    await saveSource(source);
    row.dataset.resolved = "false";
  }

  async function changeFormula(event) {
    event.preventDefault();
    event.stopPropagation();

    const input = event.currentTarget;
    const formula = normalizeFormula(input.value);
    const row = input.closest(".custom-var");
    const source = sources.get(row.dataset.sourceKey);
    if (!source) return;

    const entryId = row.dataset.entryId;
    const slug = row.dataset.variableId;
    const { result, total } = validateFormula(formula, rowRollData(row, sources, formula), { selfSlug: slug });

    if (!result) {
      setInputError(input, localize("Validation.BadFormula"));
      if (entryId) source.variables[entryId].error.formula = true;
      return;
    }

    setInputError(input);

    if (!slug) {
      const slugInput = row.querySelector(".slug");
      setInputError(slugInput, localize("Validation.RequiredSlug"));
      return;
    }

    if (!entryId || !source.variables[entryId]) return;

    source.variables[entryId].formula = formula;
    source.variables[entryId].error.formula = false;
    await saveSource(source);

    row.classList.remove("not-deletable");
    row.querySelector("[data-custom-var-action='delete']")?.removeAttribute("disabled");
    row.dataset.resolved = "false";
    setRowValue(row, total);
  }

  for (const button of root.querySelectorAll("[data-custom-var-action='delete']")) {
    button.addEventListener("click", deleteVariable);
  }

  for (const input of root.querySelectorAll("[data-custom-var-input='slug']")) {
    input.addEventListener("change", changeSlug);
  }

  for (const input of root.querySelectorAll("[data-custom-var-input='formula']")) {
    input.addEventListener("change", changeFormula);
  }

  for (const input of root.querySelectorAll("[data-custom-var-input='priority']")) {
    input.addEventListener("change", changePriority);
  }

  updateDeletePlaceholder(root);
}

function renderVariableEditor({ sources, emptySourceKey, isEditable, showSource, instructionKey, rollData = null }) {
  if (!editorTemplate) {
    console.warn(`${MODULE_ID} | Custom variable editor template is not loaded.`);
    return null;
  }

  const rows = buildRows(sources, { emptySourceKey, showSource, rollData });
  const html = editorTemplate({
    vars: rows,
    isEditable,
    showSource,
    instructions: localize(instructionKey),
  });

  const wrapper = document.createElement("div");
  wrapper.innerHTML = html.trim();
  const editor = wrapper.firstElementChild;

  if (!isEditable) {
    for (const input of editor.querySelectorAll("input")) input.readOnly = true;
  } else {
    wireEditor(editor, sources);
  }

  return editor;
}

function createActorCustomVarEditor(actor, { editable = actor.isOwner, context = {} } = {}) {
  const sheetRollData = getContextRollData(context);
  const actorRollData = lazyValue(() => sheetRollData ?? actor.getRollData());
  const snapshot = getActorVariableSnapshot(actor);
  const actorVariables = snapshot.sourceByUuid.get(getDocumentUuid(actor))?.variables ?? {};
  const actorSource = makeSource({
    key: "actor",
    document: actor,
    type: "actor",
    name: localize("Source.Actor"),
    editable,
    rollData: actorRollData,
    variables: actorVariables,
  });

  const sources = new Map([["actor", actorSource]]);

  for (const variableSource of snapshot.sources) {
    if (variableSource.sourceType !== "Item") continue;
    const item = variableSource.document;

    sources.set(`item.${item.id}`, makeSource({
      key: `item.${item.id}`,
      document: item,
      type: "item",
      name: item.name,
      editable,
      rollData: (formula = "") => buildItemRollDataForFormula(item, actorRollData(), formula),
      variables: variableSource.variables,
    }));
  }

  const rollData = hasSourceVariables(sources) ? actorRollData() : null;
  return renderVariableEditor({
    sources,
    emptySourceKey: "actor",
    isEditable: editable,
    showSource: sources.size > 1,
    instructionKey: "ActorInstructions",
    rollData,
  });
}

class ActorVariablesConfig extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.DocumentSheetV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-actor-{id}`,
    classes: ["pf1", "pf1-custom-actor-variables"],
    window: { icon: "fa-solid fa-puzzle-piece", resizable: true },
    position: { width: 900, height: 560 },
    viewPermission: 2,
    sheetConfig: false,
    ownershipConfig: false,
    canImport: false,
    form: {
      submitOnChange: false,
      closeOnSubmit: false,
      // The editor saves individual variable flags through its own listeners.
      handler: async function () {},
    },
  };

  static PARTS = {
    variables: { template: ACTOR_VARIABLES_TEMPLATE_PATH, scrollable: [".variables-body"] },
  };

  get title() {
    return `${this.document.name} — ${localize("Title")}`;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await loadEditorTemplate();
    return context;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const body = this.element.querySelector(".variables-body");
    if (!body) return;
    const editor = createActorCustomVarEditor(this.document, { editable: this.isEditable });
    if (editor) body.replaceChildren(editor);
  }
}

function openActorVariables(actor) {
  if (!isActorDocument(actor) || !["character", "npc"].includes(actor.type)) return null;
  if (!actor.testUserPermission(game.user, "OBSERVER")) return null;
  const app = Object.values(actor.apps).find((app) => app instanceof ActorVariablesConfig)
    ?? new ActorVariablesConfig({ document: actor });
  app.render({ force: true, focus: true });
  return app;
}

function addActorVariablesControl(sheet, controls) {
  const actor = getDocument(sheet);
  if (!isActorDocument(actor) || !["character", "npc"].includes(actor.type)) return;
  if (sheet.limited || !actor.testUserPermission(game.user, "OBSERVER")) return;
  if (controls.some((control) => control.action === `${MODULE_ID}.openVariables`)) return;
  const control = {
    action: `${MODULE_ID}.openVariables`,
    icon: "fa-solid fa-puzzle-piece",
    label: "PF1CustomVariables.Title",
    ownership: "OBSERVER",
    onClick: () => openActorVariables(actor),
  };
  const settingsIndex = controls.findIndex((entry) => entry.action === "settings");
  controls.splice(settingsIndex < 0 ? controls.length : settingsIndex, 0, control);
}

async function insertItemCustomVarEditor(sheet, html, context = {}) {
  const item = getDocument(sheet);
  if (!isItemDocument(item)) return;
  await loadEditorTemplate();

  const root = getRenderElement(html);
  if (!root || root.querySelector(".mkah-custom-vars")) return;

  const advancedTab = root.querySelector(".tab.advanced");
  if (!advancedTab) return;

  if (deferEditorUntilTab(root, "advanced", () => insertItemCustomVarEditor(sheet, root))) return;

  const editable = Boolean(sheet.isSafeEditable ?? sheet.isEditable ?? item.isOwner);
  const sheetRollData = getContextRollData(context);
  const actorRollData = lazyValue(() => item.actor ? sheetRollData ?? item.actor.getRollData() : {});
  const itemRollData = (formula = "") => {
    const baseRollData = sheetRollData ?? buildItemRollDataForFormula(item, actorRollData(), formula);
    return prepareDocumentVariableRollData(item, baseRollData);
  };
  const source = makeSource({
    key: "item",
    document: item,
    type: "item",
    name: item.name,
    editable,
    rollData: itemRollData,
  });
  const sources = new Map([["item", source]]);
  const rollData = hasSourceVariables(sources) ? itemRollData(getDocumentVariableFormulas(item)) : null;

  const editor = renderVariableEditor({
    sources,
    emptySourceKey: "item",
    isEditable: editable,
    showSource: false,
    instructionKey: "ItemInstructions",
    rollData,
  });
  if (!editor) return;

  const anchor = advancedTab.querySelector(".script-calls") ?? advancedTab.querySelector(".flags");
  if (anchor) anchor.after(editor);
  else {
    const effects = advancedTab.querySelector(".active-effects");
    if (effects) effects.before(editor);
    else advancedTab.append(editor);
  }
}

function reOrderRollDataHook() {
  const hooks = Hooks.events["pf1.rollData"];
  if (!Array.isArray(hooks) || hooks.length <= 1) return;

  const index = hooks.findIndex((hook) => hook.id === rollDataHookId);
  if (index < 0) return;

  const [hook] = hooks.splice(index, 1);
  hooks.push(hook);
}

function installApi() {
  const api = {
    getVariables: (document) => cleanVariables(getFlagVariables(document)),
    getUniversalRules: () => clone(getUniversalRules()),
    resetActor: (actor) => actor.unsetFlag(MODULE_ID, FLAG_KEY),
    resetItem: (item) => item.unsetFlag(MODULE_ID, FLAG_KEY),
    openActorVariables,
  };

  const module = game.modules.get(PACKAGE_ID) ?? game.modules.get(MODULE_ID);
  if (module) module.api = api;
}

function registerSettings() {
  game.settings.register(MODULE_ID, UNIVERSAL_RULES_SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: { rules: [] },
    onChange: (value) => {
      setUniversalRulesCache(value);
      pf1?.utils?.refreshActors?.();
    },
  });

  game.settings.registerMenu(MODULE_ID, UNIVERSAL_RULES_SETTING, {
    name: "PF1CustomVariables.UniversalRules.Title",
    label: "PF1CustomVariables.UniversalRules.Open",
    icon: "fa-solid fa-scale-balanced",
    type: UniversalRulesConfig,
    restricted: true,
  });
}

Hooks.once("init", registerSettings);
rollDataHookId = Hooks.on("pf1.rollData", getRollDataWithCustomVars);
Hooks.on("pf1.change.defaults", appendActorPipelineUniversalChanges);
Hooks.on("pf1.actor.prepareDerivedData", finishUniversalPreparation);
Hooks.on("preUpdateActor", (actor, changed) => {
  if (hasVariableFlagChange(changed)) invalidateActorVariableCaches(actor);
});
Hooks.on("updateActor", (actor, changed) => {
  const definitionsChanged = hasVariableFlagChange(changed);
  if (definitionsChanged) refreshDocumentVariableSnapshot(actor, actor);
  if (definitionsChanged || hasIncompleteUniversalPreparation(actor)) {
    ensureActorVariablePreparation(actor);
  }
});
Hooks.on("preUpdateItem", beginItemVariableUpdate);
Hooks.on("updateItem", (item, changed, operation) => {
  finishItemVariableUpdate(item, { changed, operation });
});
Hooks.on("preCreateItem", (item, changed, operation) => {
  beginItemVariableUpdate(item, changed, operation, { lifecycle: true });
});
Hooks.on("createItem", (item, operation) => {
  finishItemVariableUpdate(item, { operation, lifecycle: true });
});
Hooks.on("preDeleteItem", (item, operation) => {
  beginItemVariableUpdate(item, null, operation, { lifecycle: true });
});
Hooks.on("deleteItem", (item, operation) => {
  finishItemVariableUpdate(item, { operation, lifecycle: true });
});
Hooks.on("getHeaderControlsActorSheetPF", addActorVariablesControl);
Hooks.on("renderItemSheetPF", insertItemCustomVarEditor);
Hooks.once("ready", () => {
  installApi();
  reOrderRollDataHook();
});
