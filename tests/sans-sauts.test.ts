import { test } from "node:test";
import assert from "node:assert/strict";
import { choisirAide } from "../app/components/useAideCourte";
import { nommerPhoto, photoDeCarte } from "../app/lib/mouvement";

// Largeur d'un texte : 10 px par caractère, pour raisonner sans police.
const dix = (t: string) => t.length * 10;
const textes = ["Produit, designer, type, référence…", "Produit, designer…", "Rechercher…"];

test("texte d'aide : le texte complet quand il tient", () => {
  assert.equal(choisirAide(textes, 400, dix), "Produit, designer, type, référence…");
});

test("texte d'aide : le plus complet de ceux qui tiennent, jamais un texte coupé", () => {
  // 35 caractères ne tiennent pas dans 200 px, 18 oui.
  assert.equal(choisirAide(textes, 200, dix), "Produit, designer…");
  // Pile à la largeur : il tient.
  assert.equal(choisirAide(textes, 180, dix), "Produit, designer…");
  assert.equal(choisirAide(textes, 179, dix), "Rechercher…");
});

test("texte d'aide : le plus court quand rien ne tient", () => {
  assert.equal(choisirAide(textes, 20, dix), "Rechercher…");
});

// Fiche ouverte depuis une carte : la photo d'attente est celle que la carte
// a chargée, à sa taille, si c'est la même image.
const carte = (currentSrc: string) =>
  ({
    querySelector: () => ({ currentSrc, style: { setProperty() {} } }),
  }) as unknown as Element;
(globalThis as { document?: unknown }).document = { querySelectorAll: () => [] };

test("photo d'attente : la taille chargée par la carte, pour la même image", () => {
  nommerPhoto({ currentTarget: carte("https://cdn.shopify.com/s/files/chaise.jpg?v=3&width=450") });
  assert.equal(
    photoDeCarte("https://cdn.shopify.com/s/files/chaise.jpg?v=3"),
    "https://cdn.shopify.com/s/files/chaise.jpg?v=3&width=450",
  );
});

test("photo d'attente : rien à reprendre pour une autre image", () => {
  nommerPhoto({ currentTarget: carte("https://cdn.shopify.com/s/files/chaise.jpg?v=3&width=450") });
  assert.equal(photoDeCarte("https://cdn.shopify.com/s/files/table.jpg?v=3"), null);
  assert.equal(photoDeCarte(undefined), null);
});
