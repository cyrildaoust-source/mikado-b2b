import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateAmbiances, selectAmbiances } from "../app/domain/inspiration-photos";

const title = "Fauteuil Repos";

const source = {
  kind: "review", reviewed_on: "2026-01-02", review_reference: "Salon",
  source_url: "https://exemple.be/repos",
};

function photo(n: number, altText: string | null = "Repos — ambiance") {
  return {
    id: `gid://shopify/MediaImage/${n}`,
    image: { url: `https://cdn.shopify.com/s/files/1/repos-${n}.jpg?v=1`, altText },
  };
}

function role(item: ReturnType<typeof photo>, name = "ambiance") {
  return { media_id: item.id, image_url: item.image.url, role: name, source };
}

function roles(...media: ReturnType<typeof role>[]) {
  return { schema: "mikado.media-roles@1", media };
}

test("toutes les ambiances validées suivent la galerie, même après la sixième image et sans mot-clé", () => {
  const a = photo(2, null);
  const b = photo(7, "  Salon plein sud  ");

  const media = [
    photo(1), { ...a, image: { ...a.image, width: 900, height: 600 } },
    {}, { image: null }, photo(5), photo(6), b,
  ];

  const field = roles(role(b), role(a), role(photo(1), "packshot"), role(photo(5), "detail"));
  assert.deepEqual(selectAmbiances(media, field, title), [
    { image: a.image.url, alt: title, width: 900, height: 600 },
    { image: b.image.url, alt: "Salon plein sud" },
  ]);
  assert.deepEqual(candidateAmbiances(media, field, title), [{ image: photo(6).image.url, alt: "Repos — ambiance" }]);
});

test("une photo produit ou une légende ne remplace jamais une ambiance classée", () => {
  const media = [photo(1), photo(2), photo(3), photo(4)];
  const field = roles(...["packshot", "packshot_complementaire", "detail", "dessin"].map((r, i) => role(media[i], r)));
  assert.deepEqual(selectAmbiances(media, undefined, title), []);
  assert.deepEqual(selectAmbiances(media, roles(), title), []);
  assert.deepEqual(selectAmbiances(media, field, title), []);
  assert.deepEqual(candidateAmbiances(media, field, title), []);
});

test("les provenances d’import et de référence officielle sont vérifiées sans les exposer", () => {
  const a = photo(1, "Jardin");
  const b = photo(2, "Salon");
  const run = { kind: "run", run_id: "lot-1", media_key: "jardin", plan_sha256: "a".repeat(64) };
  const filename = { kind: "official_filename", vendor: "Mikado", token: "room" };
  const field = { ...roles(), media: [{ ...role(a), source: run }, { ...role(b), source: filename }] };
  assert.deepEqual(selectAmbiances([a, b], field, title), [
    { image: a.image.url, alt: "Jardin" }, { image: b.image.url, alt: "Salon" },
  ]);
  const incomplete = { ...roles(), media: [{ ...role(a), source: { ...run, plan_sha256: "" } }] };
  assert.deepEqual(selectAmbiances([a], incomplete, title), []);
});

test("l’identifiant et l’URL complète doivent correspondre, y compris après un remplacement", () => {
  const a = photo(1);
  const b = photo(2);
  const field = roles(role(a), role(b));

  const stale = [
    { ...a, image: { ...a.image, url: a.image.url.replace("v=1", "v=2") } },
    { ...a, id: photo(3).id }, { image: a.image }, { ...a, image: photo(4).image },
  ];

  assert.deepEqual(selectAmbiances([...stale, b], field, title), [{ image: b.image.url, alt: b.image.altText }]);
  assert.deepEqual(candidateAmbiances(stale, field, title), []);
});

test("un champ invalide, une provenance manquante ou deux rôles concurrents bloquent aussi les suggestions", () => {
  const a = photo(1);
  const row = role(a);

  for (const field of [
    "{}", {}, { ...roles(row), schema: "mikado.media-roles@2" },
    roles(row, row), roles(row, role(photo(2), "studio")),
    roles({ ...row, source: { ...source, review_reference: " " } }),
    { ...roles(), media: [{ ...row, source: undefined }] },
    { ...roles(), media: [{ ...row, source: { kind: "variant_binding", variant_ids: ["1"] } }] },
  ]) {
    assert.deepEqual(selectAmbiances([a], field, title), []);
    assert.deepEqual(candidateAmbiances([a, photo(3, title)], field, title), []);
  }
});

test("deux tailles du même fichier ne génèrent qu’une carte et des rôles contradictoires l’excluent", () => {
  const a = photo(1);
  const b = { ...photo(2), image: { ...a.image, url: a.image.url + "&width=640" } };
  const expected = [{ image: a.image.url, alt: a.image.altText }];
  assert.deepEqual(selectAmbiances([a, b], roles(role(a), role(b)), title), expected);
  assert.deepEqual(candidateAmbiances([a, b], null, title), expected);
  assert.deepEqual(selectAmbiances([a, b], roles(role(a), role(b, "dessin")), title), []);
});

test("seules les URL du CDN Shopify sont proposées ou publiées", () => {
  for (const url of [
    "", "data:image/svg+xml;base64,xxx", "http://cdn.shopify.com/1.jpg", "https://cdn.shopify.com/",
    "https://cdn.shopify.com.exemple.be/1.jpg", "https://cdn.shopify.com@exemple.be/1.jpg",
    "https://test@cdn.shopify.com/1.jpg", "https://cdn.shopify.com:8080/1.jpg",
  ]) {
    const a = { ...photo(1), image: { url, altText: "Repos — ambiance" } };
    assert.deepEqual(selectAmbiances([a], roles(role(a)), title), []);
    assert.deepEqual(candidateAmbiances([a], null, title), []);
  }
});

test("les légendes explicites alimentent uniquement la revue des images non classées", () => {
  const labels = [
    "Repos — Ambiance", "Repos, mise en situation ; autres objets et meubles non inclus",
    "Repos – Lifestyle 2", "Repos — photo d’ambiance", "Repos - in situ",
  ];

  const images = labels.map((alt, n) => photo(n, alt));
  assert.deepEqual(selectAmbiances(images, null, title), []);
  assert.deepEqual(candidateAmbiances(images, null, title),
    images.map(({ image }) => ({ image: image.url, alt: image.altText })));

  const ambiguous = [
    "Spray d’ambiance", "Fauteuil d’intérieur", "Interior", "Repos — détail, ambiance",
    "Repos — ambiance studio", "Ambianceur", "Ambiance intérieure", "Repos — fond blanc — lifestyle", null,
  ];

  assert.deepEqual(candidateAmbiances(ambiguous.map((alt, n) => photo(n, alt)), undefined, title), []);
  assert.deepEqual(candidateAmbiances([photo(1, "In Situ")], null, "IN SITU"), []);
});
