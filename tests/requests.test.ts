import { test } from "node:test";
import assert from "node:assert/strict";
import { readAnswer, readRequest, requestFeed } from "../app/domain/requests";
import { placementFromForm, targetRoomId } from "../app/domain/add-target";

const form = (o: Record<string, string | string[]>) => ({
  get: (k: string) => {
    const v = o[k];
    return Array.isArray(v) ? v[0] : (v ?? null);
  },
  getAll: (k: string) => {
    const v = o[k];
    return Array.isArray(v) ? v : v === undefined ? [] : [v];
  },
});

test("demandes : un délai ferme demande un message", () => {
  assert.deepEqual(readRequest(form({ kind: "delai", message: "" })), { error: "Écrivez votre question." });
  const r = readRequest(
    form({ kind: "delai", message: " Pour le 12 mars ? ", productId: "123abc", product: "Chaise  Hal", quote: "7" }),
  );
  assert.deepEqual(r, {
    kind: "delai",
    productId: "123",
    product: "Chaise Hal",
    quoteId: 7,
    detail: "",
    message: "Pour le 12 mars ?",
  });
});

test("demandes : fichiers 3D par formats cochés, marque par son nom", () => {
  assert.deepEqual(readRequest(form({ kind: "models3d" })), { error: "Cochez au moins un format." });
  const m = readRequest(form({ kind: "models3d", format: ["dwg2d", "revit", "xxx"] }));
  assert.ok(!("error" in m) && m.detail === "DWG 2D, Revit");
  assert.deepEqual(readRequest(form({ kind: "marque", brand: "  " })), { error: "Indiquez le nom de la marque." });
  const b = readRequest(form({ kind: "marque", brand: "Bolia", quote: "abc" }));
  assert.ok(!("error" in b) && b.detail === "Bolia" && b.quoteId === null);
  assert.deepEqual(readRequest(form({ kind: "inconnu" })), { error: "Choisissez le type de demande." });
});

test("demandes : une réponse « répondue » n'est jamais vide", () => {
  assert.deepEqual(readAnswer(form({ status: "answered", answer: "" })), { error: "Écrivez la réponse." });
  assert.deepEqual(readAnswer(form({ status: "progress", answer: "" })), { status: "progress", answer: "" });
  assert.deepEqual(readAnswer(form({ status: "x" })), { error: "Statut inconnu." });
});

test("demandes : une seule liste, signalements et échantillons compris, la plus récente d'abord", () => {
  const feed = requestFeed({
    requests: [
      {
        id: 1,
        kind: "models3d",
        productId: "42",
        product: "Hal",
        quoteId: null,
        quoteTitle: "",
        detail: "DWG 2D",
        message: "",
        status: "answered",
        answer: "Fichiers envoyés",
        createdAt: new Date("2026-12-10"),
      },
    ],
    issues: [
      {
        id: 5,
        kindLabel: "Pièce manquante",
        product: "Lampe",
        description: "Il manque l'abat-jour",
        status: "progress",
        statusLabel: "Pris en charge",
        response: "",
        createdAt: new Date("2026-12-12"),
        quoteId: 9,
        quoteTitle: "Villa",
      },
    ],
    samples: [
      {
        id: 3,
        number: "E-0003",
        status: "returned",
        statusLabel: "Rendue",
        project: "",
        note: "",
        answer: "",
        items: 2,
        createdAt: new Date("2026-12-11"),
      },
    ],
  });
  assert.deepEqual(
    feed.map((r) => [r.key, r.state, r.title, r.href]),
    [
      ["i5", "progress", "Lampe", "/app/quotes/9#suivi-livraison"],
      ["s3", "done", "E-0003", "/app/echantillons?onglet=demandes#E-0003"],
      ["r1", "done", "Hal · DWG 2D", "/app/catalogue/42?devis=aucun"],
    ],
  );
});

test("ajout au devis : la pièce proposée et l'emplacement choisi", () => {
  const rooms = [{ id: "a" }, { id: "b" }];
  assert.equal(targetRoomId(rooms, "a"), "a");
  assert.equal(targetRoomId(rooms, "disparue"), "");
  assert.equal(targetRoomId([], ""), "");
  assert.equal(placementFromForm(form({ placement: "option" })), "option");
  assert.equal(placementFromForm(form({ as: "alternative", group: "g1", room: "a" })), "alternative:g1");
  assert.equal(placementFromForm(form({ as: "option", group: "g1" })), "option:g1");
  assert.equal(placementFromForm(form({ as: "produit", group: "g1", room: "a" })), "section:a");
  assert.equal(placementFromForm(form({ room: "nouvelle", roomTitle: "  Salle  de bain " })), "newSection:Salle de bain");
  assert.equal(placementFromForm(form({ room: "nouvelle", roomTitle: " " })), "end");
  assert.equal(placementFromForm(form({})), "end");
});
