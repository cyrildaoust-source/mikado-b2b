import test from "node:test";
import assert from "node:assert/strict";
import { sampleRequest, type Picked } from "../app/lib/selection";

const p = (over: Partial<Picked>): Picked => ({
  variantId: "gid://shopify/ProductVariant/1",
  productId: "1",
  vendor: "Vitra",
  title: "Eames DSW",
  finish: "Blanc - Érable",
  sku: "VIT-DSW-1",
  price: 37190,
  image: "",
  dimensions: "",
  lead: "À confirmer",
  addedAt: "2026-12-06T10:00:00Z",
  ...over,
});

// Constat 49 : demande d'échantillons avec les références et la date de retour.
test("demande d'échantillons : références, projet, date de retour", () => {
  const body = decodeURIComponent(
    sampleRequest(
      [
        p({}),
        p({
          variantId: "2",
          title: "AAC 22",
          vendor: "HAY",
          finish: "",
          sku: "",
        }),
      ],
      "2026-12-20",
      "Villa Lune",
    ),
  );
  assert.match(body, /subject=Échantillons · Villa Lune/);
  assert.match(
    body,
    /- Vitra · Eames DSW - Blanc - Érable \(réf\. VIT-DSW-1\)/,
  );
  assert.match(body, /- HAY · AAC 22\n/);
  assert.match(body, /J'aimerais les recevoir avant le 20\/12\/2026/);
});
