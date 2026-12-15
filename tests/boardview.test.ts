import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { BoardView } from "../app/components/moodboard/BoardView";
import { blankPage } from "../app/domain/moodboard";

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
