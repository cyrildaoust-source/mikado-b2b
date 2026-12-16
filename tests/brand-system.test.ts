import test from "node:test";
import assert from "node:assert/strict";
import site from "../app/data/site-brand.json";
import {
  brandSystem,
  proSystem,
  readWebSystem,
  tokenGroups,
} from "../app/domain/brand-system";
import { cleJeton } from "../app/domain/regles";

const report = {
  controles: 1,
  composants: [{ nom: "button", fichiers: ["app/routes/app.tsx"], usages: 3 }],
  alertes: [],
  variables: { "--mikado": 7 },
};

test("site et plateforme partagent leur structure et gardent leurs propres valeurs", () => {
  const pro = brandSystem.parse(proSystem(report, {}, 0));
  const web = readWebSystem(site);
  assert.notEqual(pro.id, web.id);
  for (const profile of [pro, web]) {
    assert.deepEqual(
      new Set(profile.tokens.map((t) => t.group)),
      new Set(tokenGroups.map(([g]) => g)),
    );
    assert.ok(profile.components.some((c) => c.uses && c.files.length));
  }
  assert.equal(pro.tokens.find((t) => t.name === "--mikado")?.uses, 7);
  const ink = web.tokens.find((t) => t.name === "--ink")!.value;
  const changed = proSystem(report, { [cleJeton("ink")]: "#aabbcc" }, 1);
  assert.equal(
    changed.tokens.find((t) => t.name === "--ink")?.value,
    "#aabbcc",
  );
  assert.ok(changed.checks.some((c) => !c.ok));
  assert.equal(
    readWebSystem(site).tokens.find((t) => t.name === "--ink")?.value,
    ink,
  );
  assert.deepEqual(readWebSystem(site), web);
});

test("l’import du site refuse un profil pro ou incomplet", () => {
  assert.throws(() => readWebSystem(proSystem(report, {}, 0)));
  assert.throws(() =>
    readWebSystem({
      ...site,
      tokens: site.tokens.filter((t) => t.name !== "--accent"),
    }),
  );
  assert.throws(() => readWebSystem({ ...site, components: [] }));
});
