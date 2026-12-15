// Noms lus par un lecteur d'écran (skill verify-mikado-pro, 14/12/2026) :
// l'arbre ARIA de l'outil montrait « Prénomobligatoire », « 1 0 0 8 , 0 0 € »
// et « 1 étapes sur 14 ».
import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import type { JourneyStep } from "../app/domain/activity";
import { Champ, type ControleProps } from "../app/components/form/Champ";

/** Champ de saisie minimal : reçoit l'id et les attributs ARIA que Champ lui pose. */
const Saisie = (p: ControleProps) => createElement("input", p);
import { ChiffresRoulants } from "../app/components/ChiffresRoulants";
import { Steps } from "../app/components/activity/Activity";

const texte = (html: string) => html.replace(/<[^>]+>/g, "");
const libelle = (html: string) => texte(html.match(/<label[^>]*>(.*?)<\/label>/)![1]);

test("un champ obligatoire ou facultatif garde l'espace avant la mention", () => {
  const requis = renderToStaticMarkup(createElement(Champ, { label: "Prénom", requis: true, children: createElement(Saisie) }));
  assert.equal(libelle(requis), "Prénom obligatoire");
  const facultatif = renderToStaticMarkup(createElement(Champ, { label: "Site web", facultatif: true, children: createElement(Saisie) }));
  assert.equal(libelle(facultatif), "Site web facultatif");
});

test("un montant qui défile se lit d'un seul tenant", () => {
  const html = renderToStaticMarkup(createElement(ChiffresRoulants, { texte: "1 008,00 €" }));
  assert.match(html, /<span class="visually-hidden">1 008,00 €<\/span>/);
  assert.match(html, /class="chiffres-roulants" aria-hidden="true"/);
});

test("le parcours dit « 1 étape », « 2 étapes »", () => {
  const steps: JourneyStep[] = (["quote", "pdf", "link"] as const).map((key, i) => ({ key, label: `Étape ${i + 1}`, at: null }));
  const lu = (reached: number) =>
    renderToStaticMarkup(createElement(Steps, { steps, reached })).match(/aria-label="([^"]+)"/)![1];
  assert.equal(lu(1), "1 étape sur 3");
  assert.equal(lu(2), "2 étapes sur 3");
});
