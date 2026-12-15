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
  skus: [],
  ...over,
});

test("accueil : « À faire » range contresigner, puis relancer, envoyer, compléter", () => {
  const list = todos([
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
  const list = todos([
    quote(1, { stage: "accepted", decision: { status: "accepted", direct: true, deadline: "2026-12-20" } }),
    quote(2, { stage: "accepted", decision: { status: "countersigned", direct: false, deadline: "2026-12-20" } }),
    quote(3, { stage: "ordered" }),
  ]);
  assert.deepEqual(list, []);
});

test("accueil : la validité qui expire passe avant la relance, une seule ligne par devis envoyé", () => {
  const list = todos([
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
  const list = todos([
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
