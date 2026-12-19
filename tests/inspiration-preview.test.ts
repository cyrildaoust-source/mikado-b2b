import { test } from "node:test";
import assert from "node:assert/strict";
import { rgbaToThumbHash } from "thumbhash";
import { inspirationColor } from "../app/services/inspiration-preview.server";

test("la teinte suit le groupe de pixels dominant, même avec deux couleurs opposées", () => {
  function twoColors(redColumns: number) {
    const pixels = Array.from({ length: 16 * 16 }, (_, i) =>
      i % 16 < redColumns ? [231, 54, 23, 255] : [15, 65, 215, 255],
    ).flat();
    const hash = Buffer.from(rgbaToThumbHash(16, 16, pixels)).toString("base64");
    const color = inspirationColor(hash);
    assert.ok(color && /^#[a-f0-9]{6}$/.test(color));
    return Buffer.from(color.slice(1), "hex");
  }

  const red = twoColors(10);
  const blue = twoColors(5);
  assert.ok(red[0] > 200 && red[2] < 60);
  assert.ok(blue[2] > 200 && blue[0] < 60);
});

test("conserver le fond neutre pour un aperçu absent, illisible ou transparent", () => {
  for (const hash of [undefined, null, "", "incomplet", "AAAAAAAAAAAAAAAAAAAA", "nDmCBQARmEeMdXkFR6d/evqnCId7hnI7KA=="]) {
    assert.equal(inspirationColor(hash), undefined);
  }
});
