import test from "node:test";
import assert from "node:assert/strict";
import {
  createUndoRegistry,
  isFailure,
  isTypingTarget,
  isUndoShortcut,
} from "../app/lib/undo";
import { fold, palettePages } from "../app/components/ui/CommandPalette";

// Audit, constat 2 : pile d'annulation des actions réversibles (toast, Cmd+Z).
const arrived = {
  label: "Vitra : arrivé",
  action: "/app/suivi",
  data: { quote: "4", vendor: "Vitra", step: "arrived", done: "0" },
};
const ordered = {
  label: "Vitra : commandé",
  action: "/app/suivi",
  data: { quote: "4", vendor: "Vitra", step: "ordered", done: "0" },
};

test("annulation : la dernière action sort la première", () => {
  const r = createUndoRegistry();
  r.push(ordered);
  r.push(arrived);
  assert.equal(r.size(), 2);
  assert.equal(r.peek()?.label, "Vitra : arrivé");
  assert.deepEqual(r.pop()?.data, arrived.data);
  assert.equal(r.pop()?.label, "Vitra : commandé");
  assert.equal(r.pop(), null);
});

test("annulation : le bouton d'un toast retire son entrée, pas la dernière", () => {
  const r = createUndoRegistry();
  const first = r.push(ordered);
  r.push(arrived);
  assert.equal(r.take(first.id)?.label, "Vitra : commandé");
  assert.equal(r.take(first.id), null, "une entrée ne s'annule qu'une fois");
  assert.equal(r.size(), 1);
  assert.equal(r.peek()?.label, "Vitra : arrivé");
});

test("annulation : pile bornée, entrées trop anciennes oubliées", () => {
  let now = 0;
  const r = createUndoRegistry({ max: 2, ttl: 1000, now: () => now });
  r.push({ ...ordered, label: "a" });
  r.push({ ...ordered, label: "b" });
  r.push({ ...ordered, label: "c" });
  assert.equal(r.size(), 2);
  now = 500;
  assert.equal(r.peek()?.label, "c");
  now = 1501;
  assert.equal(r.pop(), null, "plus d'annulation par Cmd+Z après le délai");
});

test("annulation : les champs inscrits ne bougent plus", () => {
  const r = createUndoRegistry();
  const data = { id: "3", intent: "toggle" };
  r.push({ label: "Accès retiré", action: "/app/utilisateurs", data });
  data.intent = "autre";
  assert.equal(r.pop()?.data.intent, "toggle");
});

test("annulation : les abonnés sont prévenus à chaque changement", () => {
  const r = createUndoRegistry();
  let calls = 0;
  const off = r.subscribe(() => calls++);
  const e = r.push(arrived);
  r.take(e.id);
  r.push(arrived);
  r.clear();
  off();
  r.push(arrived);
  assert.equal(calls, 4);
});

test("Cmd+Z / Ctrl+Z : hors des champs de saisie seulement", () => {
  const key = (o: Partial<Parameters<typeof isUndoShortcut>[0]>) =>
    isUndoShortcut({
      key: "z",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: { tagName: "BODY" },
      ...o,
    });
  assert.equal(key({ metaKey: true }), true);
  assert.equal(key({ ctrlKey: true }), true);
  assert.equal(key({ metaKey: true, key: "Z" }), true);
  assert.equal(key({}), false);
  assert.equal(
    key({ metaKey: true, shiftKey: true }),
    false,
    "Maj+Cmd+Z rétablit",
  );
  assert.equal(
    key({ metaKey: true, target: { tagName: "INPUT", type: "text" } }),
    false,
  );
  assert.equal(key({ metaKey: true, target: { tagName: "TEXTAREA" } }), false);
  assert.equal(
    key({ metaKey: true, target: { tagName: "DIV", isContentEditable: true } }),
    false,
  );
  assert.equal(key({ metaKey: true, target: { tagName: "BUTTON" } }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "checkbox" }), false);
});

test("réponse d'action : erreur reconnue", () => {
  assert.equal(isFailure({ error: "Projet introuvable." }), true);
  assert.equal(isFailure({ ok: false }), true);
  assert.equal(isFailure({ ok: "Commande mise à jour." }), false);
  assert.equal(isFailure(undefined), false);
});

// Audit, constat 18 : palette Cmd+K.
test("palette : pages du menu selon le compte", () => {
  const id = (s: string) => s;
  const admin = palettePages(
    { admin: true, canQuote: false, showroom: true },
    id,
  ).map((p) => p.to);
  assert.ok(
    admin.includes("/app/utilisateurs") && admin.includes("/app/a-facturer"),
  );
  assert.ok(!admin.includes("/app/compte"));
  const archi = palettePages(
    { admin: false, canQuote: true, showroom: false },
    id,
  ).map((p) => p.to);
  assert.ok(archi.includes("/app/compte") && archi.includes("/app/carnets"));
  assert.ok(
    !archi.includes("/app/utilisateurs") && !archi.includes("/app/showroom"),
  );
  assert.equal(fold("Échantillons"), "echantillons");
});
