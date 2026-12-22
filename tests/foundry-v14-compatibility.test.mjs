import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";

const coreRoot = process.env.FOUNDRY_APP_DIRECTORY ?? path.join(process.env.LOCALAPPDATA, "Programs/Foundry Virtual Tabletop/resources/app");
const helperSource = fs.readFileSync(path.join(coreRoot, "common/utils/helpers.mjs"), "utf8");
const packageSource = fs.readFileSync(path.join(coreRoot, "common/packages/base-package.mjs"), "utf8");
const helperStart = helperSource.indexOf("export function isNewerVersion(");
const helperEnd = helperSource.indexOf("\n/* -------------------------------------------- */", helperStart);
const compatibilityStart = packageSource.indexOf("  static testDependencyCompatibility(");
const compatibilityEnd = packageSource.indexOf("\n  /* -------------------------------------------- */", compatibilityStart);
const systemStart = packageSource.indexOf("  async _testSupportedSystems(");
const systemEnd = packageSource.indexOf("\n  /* -------------------------------------------- */", systemStart);
const context = vm.createContext({});
vm.runInContext(`
  Number.isNumeric = (value) => value !== "" && Number.isFinite(Number(value));
  Array.prototype.equals = function(other) { return this.length === other.length && this.every((value, index) => value === other[index]); };
  ${helperSource.slice(helperStart, helperEnd).replace("export ", "")}
  class PackageFixture {
    ${packageSource.slice(compatibilityStart, compatibilityEnd)}
    ${packageSource.slice(systemStart, systemEnd)}
  }
  globalThis.PackageFixture = PackageFixture;
`, context);

test("Foundry's actual loader rejects the alpha.1 maximum of 12 with PF1 12.0", () => {
  assert.equal(context.PackageFixture.testDependencyCompatibility({ minimum: "12.0", maximum: "12" }, { version: "12.0" }), false);
});

test("v12 manifest passes Foundry's actual supported-system loader", async () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../pf1-v12/module.json", import.meta.url)));
  const pkg = new context.PackageFixture();
  pkg.relationships = { systems: new Set(manifest.relationships.systems) };
  for (const version of ["12.0", "12.0.1", "12.1", "12.11"]) {
    assert.equal(await pkg._testSupportedSystems(new Map([["pf1", { version, unavailable: false }]])), true, `PF1 ${version} must load`);
  }
  for (const version of ["11.11", "13.0"]) {
    assert.equal(await pkg._testSupportedSystems(new Map([["pf1", { version, unavailable: false }]])), false, `PF1 ${version} must remain separate`);
  }
});
