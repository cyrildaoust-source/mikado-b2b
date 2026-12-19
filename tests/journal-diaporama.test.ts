import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Presenter } from "../app/components/moodboard/Presenter";
import { blankPage } from "../app/domain/moodboard";
import { journalTitleKey, namedBoards, type JournalEntry } from "../app/domain/project-journal";

test("le journal reconnaît une étape malgré la casse, les espaces et les variantes Unicode", () => {
  assert.equal(journalTitleKey("  ESQUISSE　０１ "), journalTitleKey("Esquisse 01"));
  assert.notEqual(journalTitleKey("Esquisse 02"), journalTitleKey("Esquisse 01"));
});

const slides = ["Salon", "Cuisine"].map((title) => ({
  key: title, title, board: blankPage(title, title),
}));
const render = (journal: JournalEntry[]) =>
  renderToStaticMarkup(createElement(Presenter, {
    slides, journal, start: 1, resolve: (src) => src, onClose: () => {},
  }));

test("l’étape suit les pièces du devis, numérote les planches et écarte les pièces retirées", () => {
  const sections = [
    { key: "projet", title: "Tout le projet" },
    { key: "entree", title: "Entrée" },
    { key: "salon", title: "Séjour" },
  ];
  const boards = [
    blankPage("salon", "Première"), blankPage("projet", "Vue d’ensemble"),
    blankPage("salon", ""), blankPage("entree", "Console"),
    blankPage("cuisine", "Pièce retirée"), blankPage("salon", "Deuxième"),
  ];
  assert.deepEqual(namedBoards(boards, sections), [
    { board: boards[3], title: "Entrée" },
    { board: boards[0], title: "Séjour · 1/2" },
    { board: boards[5], title: "Séjour · 2/2" },
  ]);
});

test("sans révisions, le diaporama s'ouvre toujours sur la planche sélectionnée", () => {
  const html = render([]);
  assert.match(html, /aria-label="Présentation, Cuisine"/);
  assert.match(html, />2 \/ 2</);
  assert.doesNotMatch(html, /Tableau des révisions/);
});

test("six étapes ouvrent le diaporama sur deux pages de journal avant les deux planches", () => {
  const html = render(Array.from({ length: 6 }, (_, index) => ({
    id: String(index),
    number: index + 1,
    title: `Esquisse 0${index + 1}`,
    changes: "Îlot déplacé",
    createdAt: "2026-12-17T23:15:00Z",
    pages: ["Salon"],
  })));
  assert.match(html, /aria-label="Présentation, Journal du projet"/);
  assert.match(html, />1 \/ 4</);
  const first = html.split("</table>")[0];
  assert.match(first, /Tableau des révisions/);
  assert.match(first, /18\/12\/2026/);
  assert.match(first, /<th scope="row">Esquisse 01<\/th>.*Esquisse 05/);
  assert.doesNotMatch(first, /Esquisse 06/);
  assert.match(html, /Esquisse 06/);
});
