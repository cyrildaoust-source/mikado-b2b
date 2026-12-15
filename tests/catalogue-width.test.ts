import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CATALOGUE_MIN,
  QUOTE_MIN,
  catalogueBounds,
  catalogueWidthCookie,
  rubberBand,
  clampCatalogueWidth,
  readCatalogueWidth,
} from "../app/domain/catalogue-width";

test("largeur du catalogue : lue dans le cookie, sinon largeur par défaut", () => {
  assert.equal(readCatalogueWidth("a=1; mikado-catalogue=640; b=2"), 640);
  assert.equal(readCatalogueWidth("mikado-catalogue=640"), 640);
  assert.equal(readCatalogueWidth(null), null);
  assert.equal(readCatalogueWidth("mikado-catalogue="), null);
  assert.equal(readCatalogueWidth("mikado-catalogue=120"), null);
  assert.equal(readCatalogueWidth("mikado-catalogue=640px"), null);
  assert.equal(readCatalogueWidth("autre-mikado-catalogue=640"), null);
});

test("largeur du catalogue : le devis garde sa place, le catalogue son minimum", () => {
  assert.equal(clampCatalogueWidth(100, 1200), CATALOGUE_MIN);
  assert.equal(clampCatalogueWidth(2000, 1200), 1200 - QUOTE_MIN);
  assert.equal(clampCatalogueWidth(500.4, 1200), 500);
  // Fenêtre trop étroite pour les deux minimums : le catalogue garde le sien.
  assert.equal(clampCatalogueWidth(500, 700), CATALOGUE_MIN);
});

test("largeur du catalogue : cookie posé un an, effacé au double-clic", () => {
  assert.match(catalogueWidthCookie(640), /^mikado-catalogue=640; Path=\/app; SameSite=Lax; Max-Age=31536000$/);
  assert.match(catalogueWidthCookie(null), /Max-Age=0$/);
});

test("largeur du catalogue : au-delà d'une borne, la séparation résiste sans s'arrêter net", () => {
  const { min, max } = catalogueBounds(1200);
  assert.equal(rubberBand(500, min, max), 500);
  const a = rubberBand(max + 20, min, max),
    b = rubberBand(max + 200, min, max),
    c = rubberBand(max + 5000, min, max);
  assert.ok(a > max && b > a && c > b, "elle avance encore, de moins en moins");
  assert.ok(c < max + 48, "jamais plus de 48 px au-delà");
  assert.ok(rubberBand(min - 200, min, max) < min);
  assert.ok(rubberBand(min - 5000, min, max) > min - 48);
});
