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
  projectTimes,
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

test("le temps par devis se limite à la période et aux pages de chaque visite", () => {
  const at = (m: number) => new Date(m * 60_000);
  const event = (m: number, path: string, kind = "page") => ({ at: at(m), path, kind });
  const visits = [
    {
      startedAt: at(0),
      lastSeenAt: at(40),
      events: [
        event(0, "/app/quotes/4"),
        event(10, "/app/quotes/4/moodboard"),
        event(12, "/app/catalogue"),
        event(15, "/app/quotes/5/carnet"),
        event(19, "/app/quotes/6", "error"),
        event(22, "/app/quotes/7/partage"),
        event(23, "/app/quotes/0"),
        event(24, "/app/quotes/99999999999999999"),
        event(25, "/app/quotes/4"),
      ],
    },
    { startedAt: at(90), lastSeenAt: at(120), events: [event(90, "/app/quotes/5")] },
  ];
  assert.deepEqual(projectTimes(visits, at(5), at(100)), new Map([[4, 22 * 60_000], [5, 14 * 60_000]]));
});
