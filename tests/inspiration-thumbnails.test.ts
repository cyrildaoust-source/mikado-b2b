import assert from "node:assert/strict";
import { test } from "node:test";
import { thumbnailPlan } from "../app/components/inspiration-thumbnails";

test("distinguer un débit limité d'une latence uniforme ou d'une seule photo lente", () => {
  assert.equal(thumbnailPlan([450, 100, 275, 275]), "compact");
  assert.equal(thumbnailPlan([400, 580, 680, 800]), "compact");
  assert.equal(thumbnailPlan([450, 810, 1010, 1250]), "compact");
  assert.equal(thumbnailPlan([400, 420, 470, 1800]), 0);
  assert.equal(thumbnailPlan([2, 550, 630, 640]), 0);
  assert.equal(thumbnailPlan([0, 180, 410, 810]), 0);
});

test("les quatre photos doivent signaler un délai régulier avant d'anticiper la suite", () => {
  for (const sample of [
    [], [300, 310, 320], [300, 320, NaN, 350], [300, Infinity, 350, 360],
    [300, 310, 0, 330], [280, 249, 290, 330], [400, 440, 601, 501], [990, 955, 1001, 980],
  ]) {
    assert.equal(thumbnailPlan(sample), 0);
  }
});

test("la galerie anticipe six ou huit rangées sur un téléphone à deux colonnes", () => {
  assert.equal(thumbnailPlan([270, 250, 300, 310]), 12);
  assert.equal(thumbnailPlan([405, 410, 399, 500]), 12);
  assert.equal(thumbnailPlan([440, 400, 468, 600]), 16);
  assert.equal(thumbnailPlan([980, 1000, 965, 958]), 16);
});
