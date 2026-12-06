import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, type QuoteState } from "../app/domain/quote";
import { DRAFT_TTL, classify, draftDiff, readEntry, sweep, writeEntry } from "../app/domain/draft-store";

class Mem {
  m = new Map<string, string>();
  full = false;
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { if (this.full) throw new Error("QuotaExceededError"); this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}
const line = (id: string, name: string, qty = 1) => lineSchema.parse({ id, name, qty, price: 1000, discount: 0, vatRate: 21 });
const q = (lines: ReturnType<typeof line>[], client = "Anne"): QuoteState => ({
  ...emptyQuote(),
  project: "P",
  client,
  groups: lines.map((l) => ({ id: `g${l.id}`, section: "Séjour", sectionId: "s", selected: l.id, syncQty: true, items: [l] })),
});

test("copie locale : même version à restaurer, version dépassée en conflit, identique ignorée", () => {
  const saved = q([line("a", "Canapé")]);
  const mine = q([line("a", "Canapé", 2)]);
  assert.equal(classify(null, 3, saved), "none");
  assert.equal(classify({ version: 3, savedAt: 1, state: mine }, 3, saved), "recovery");
  assert.equal(classify({ version: 2, savedAt: 1, state: mine }, 3, saved), "conflict");
  assert.equal(classify({ version: 2, savedAt: 1, state: saved }, 3, saved), "none");
});

test("copie locale : stockage plein signalé, copies expirées et illisibles nettoyées", () => {
  const store = new Mem();
  const st = q([line("a", "Canapé")]);
  assert.equal(writeEntry(store, "mikado-draft:a", { version: 1, savedAt: Date.now(), state: st }), true);
  store.full = true;
  assert.equal(writeEntry(store, "mikado-draft:b", { version: 1, savedAt: Date.now(), state: st }), false);
  assert.equal(writeEntry(null, "mikado-draft:b", { version: 1, savedAt: Date.now(), state: st }), false);
  store.full = false;
  store.setItem("mikado-draft:old", JSON.stringify({ version: 1, savedAt: Date.now() - DRAFT_TTL - 1, state: st }));
  store.setItem("mikado-draft:bad", "{");
  store.setItem("autre", "{");
  assert.equal(sweep(store), 2);
  assert.deepEqual([...store.m.keys()].sort(), ["autre", "mikado-draft:a"]);
  assert.equal(readEntry(store, "mikado-draft:a")?.version, 1);
});

test("comparaison : lignes ajoutées, retirées, quantité et client", () => {
  const mine = q([line("a", "Canapé", 2), line("b", "Lampe")], "Anne");
  const saved = q([line("a", "Canapé", 1), line("c", "Tapis")], "Bruno");
  assert.deepEqual(draftDiff(mine, saved), [
    "Client : « Anne » sur cet appareil, « Bruno » enregistré",
    "Canapé : quantité 2 ici, 1 enregistrée",
    "Seulement sur cet appareil : Lampe (Séjour)",
    "Seulement dans le devis enregistré : Tapis (Séjour)",
  ]);
});
