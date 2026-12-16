import test from "node:test";
import assert from "node:assert/strict";
import { isToastUndo, takeToast, toastOnPage, type Toast } from "../app/components/ui/Toast";

const toast: Toast = { message: "« Canapé » retiré du devis.", path: "/app/quotes/4" };

test("le message disparaît quand l'architecte change de page ou de devis", () => {
  assert.equal(toastOnPage(toast, "/app/quotes/4"), toast);
  assert.equal(toastOnPage(toast, "/app/quotes/5"), null);
  assert.equal(toastOnPage(toast, "/app/devis"), null);
  assert.equal(toastOnPage(null, "/app/devis"), null);
});

test("seuls Ctrl+Z et Cmd+Z déclenchent une annulation", () => {
  const key = {
    key: "z",
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    repeat: false,
    defaultPrevented: false,
  };

  assert.ok(isToastUndo(key));
  assert.ok(isToastUndo({ ...key, key: "Z", ctrlKey: false, metaKey: true }));

  for (const change of [
    { key: "y" },
    { ctrlKey: false },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { isComposing: true },
    { repeat: true },
    { defaultPrevented: true },
  ]) {
    assert.equal(isToastUndo({ ...key, ...change }), false);
  }
});

test("le dernier geste s’annule une seule fois même si son message est identique au précédent", () => {
  const next = { ...toast };
  let count = 0;
  const active = { current: { notice: next, undo: () => count++ } };

  assert.equal(takeToast(active, toast), null);
  takeToast(active, next)?.undo?.();
  takeToast(active, next)?.undo?.();
  assert.equal(count, 1);
});

test("un message fermé ou remplacé par une simple information ne permet plus d’annuler", () => {
  const active = { current: { notice: toast, undo: () => assert.fail() } };
  takeToast(active, toast);
  assert.equal(takeToast(active, toast), null);
  const info = { current: { notice: { ...toast, message: "Devis enregistré." } } };
  assert.equal(takeToast(info, toast), null);
});
