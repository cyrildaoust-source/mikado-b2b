import test from "node:test";
import assert from "node:assert/strict";
import { adminSection, decodeSections, defaultShortcuts, ranking, readShortcuts, shortcutKey } from "../app/domain/admin-navigation";

test("menu admin : seule la rubrique est retenue, sans projet, utilisateur ni recherche", () => {
  assert.equal(adminSection("/app/activite/78", "?page=2"), "/app/activite");
  assert.equal(adminSection("/app/quotes/41", "?nom=client"), "/app/devis");
  assert.equal(adminSection("/app", "?vue=projets"), "/app?vue=projets");
  assert.equal(adminSection("/app", ""), null);
  assert.equal(adminSection("/app/compte", ""), null);
  assert.equal(adminSection("/app/pratique", "?compte=17"), "/app/utilisateurs");
  assert.deepEqual(decodeSections("/app/compte,/app/activite/1,/app/activite"), ["/app/activite"]);
});

test("menu admin : classement stable, raccourcis liés au compte, rejet des valeurs invalides", () => {
  const links = ["/app/activite", "/app/statistiques"];
  const most = ranking([...links, links[0]]);
  assert.deepEqual(most.slice(0, 2), [{ to: links[0], count: 2 }, { to: links[1], count: 1 }]);
  assert.deepEqual(ranking([]).slice(0, 5).map((r) => r.to), defaultShortcuts);
  const key = shortcutKey(8) + "=";
  const cookie = "theme=clair; " + key + encodeURIComponent([...links, links[0], "https://example.test/"].join(","));
  assert.deepEqual(readShortcuts(cookie, 8), links);
  assert.deepEqual(readShortcuts(cookie, 9), defaultShortcuts);
  assert.deepEqual(readShortcuts(key + "%FF", 8), defaultShortcuts);
  assert.deepEqual(readShortcuts(key + encodeURIComponent([...links, ...defaultShortcuts].join(",")), 8), defaultShortcuts);
});
