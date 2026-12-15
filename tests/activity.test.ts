import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanPath,
  continues,
  deviceOf,
  duration,
  funnel,
  halt,
  pageLabel,
  reached,
  signals,
  topPages,
  trail,
  type Journey,
} from "../app/domain/activity";

const d = (s: string) => new Date(s);
const empty: Journey = {
  invited: null,
  opened: null,
  catalogue: null,
  quote: null,
  product: null,
  pdf: null,
  link: null,
  viewed: null,
  accepted: null,
  signed: null,
  invoiced: null,
  ordered: null,
  paid: null,
  delivered: null,
};

test("chemin gardé : une page de l'outil, sans paramètres", () => {
  assert.equal(cleanPath("/app/catalogue?q=chaise"), "/app/catalogue");
  assert.equal(cleanPath("/app/quotes/12/"), "/app/quotes/12");
  assert.equal(cleanPath("/app"), "/app");
  assert.equal(cleanPath("/connexion"), null);
  assert.equal(cleanPath("https://ailleurs.be/app"), null);
  assert.equal(cleanPath("/app/<script>"), null);
  assert.equal(cleanPath(12), null);
});

test("noms des pages", () => {
  assert.equal(pageLabel("/app"), "Accueil");
  assert.equal(pageLabel("/app/catalogue"), "Catalogue");
  assert.equal(pageLabel("/app/catalogue/8123"), "Fiche produit");
  assert.equal(pageLabel("/app/quotes/4"), "Devis");
  assert.equal(pageLabel("/app/quotes/4/moodboard"), "Mood board");
  assert.equal(pageLabel("/app/devis"), "Mes devis");
});

test("appareil tiré du navigateur", () => {
  assert.equal(
    deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"),
    "phone",
  );
  assert.equal(deviceOf("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), "tablet");
  assert.equal(deviceOf("Mozilla/5.0 (Linux; Android 14; SM-X710)"), "tablet");
  assert.equal(deviceOf("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile"), "phone");
  assert.equal(deviceOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)"), "desktop");
});

test("durées et visites", () => {
  assert.equal(duration(20_000), "moins d'une minute");
  assert.equal(duration(12 * 60_000), "12 min");
  assert.equal(duration(65 * 60_000), "1 h 05");
  const t = d("2026-12-02T10:00:00Z");
  assert.equal(continues(t, d("2026-12-02T10:29:00Z")), true);
  assert.equal(continues(t, d("2026-12-02T10:31:00Z")), false);
});

test("parcours : étapes à la suite et point d'arrêt", () => {
  const j: Journey = {
    ...empty,
    invited: d("2026-11-20T09:00:00Z"),
    opened: d("2026-11-21T09:00:00Z"),
    catalogue: d("2026-11-21T09:05:00Z"),
    quote: d("2026-11-22T09:00:00Z"),
  };
  assert.equal(reached(j), 4);
  const h = halt(j, d("2026-11-28T12:00:00Z"));
  assert.equal(h.last?.key, "quote");
  assert.equal(h.next?.key, "product");
  assert.equal(h.days, 6);
  // Une étape franchie après un trou ne compte pas dans la suite.
  assert.equal(reached({ ...j, catalogue: null }), 2);
  assert.equal(halt({ ...empty }, new Date()).next?.key, "invited");
});

test("entonnoir : combien franchissent chaque étape", () => {
  const a: Journey = { ...empty, invited: d("2026-11-01"), opened: d("2026-11-02") };
  const b: Journey = { ...empty, invited: d("2026-11-01") };
  const f = funnel([a, b]);
  assert.deepEqual(
    f.slice(0, 3).map((s) => s.count),
    [2, 1, 0],
  );
});

// Relecture du 15/12/2026, défaut 21 : « Devis créé 1/5 », « Lien envoyé
// 0/5 », « Accepté 1/5 » rendait l'entonnoir illisible. Chaque étape compte
// au plus autant d'architectes que la précédente.
test("entonnoir monotone : jamais plus d'architectes à l'étape suivante", () => {
  const journeys: Journey[] = [
    { ...empty, quote: d("2026-11-05"), accepted: d("2026-11-10"), paid: d("2026-11-20") },
    { ...empty, invited: d("2026-11-01"), opened: d("2026-11-02") },
    { ...empty, invited: d("2026-11-01"), link: d("2026-11-03") },
    { ...empty },
  ];
  const counts = funnel(journeys).map((s) => s.count);
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i] <= counts[i - 1], `étape ${i}`);
  const at = (k: string) => funnel(journeys).find((s) => s.key === k)?.count;
  assert.equal(at("invited"), 3);
  assert.equal(at("quote"), 2);
  assert.equal(at("link"), 2);
  assert.equal(at("accepted"), 1);
  assert.equal(at("delivered"), 0);
});

