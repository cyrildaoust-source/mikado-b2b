import { test } from "node:test";
import assert from "node:assert/strict";
import { todos } from "../app/components/dashboard/todos";
import type { DashboardQuote } from "../app/services/dashboard.server";

const quote = (id: number, over: Partial<DashboardQuote>): DashboardQuote => ({
  id,
  number: `D-${id}`,
  title: `Projet ${id}`,
  customer: "",
  owner: null,
  stage: "draft",
  label: "Brouillon",
  decision: null,
  editing: false,
  total: 0,
  updatedAt: "2026-12-01T10:00:00Z",
  sentAt: null,
  sentDays: null,
  revision: null,
  validity: null,
  validityLeft: null,
  orderName: null,
  confirmed: false,
  orderedAt: null,
  delivery: null,
  lead: null,
  leadMissing: 0,
  leadProducts: 0,
  arrival: null,
  progress: null,
  feedbackAt: null,
  ...over,
});

test("accueil : « À faire » range contresigner, puis relancer, envoyer, compléter", () => {
  const { items: list } = todos([
    quote(1, { stage: "draft", updatedAt: "2026-12-10T10:00:00Z" }),
    quote(2, { stage: "ready", revision: 2 }),
    quote(3, { stage: "sent", sentAt: "2026-11-20T10:00:00Z", sentDays: 25, validity: "2027-01-20", validityLeft: 36 }),
    quote(4, { stage: "accepted", decision: { status: "accepted", direct: false, deadline: "2026-12-20" } }),
  ]);
  assert.deepEqual(
    list.map((x) => [x.q.id, x.kind, x.verb]),
    [
      [4, "countersign", "Valider"],
      [3, "follow-up", "Relancer"],
      [2, "send", "Envoyer"],
      [1, "complete", "Compléter"],
    ],
  );
  assert.equal(list[0].date, "2026-12-20");
  assert.equal(list[1].days, 25);
});

test("accueil : une commande directe ou déjà contresignée ne demande rien", () => {
  const { items: list } = todos([
    quote(1, { stage: "accepted", decision: { status: "accepted", direct: true, deadline: "2026-12-20" } }),
    quote(2, { stage: "accepted", decision: { status: "countersigned", direct: false, deadline: "2026-12-20" } }),
    quote(3, { stage: "ordered" }),
  ]);
  assert.deepEqual(list, []);
});

test("accueil : la validité qui expire passe avant la relance, une seule ligne par devis envoyé", () => {
  const { items: list } = todos([
    quote(1, { stage: "sent", sentAt: "2026-11-01T10:00:00Z", sentDays: 40, validity: "2026-12-10", validityLeft: -5 }),
    quote(2, { stage: "sent", sentAt: "2026-12-01T10:00:00Z", sentDays: 14, validity: "2026-12-18", validityLeft: 3 }),
  ]);
  assert.deepEqual(
    list.map((x) => [x.q.id, x.kind]),
    [
      [1, "expired"],
      [2, "expiring"],
    ],
  );
});

test("accueil : à rang égal, le plus ancien d'abord ; un brouillon avec retour client n'apparaît qu'une fois", () => {
  const { items: list } = todos([
    quote(1, { stage: "draft", updatedAt: "2026-12-12T10:00:00Z" }),
    quote(2, { stage: "draft", updatedAt: "2026-12-02T10:00:00Z" }),
    quote(3, { stage: "draft", feedbackAt: "2026-12-05T10:00:00Z" }),
  ]);
  assert.deepEqual(
    list.map((x) => [x.q.id, x.kind]),
    [
      [3, "feedback"],
      [2, "complete"],
      [1, "complete"],
    ],
  );
});

test("accueil : commande à vérifier, échéances puis envoi, huit tâches visibles au plus", () => {
  const { items, more } = todos([
    quote(1, { stage: "ready", revision: 2 }),
    quote(2, { stage: "sent", validity: "2026-12-01", validityLeft: -3 }),
    quote(3, { stage: "check" }),
    quote(4, { stage: "sent", validity: "2026-12-04", validityLeft: 0 }),
    ...Array.from({ length: 5 }, (_, i) => quote(5 + i, {})),
  ]);
  assert.equal(items.length, 8);
  assert.equal(more, true);
  assert.deepEqual(items.slice(0, 4).map(({ q, kind }) => [q.id, kind]), [
    [3, "check"],
    [2, "expired"],
    [4, "expiring"],
    [1, "send"],
  ]);
  assert.equal(items[1].date.slice(0, 10), "2026-12-01");
  assert.equal(items[2].days, 0);
  assert.equal(items[3].q.revision, 2);
});

test("accueil : le compteur inclut les devis à signer au-delà des huit lignes visibles", () => {
  const accepted = Array.from({ length: 9 }, (_, i) => quote(i, {
    stage: "accepted",
    decision: { status: "accepted", direct: false, deadline: "2026-12-20" },
  }));
  assert.equal(todos(accepted).toSign, 9);
  assert.equal(todos(accepted.slice(0, 8)).more, false);
});
