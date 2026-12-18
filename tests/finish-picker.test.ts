import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { FinishPicker } from "../app/components/catalog/FinishPicker";
import { finishChoices } from "../app/domain/finish-choices";

const colors = { name: "Couleur", values: Array.from({ length: 25 }, (_, i) => `Tissu ${i + 1}`) };
const bases = { name: "Piètement", values: ["Poli", "Chromé", "Craie", "Noir", "Bordeaux"] };
const options = [colors, bases];

function finish(color: string, base: string, height?: string) {
  const values = [color, base];
  if (height) values.push(height);
  const id = values.join("-");
  return {
    id, image: `https://cdn.shopify.com/${id}.jpg`,
    options: values.map((value, i) => ({ name: options[i]?.name ?? "Hauteur", value })),
  };
}

const variants = colors.values.flatMap((color) => bases.values.map((base) => finish(color, base)));

test("chaque tissu conserve le piètement choisi et réciproquement, jusqu'à la 125e combinaison", () => {
  for (const v of variants) {
    for (const axis of options) {
      const choices = finishChoices(axis, variants, v);
      for (const value of axis.values) {
        const [color, base] = v.options.map((o) => o.name === axis.name ? value : o.value);
        const choice = choices.get(value);
        assert.equal(choice?.variant.id, finish(color, base).id);
        assert.deepEqual(choice?.changes, []);
      }
    }
  }
});

test("une combinaison impossible conserve les options compatibles et indique les changements", () => {
  const selected = finish("Vert", "Noir", "Haut");
  const difficult = [selected, finish("Rouge", "Poli", "Bas"), finish("Rouge", "Noir", "Bas")];
  const choices = finishChoices(colors, difficult, selected);
  assert.deepEqual(choices.get("Rouge"), { variant: difficult[2], changes: ["Bas"] });
  assert.equal(choices.has("Bleu"), false);
});

test("les choix restent nommés, les longues listes sont filtrables et le devis garde ses repères", () => {
  const $ = load(renderToStaticMarkup(createElement(FinishPicker, {
    options, variants, value: variants[124].id, onChange: () => {}, taken: id => id === variants[0].id,
  })));
  assert.equal($("fieldset").length, 2);
  assert.deepEqual($("legend strong").toArray().map((el) => $(el).text()), ["Tissu 25", "Bordeaux"]);
  assert.equal($('input[type="search"]').length, 1);
  assert.equal($('[role="radio"]').length, 30);
  assert.equal($('[role="radio"][aria-checked="true"]').length, 2);
  assert.equal($("img").length, 25);
  assert.match($('img').first().attr("src") || "", /Tissu.*1-Bordeaux/);
});

test("une finition sans photo reste lisible et un choix sans variante est désactivé", () => {
  const available = { ...finish("Rouge", "Poli"), image: "" };
  const $ = load(renderToStaticMarkup(createElement(FinishPicker, {
    options: [{ name: "Couleur", values: ["Rouge", "Bleu"] }, bases],
    variants: [available, finish("Rouge", "Chromé")], value: available.id,
    onChange: () => {}, taken: id => id === available.id,
  })));
  assert.equal($("fieldset").first().find("button:not(:disabled)").text(), "Rouge");
  assert.match($("fieldset").first().find("button:disabled").text(), /Bleu/);
  assert.equal($("button.taken").length, 2);
  assert.equal($("img").length, 0);
});
