import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import Cabinet from "../app/routes/app.cabinet";
import { settledOutcome } from "../app/lib/fetcher-outcome";

test("Mon bureau ouvre Paiement et garde les champs d’identité dans le même formulaire", async () => {
  const { query, dataRoutes } = createStaticHandler([{
    path: "/app/cabinet",
    Component: Cabinet,
    loader: () => ({
      firm: { name: "Atelier", legalForm: "SRL", street: "", postalCode: "", city: "", country: "BE" },
      missing: [], missingFields: [], locked: [], who: { own: true }, team: { members: [] }, house: true,
    }),
  }]);

  const context = await query(new Request("http://localhost/app/cabinet?section=paiement"));
  assert.ok(!(context instanceof Response));
  const router = createStaticRouter(dataRoutes, context);
  const html = renderToStaticMarkup(createElement(StaticRouterProvider, { router, context, hydrate: false }));
  const tabs = html.match(/<button[^>]*role="tab"[^>]*>[^<]+/g) ?? [];
  const panels = html.match(/<div[^>]*role="tabpanel"[^>]*>/g) ?? [];
  assert.equal(tabs.length, 4);
  assert.equal(panels.length, tabs.length);

  for (const tab of tabs) {
    const active = tab.endsWith(">Paiement");
    const target = tab.match(/aria-controls="([^"]+)"/)?.[1];
    const panel: string | undefined = panels.find((p) => p.includes(`id="${target}"`));
    assert.ok(panel);
    assert.ok(tab.includes(`aria-selected="${active}"`));
    assert.equal(panel.includes(" hidden="), !active);
  }

  const form = html.match(/<form[^>]*class="cabinet-form"[^>]*>(.*?)<\/form>/s)?.[1] ?? "";
  assert.match(form, /name="name"/);
  assert.match(form, /name="iban"/);
  const legal = form.match(/<select[^>]*name="legalForm"[^>]*>.*?<\/select>/s)?.[0] ?? "";
  const id = legal.match(/id="([^"]+)"/)?.[1];
  assert.ok(id);
  assert.match(legal, /<option[^>]*value="SRL"[^>]*selected/);
  assert.ok(form.includes(`for="${id}"`));
  assert.equal((html.match(/data-slot="accordion-trigger"/g) ?? []).length, 2);
});

test("retrait d'un fichier : rien tant que le serveur n'a pas répondu", () => {
  const undo = () => {};
  const pending = { done: "Logo retiré.", undo };
  assert.equal(settledOutcome("submitting", undefined, pending), null);
  assert.equal(settledOutcome("loading", { error: "x" }, pending), null);
  assert.equal(settledOutcome("idle", undefined, pending), null);
  assert.equal(settledOutcome("idle", { error: "" }, null), null, "aucun envoi en attente");
});

test("retrait d'un fichier : « Annuler » seulement si le serveur a accepté", () => {
  const undo = () => {};
  const pending = { done: "Logo retiré.", undo };
  assert.deepEqual(settledOutcome("idle", {}, pending), pending);
  assert.deepEqual(
    settledOutcome("idle", { error: "Seule la personne qui a créé le bureau modifie sa fiche." }, pending),
    { error: "Seule la personne qui a créé le bureau modifie sa fiche.", vars: undefined },
  );
});
