import { performance } from "node:perf_hooks";
import { fixtureV12, loadRuntimeV12, prepareV12, ruleV12 } from "./runtime-v12.mjs";

for (const formula of ["@item.level", "@classes.fighter.level", "@cl"]) {
  const runtime = loadRuntimeV12();
  const { actor, item } = fixtureV12(runtime, formula);
  actor.classes.fighter = { unlevel: 4, level: 4 };
  actor.system.details.biography = "x".repeat(100_000);
  for (let i = 1; i < 40; i++) {
    actor.items.set(`item${i}`, { ...item, id: `item${i}`, uuid: `Actor.actor.Item.item${i}`, system: { ...item.system } });
  }
  runtime.api.setUniversalRulesCache({ rules: Array.from({ length: 20 }, (_, i) => ruleV12({ id: `rule${i}` })) });
  const start = performance.now();
  for (let i = 0; i < 10; i++) {
    actor.system.attributes.attack.general = 0;
    prepareV12(runtime, actor);
  }
  console.log(JSON.stringify({ formula, ...runtime.counts, milliseconds: +(performance.now() - start).toFixed(2) }));
}
