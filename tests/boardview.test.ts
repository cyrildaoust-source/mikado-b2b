import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { BoardView } from "../app/components/moodboard/BoardView";
import { autoLayout, blankPage } from "../app/domain/moodboard";

// Vignette d'une page dans le bouton « Page 2 » : ses textes (titre de la
// planche) ne doivent pas s'ajouter au nom du bouton (axe,
// label-content-name-mismatch).
const board = blankPage("salon", "Grand salon côté jardin");
const render = (decorative?: boolean) =>
  renderToStaticMarkup(createElement(BoardView, { board, resolve: (s: string) => s, decorative }));

test("BoardView : une vignette décorative est cachée aux lecteurs d'écran", () => {
  assert.match(render(true), /^<div[^>]*aria-hidden="true"/);
});

test("BoardView : la planche affichée seule reste lisible", () => {
  assert.doesNotMatch(render(), /aria-hidden/);
});

test("l’éditeur propose les formats adaptés de la photo du catalogue et respecte le fichier importé", () => {
  const cdn = "https://cdn.shopify.com/s/files/tissu.jpg?v=2";
  const file = "/app/quotes/3/moodboard/image/7";
  const board = autoLayout("salon", "Salon", "", [
    { src: cdn, alt: "Lin", ratio: 1.5 },
    { src: file, alt: "Plan", ratio: 2 },
  ]);
  const renderBoard = (editor: boolean) =>
    renderToStaticMarkup(createElement(BoardView, {
      board,
      resolve: (src) => src,
      renderItem: editor ? (item, content) => createElement("div", { key: item.id }, content) : undefined,
    }));
  const images = renderBoard(true).match(/<img [^>]+>/g) ?? [];
  const lin = images.find((img) => img.includes('alt="Lin"')) ?? "";
  const plan = images.find((img) => img.includes('alt="Plan"')) ?? "";
  assert.match(lin, /srcSet="[^"]*v=2&amp;width=300 300w,[^"]*width=1200 1200w"/i);
  assert.match(lin, /sizes="\d+vw"/);
  assert.ok(plan.includes(file));
  assert.doesNotMatch(plan, /srcSet|sizes=/i);

  const presentation = renderBoard(false);
  assert.ok(presentation.includes(cdn));
  assert.doesNotMatch(presentation, /srcSet|sizes=/i);
});
