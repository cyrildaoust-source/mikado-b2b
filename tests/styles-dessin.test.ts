import assert from "node:assert/strict";
import test from "node:test";
import postcss from "postcss";
import { editorSelector, simplifyTokens } from "../scripts/styles-dessin";

test("les menus, classes dynamiques et sélecteurs partagés restent disponibles sur le dessin", () => {
  const keep = editorSelector(new Set(["mbe", "pro-app", "hover:bg-muted", "px-4"]));
  assert.ok(keep(".mbe:not(:has(.ailleurs))"));
  assert.ok(keep(".devis, .pro-app :is(.mbe, .autre)"));
  assert.ok(keep(".mood-photo, .paper-uni, .tool-pen"));
  assert.ok(keep(".hover\\:bg-muted:hover"));
  assert.ok(keep(".px-4"));
  assert.ok(!keep(".pro-app .devis"));
  assert.ok(!keep(".autre, .pro-app:has(.ailleurs)"));
});

test("les réglages de thème et les tailles tactiles continuent à décider du style", () => {
  const rules = postcss.parse(`
    :root { --graisse-500: 500; --taille-4: 4px; --couleur-000000: #000; --control: 36px }
    @media (pointer: coarse) { :root { --control: 44px } }
    .mbe { font-weight: var(--graisse-500); height: var(--control); color: var(--couleur-000000) }
  `);
  simplifyTokens(rules, new Set(["--taille-4"]));
  const result = rules.toString();
  assert.match(result, /--taille-4: 4px/);
  assert.match(result, /font-weight: var\(--graisse-500\)/);
  assert.match(result, /height: var\(--control\)/);
  assert.match(result, /--control: 44px/);
  assert.match(result, /color: #000/);
});
