import { performance } from "node:perf_hooks";
import { actorWithItems, loadRuntime, rules } from "./runtime.mjs";

for (const formula of ["@item.level", "@classes.fighter.level", "@cl"]) {
  const { api, counts } = loadRuntime();
  const actor = actorWithItems(formula, 40);
  actor.system.details.biography = "x".repeat(100_000);
  for (const item of actor.items) item._source.system.description = "x".repeat(10_000);
  api.setUniversalRulesCache({ rules: rules(20) });
  const start = performance.now();
  for (let index = 0; index < 10; index++) api.applyPreparedUniversalChanges(actor);
  console.log(JSON.stringify({ formula, ...counts, milliseconds: +(performance.now() - start).toFixed(2) }));
}
