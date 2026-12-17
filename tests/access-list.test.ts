import assert from "node:assert/strict";
import { test } from "node:test";
import { accessList } from "../app/domain/access-list";
import { numberedPage } from "../app/lib/pagination";

const base = {
  id: 1, name: "Anne Legrand", email: "anne@example.be", officeOf: null,
  active: true, ready: true, toVerify: false, welcomeFailed: false,
};
const accounts = [
  base,
  { ...base, id: 2, name: "Salomé André", email: "s.andre@example.be", officeOf: "Zoé Leroy", ready: false, welcomeFailed: true, toVerify: true },
  { ...base, id: 3, name: "Paul Martin", email: "paul@example.be", toVerify: true },
  { ...base, id: 4, name: "Zoé Leroy", email: "zoe@example.be", active: false, ready: false, toVerify: true },
];
const search = (params: string) => accessList(accounts, new URLSearchParams(params));

test("Accès · le filtre à traiter dédoublonne les alertes et ignore les comptes retirés", () => {
  const { options, matches } = search("etat=attention");
  assert.deepEqual(matches.map((row) => row.id), [2, 3]);
  assert.deepEqual(Object.fromEntries(options.map(({ key, count }) => [key, count])), {
    tous: 4, actifs: 2, invites: 1, retires: 1, attention: 2,
  });
  assert.deepEqual(search("etat=retires").matches, [accounts[3]]);
  assert.deepEqual(search("etat=inconnu").matches, accounts);
});

test("Accès · la recherche croise nom, e-mail, bureau et état sans modifier les compteurs", () => {
  const result = search("q=andre+salome+ZOE&etat=invites");
  assert.deepEqual(result.matches, [accounts[1]]);
  assert.deepEqual(result.options, search("").options);
  assert.deepEqual(search("q=S.ANDRE%40example.be").matches, result.matches);
  assert.deepEqual(search("q=andre&etat=actifs").matches, []);
});

test("Accès · la recherche précède la pagination et un lien de fiche retrouve la bonne page", () => {
  const rows = Array.from({ length: 38 }, (_, i) => ({ ...base, id: i + 1, name: 'Compte ' + (i + 1) }));
  const url = new URL("https://example.test/app/utilisateurs?q=38");
  assert.deepEqual(accessList(rows, url.searchParams).matches, [rows[37]]);
  url.searchParams.set("compte", "30");
  const { matches, query } = accessList(rows, url.searchParams);
  assert.equal(query, "");
  const page = numberedPage(url, "comptes", matches, (row) => row.id === 30);
  assert.equal(page.current, 2);
  assert(page.items.includes(rows[29]));
});