test("signaux : accès jamais ouvert, silence, erreurs, devis vides", () => {
  const now = d("2026-12-02T12:00:00Z");
  const never = signals({
    journey: { ...empty, invited: d("2026-11-25T12:00:00Z") },
    lastSeen: null,
    errors: 0,
    failedLogins: 0,
    emptyQuotes: 0,
    now,
  });
  assert.deepEqual(never.map((s) => s.text), [
    "Accès jamais ouvert, créé il y a 7 jours",
  ]);
  const quiet = signals({
    journey: { ...empty, invited: d("2026-11-01"), opened: d("2026-11-02") },
    lastSeen: d("2026-11-20T12:00:00Z"),
    errors: 2,
    failedLogins: 3,
    emptyQuotes: 1,
    now,
  });
  assert.deepEqual(quiet.map((s) => s.text), [
    "Aucune visite depuis 12 jours",
    "3 échecs de connexion",
    "2 pages d'erreur",
    "1 devis resté vide",
  ]);
});

test("pages les plus vues et suite d'une visite", () => {
  const paths = ["/app", "/app/catalogue", "/app/catalogue", "/app/catalogue/1", "/app/catalogue/2", "/app/quotes/3"];
  assert.deepEqual(topPages(paths)[0], { label: "Catalogue", count: 2 });
  assert.deepEqual(trail(paths), ["Accueil", "Catalogue", "Fiche produit", "Devis"]);
});

// Relecture du 14/12/2026, constat 17 : un compte ouvert avant le suivi n'a
// pas de date d'ouverture ; ses devis et acceptations comptent quand même,
// et les étapes d'avant comptent comme franchies (défaut 21 du 15/12/2026).
test("entonnoir et prochaine étape : une étape franchie après un trou compte", () => {
  const j: Journey = {
    ...empty,
    invited: d("2026-11-01"),
    quote: d("2026-11-05"),
    accepted: d("2026-11-10"),
  };
  const f = funnel([j]);
  assert.equal(f.find((s) => s.key === "quote")?.count, 1);
  assert.equal(f.find((s) => s.key === "opened")?.count, 1);
  assert.equal(f.find((s) => s.key === "link")?.count, 1);
  assert.equal(f.find((s) => s.key === "signed")?.count, 0);
  const h = halt(j, d("2026-11-12T12:00:00Z"));
  assert.equal(h.last?.key, "accepted");
  assert.equal(h.next?.key, "signed");
  assert.equal(h.days, 2);
});

test("visites : une présence datée compte toujours (relecture 7, défaut 5)", async () => {
  const { visitDates } = await import("../app/domain/activity");
  const now = d("2026-12-15T12:00:00Z");
  // Connexion aujourd'hui sans session suivie : une visite.
  assert.equal(visitDates([], [d("2026-12-15T01:08:00Z")], now).length, 1);
  // Connexion et devis modifié le même jour : une seule visite.
  assert.equal(visitDates([], [d("2026-12-15T01:08:00Z"), d("2026-12-15T09:00:00Z")], now).length, 1);
  // Un jour déjà couvert par une session suivie ne compte pas deux fois.
  const session = { lastSeenAt: d("2026-12-15T10:00:00Z") };
  assert.equal(visitDates([session], [d("2026-12-15T01:08:00Z")], now).length, 1);
  // Deux jours, deux visites ; rien sans date.
  assert.equal(visitDates([session], [d("2026-12-10T08:00:00Z"), null, undefined], now).length, 2);
  assert.equal(visitDates([], [null], now).length, 0);
});
