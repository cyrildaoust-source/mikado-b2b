import test from "node:test";
import assert from "node:assert/strict";
import {
  thumbUrl,
  productsHref,
  productsQuery,
  kvadratOf,
  kvadratProposals,
  modelOf,
  parseChecked,
  parseStockInput,
  proposalsOf,
  stockCsv,
  stockFor,
} from "../app/domain/sample-stock";

test("échantillons en main : le modèle d'un tapis perd son type et ses dimensions", () => {
  assert.equal(modelOf("Tapis Lucens 140 × 200 cm", "Tapis"), "Lucens");
  assert.equal(modelOf("Tapis Lucens Ø 250 cm", "Tapis"), "Lucens");
  assert.equal(modelOf("Tapis de couloir Adonic Mist 80 × 250 cm", "Tapis de couloir"), "Adonic Mist");
  assert.equal(modelOf("Tapis Loop Kaze 200 x 300 cm", ""), "Loop Kaze");
  assert.equal(modelOf("Chaise Panton", "Chaise"), "Panton");
});

test("échantillons en main : un tapis donne une ligne par modèle et couleur, toutes tailles confondues", () => {
  const got = proposalsOf([
    { title: "Tapis Lucens 140 × 200 cm", productType: "Tapis", options: [{ name: "Couleur", values: ["Acier", "Ambre"] }] },
    { title: "Tapis Lucens 200 × 300 cm", productType: "Tapis", options: [{ name: "Couleur", values: ["Acier", "Rose"] }] },
  ]);
  assert.deepEqual(
    got.map((p) => `${p.model}|${p.finish}|${p.kind}`),
    ["Lucens|Acier|morceau", "Lucens|Ambre|morceau", "Lucens|Rose|morceau"],
  );
});

test("échantillons en main : Vitra donne ses finitions par option, sans tailles ni patins", () => {
  const got = proposalsOf([
    {
      title: "Fauteuil Eames Lounge Chair",
      productType: "Fauteuil",
      options: [
        { name: "Couleur cuir", values: ["Neige", "Cognac"] },
        { name: "Piètement", values: ["Aluminium poli"] },
      ],
    },
    { title: "Chaise All Plastic", productType: "Chaise", options: [{ name: "Couleur", values: ["Blanc"] }, { name: "Patin", values: ["Patin sol dur"] }] },
    { title: "Table Belleville", productType: "Table", options: [{ name: "Taille", values: ["Ø 79 cm"] }] },
    { title: "Table Eames LTR", productType: "Table d'appoint", options: [{ name: "Plateau - Piètement", values: ["Marbre clair - Chromé"] }] },
  ]);
  const keys = got.map((p) => `${p.group}|${p.finish}`);
  assert.deepEqual(keys, [
    "Couleur|Blanc",
    "Couleur cuir|Cognac",
    "Couleur cuir|Neige",
    "Piètement|Aluminium poli",
    "Piètement|Chromé",
    "Plateau|Marbre clair",
  ]);
  assert.ok(got.every((p) => p.model === "" && p.kind === "finition"));
});

test("échantillons en main : la fiche dit quand la finition choisie est au magasin", () => {
  const rows = [
    { vendor: "Linie Design", model: "Lucens", finish: "Acier" },
    { vendor: "Vitra", model: "", finish: "Noyer naturel" },
    { vendor: "Vitra", model: "", finish: "Chromé" },
  ];
  const rug = { vendor: "Linie Design", title: "Tapis Lucens 200 × 300 cm", productType: "Tapis" };
  assert.equal(stockFor(rows, rug, [{ name: "Couleur", value: "acier" }]).length, 1);
  assert.equal(stockFor(rows, rug, [{ name: "Couleur", value: "Ambre" }]).length, 0);
  const other = { vendor: "Linie Design", title: "Tapis Margun 200 × 300 cm", productType: "Tapis" };
  assert.equal(stockFor(rows, other, [{ name: "Couleur", value: "Acier" }]).length, 0);
  const chair = { vendor: "Vitra", title: "Fauteuil Eames Lounge Chair", productType: "Fauteuil" };
  assert.equal(stockFor(rows, chair, [{ name: "Placage bois", value: "Noyer naturel" }]).length, 1);
  const ltr = { vendor: "Vitra", title: "Table d'appoint Eames LTR", productType: "Table d'appoint" };
  assert.equal(stockFor(rows, ltr, [{ name: "Plateau - Piètement", value: "Marbre clair - Chromé" }]).length, 1);
});

test("échantillons en main : saisies relues, doublons retirés, CSV lisible par Excel", () => {
  assert.equal(parseStockInput({ vendor: "Vitra", finish: "  " }), null);
  assert.deepEqual(parseStockInput({ vendor: "Kvadrat", model: "Hallingdal 65", finish: "130", kind: "carte" }), {
    vendor: "Kvadrat", model: "Hallingdal 65", finish: "130", kind: "carte", group: "", reference: "", note: "",
  });
  assert.equal(parseStockInput({ vendor: "Kvadrat", finish: "130", kind: "pirate" })?.kind, "autre");
  const got = parseChecked(JSON.stringify([
    { model: "Lucens", finish: "Acier", kind: "morceau" },
    { model: "lucens", finish: "ACIER" },
    { finish: "" },
  ]));
  assert.equal(got.length, 1);
  assert.deepEqual(parseChecked("pas du json"), []);
  const csv = stockCsv("Linie Design", [{ model: "Lucens", finish: "Acier; brossé", group: "Lucens", kind: "morceau", held: true }]);
  assert.ok(csv.startsWith("﻿Marque;"));
  assert.ok(csv.includes('Linie Design;Lucens;Lucens;"Acier; brossé";Morceau de tapis;oui'));
});

test("échantillons en main : un tissu Vitra vendu en fiche à part donne une carte par couleur", () => {
  const got = proposalsOf(
    [
      { title: "Fauteuil Amoebe Volo", productType: "Fauteuil", options: [{ name: "Couleur", values: ["Orange", "Noir"] }] },
      { title: "Tabouret Visiona Volo", productType: "Tabouret", options: [{ name: "Couleur", values: ["Orange"] }] },
      {
        title: "Fauteuil Cone Chair Laser RE",
        productType: "Fauteuil",
        options: [{ name: "Couleur", values: ["Crème"] }, { name: "Piètement", values: ["Acier inoxydable"] }],
      },
      { title: "Chaise Panton", productType: "Chaise", options: [{ name: "Couleur", values: ["Noir"] }] },
    ],
    "Vitra",
  );
  assert.deepEqual(
    got.map((p) => `${p.group}|${p.model}|${p.finish}|${p.kind}`),
    [
      "Couleur||Noir|finition",
      "Piètement||Acier inoxydable|finition",
      "Tissu Laser RE|Laser RE|Crème|carte",
      "Tissu Volo|Volo|Noir|carte",
      "Tissu Volo|Volo|Orange|carte",
    ],
  );
  const rows = [{ vendor: "Vitra", model: "Volo", finish: "Orange", kind: "carte" }];
  const stool = { vendor: "Vitra", title: "Tabouret Visiona Volo", productType: "Tabouret" };
  assert.equal(stockFor(rows, stool, [{ name: "Couleur", value: "Orange" }]).length, 1);
  const tonus = { vendor: "Vitra", title: "Tabouret Visiona Tonus", productType: "Tabouret" };
  assert.equal(stockFor(rows, tonus, [{ name: "Couleur", value: "Orange" }]).length, 0);
  const panton = { vendor: "Vitra", title: "Chaise Panton", productType: "Chaise" };
  assert.equal(stockFor(rows, panton, [{ name: "Couleur", value: "Orange" }]).length, 0);
});

test("vignettes : chaque couleur d'un tapis prend la photo de sa variante", async () => {
  const { thumbsOf } = await import("../app/domain/sample-stock");
  const cdn = (n: string) => `https://cdn.shopify.com/s/files/${n}.jpg`;
  const got = thumbsOf(
    [
      {
        title: "Tapis Lucens 140 × 200 cm",
        productType: "Tapis",
        options: [{ name: "Couleur", values: ["Acier", "Ambre"] }],
        image: cdn("a"),
        variants: [
          { options: [{ name: "Couleur", value: "Acier" }], image: cdn("acier") },
          { options: [{ name: "Couleur", value: "Ambre" }], image: "https://ailleurs.example/ambre.jpg" },
        ],
      },
      {
        title: "Tapis Lucens 200 × 300 cm",
        productType: "Tapis",
        options: [{ name: "Couleur", values: ["Ambre"] }],
        image: cdn("ambre-fiche"),
        variants: [{ options: [{ name: "Couleur", value: "Ambre" }], image: "" }],
      },
      {
        title: "Tapis Autre 140 × 200 cm",
        productType: "Tapis",
        options: [{ name: "Couleur", values: ["Rose"] }],
        image: cdn("rose"),
        variants: [{ options: [{ name: "Couleur", value: "Rose" }], image: cdn("rose") }],
      },
    ],
    "Linie Design",
    "Lucens",
  );
  assert.equal(got.get("acier"), cdn("acier"));
  assert.equal(got.get("ambre"), cdn("ambre-fiche"), "photo hors Shopify écartée, photo de la fiche à une couleur");
  assert.equal(got.has("rose"), false, "autre modèle ignoré");
});

test("vignettes : un tissu Vitra prend la couleur de la fiche à une seule option", async () => {
  const { thumbsOf, thumbUrl } = await import("../app/domain/sample-stock");
  const cdn = (n: string) => `https://cdn.shopify.com/${n}.png`;
  const got = thumbsOf(
    [
      {
        title: "Chaise Eames Plastic avec coussin Hopsak coque Gris galet",
        productType: "Chaise",
        options: [{ name: "Couleur", values: ["Jaune"] }, { name: "Piètement", values: ["Chromé"] }],
        image: "",
        variants: [{ options: [{ name: "Couleur", value: "Jaune" }, { name: "Piètement", value: "Chromé" }], image: cdn("chaise") }],
      },
      {
        title: "Tabouret Visiona Hopsak",
        productType: "Tabouret",
        options: [{ name: "Couleur", values: ["Jaune"] }],
        image: "",
        variants: [{ options: [{ name: "Couleur", value: "Jaune" }], image: cdn("tabouret") }],
      },
    ],
    "Vitra",
    "Hopsak",
  );
  assert.equal(got.get("jaune"), cdn("tabouret"));
  assert.equal(thumbUrl({ vendor: "Linie Design", model: "", finish: "Noyer", kind: "finition" }), "");
  assert.equal(
    thumbUrl({ vendor: "Vitra", model: "", finish: "Noyer naturel", kind: "finition", group: "Placage bois" }),
    "/app/echantillons/vignette?marque=Vitra&modele=&finition=Noyer+naturel&groupe=Placage+bois",
  );
  assert.equal(
    thumbUrl({ vendor: "Vitra", model: "Hopsak", finish: "Jaune", kind: "carte" }),
    "/app/echantillons/vignette?marque=Vitra&modele=Hopsak&finition=Jaune",
  );
});

test("vignettes Vitra : la photo de l'échantillon dans la bibliothèque couleurs et matières", async () => {
  const { vitraSwatch, VITRA_IMAGE } = await import("../app/domain/vitra-materials");
  // Extrait de mikado.pro_vitra_materials (importateur, config/outil_pro/vitra_materials.yaml).
  const rows = [
    ["Volo", "08 gris vert", "909829/23057962"],
    ["Volo", "25 electric blue", "9395061/86747741"],
    ["Volo", "21 orange", "9395027/86747652"],
    ["Volo", "16 noir", "909810/23058163"],
    ["Hopsak", "62 rouge/marron marais", "441911/22999263"],
    ["Hopsak", "66 nero", "441902/22999222"],
    ["Cuir Premium F", "22 red stone", "579468/22562796"],
    ["Cuir Premium F", "72 neige", "3473258/22562917"],
    ["Métal", "03/12 aluminium poli/noir foncé finition epoxy (lisse)", "507156/22666154"],
    ["Placage bois", "31 noyer, naturel, laqué", "9478663/87139902"],
  ] as const;
  // « 08 gris vert », « 25 electric blue », « 66 nero », « 03/12 aluminium poli/noir foncé finition epoxy (lisse) ».
  for (const [model, finish, group] of [
    ["Volo", "Gris vert", ""],
    ["Volo", "Bleu électrique", ""],
    ["Hopsak", "Rouge / marron marais", ""],
    ["Hopsak", "Noir", ""],
    ["Cuir Premium F", "Rouge pierre", ""],
    ["", "Aluminium poli/noir foncé", "Piètement"],
    ["", "Noyer naturel", "Placage bois"],
    ["", "Neige", "Couleur cuir"],
  ])
    assert.match(vitraSwatch(rows, model, finish, group), VITRA_IMAGE, `${model || group} ${finish}`);
  assert.equal(vitraSwatch(rows, "Volo", "Rose bonbon"), "");
  assert.notEqual(vitraSwatch(rows, "Volo", "Orange"), vitraSwatch(rows, "Volo", "Noir"));
  assert.equal(vitraSwatch([], "Volo", "Gris vert"), "");
});

test("vignettes Fermob : la pastille du nuancier, métal et tissu de coussin", async () => {
  const { fermobSwatch, FERMOB_IMAGE } = await import("../app/domain/fermob-colours");
  // Extrait de mikado.pro_fermob_colours (importateur, config/outil_pro/fermob_colours.yaml).
  const colours = [
    ["Pesto", "metal/D3-pesto-carre-220x220px.jpg"],
    ["Citron givré", "metal/A6-citron-givre-carre-220x220px.jpg"],
    ["Pain d'épices", "metal/D2-pain-epices-carre-220x220px.jpg"],
    ["Rosalie", "metal/G6-rosalie-carre-220x220px.jpg"],
    ["Gris argile", "metal/A5-gris-argile-carre-220x220px.jpg"],
    ["Gris flanelle", "bellevie/Bellevie-Gris-flanelle-220x220px.jpg"],
  ] as const;
  for (const c of ["Pesto", "Citron givré", "Pain d'épices", "Rosalie", "Gris flanelle", "Stéréo Gris argile"])
    assert.match(fermobSwatch(colours, c), FERMOB_IMAGE, c);
  assert.equal(fermobSwatch(colours, "Poésie automnale"), "");
});

test("Kvadrat : collections et couleurs tirées des options des autres marques", () => {
  assert.deepEqual(kvadratOf("Hallingdal 65 200"), { model: "Hallingdal", finish: "0200" });
  assert.deepEqual(kvadratOf("Steelcut Trio 0105"), { model: "Steelcut Trio", finish: "0105" });
  assert.deepEqual(kvadratOf("Re-wool 0198"), { model: "Re-wool", finish: "0198" });
  assert.equal(kvadratOf("Tissu catégorie 3"), null);
  assert.equal(kvadratOf("Audo Bouclé 02"), null);
  const list = kvadratProposals([
    { title: "Chaise", productType: "Chaise", options: [{ name: "Finition", values: ["Noir chaud - Fiord 0571", "Noir chaud - Hallingdal 0126"] }] },
    { title: "Coussin", productType: "Coussin", options: [{ name: "Tissu", values: ["Remix 242", "Hallingdal 0126", "Cuir Scozia noir"] }] },
  ]);
  assert.deepEqual(list.map((p) => `${p.model} ${p.finish}`), ["Fiord 0571", "Hallingdal 0126", "Remix 0242"]);
  assert.ok(list.every((p) => p.kind === "carte"));
  const rows = [{ vendor: "Kvadrat", model: "Hallingdal", finish: "0126", kind: "carte" }];
  assert.equal(stockFor(rows, { vendor: "&Tradition", title: "Chaise", productType: "Chaise" }, [{ name: "Finition", value: "Noir chaud - Hallingdal 0126" }]).length, 1);
  assert.equal(stockFor(rows, { vendor: "&Tradition", title: "Chaise", productType: "Chaise" }, [{ name: "Finition", value: "Noir chaud - Hallingdal 0220" }]).length, 0);
});

test("HAY : la liste vient de la feuille d'échantillons, avec ses pastilles", async () => {
  const { hayProposals, haySwatch } = await import("../app/domain/hay-samples");
  // Extrait de mikado.pro_hay_samples (importateur, config/outil_pro/hay_samples.yaml).
  const samples = [
    ["AB732-A586", "Hêtre", "Black", 1],
    ["AC420-D301", "Polypropylène 100 % recyclé", "Azure blue", 1],
    ["AB731-B337", "Frêne", "Steel blue"],
    ["AC140-C465", "Cartes de tissu", "Hallingdal (Kvadrat)"],
  ] as const;
  const list = hayProposals(samples);
  assert.equal(list.length, samples.length);
  assert.ok(list.some((p) => p.group === "Hêtre" && p.finish === "Black" && p.kind === "finition"));
  assert.ok(list.some((p) => p.group === "Cartes de tissu" && p.finish === "Hallingdal (Kvadrat)" && p.kind === "carte"));
  assert.equal(haySwatch(samples, "Polypropylène 100 % recyclé", "Azure blue"), "/echantillons/hay/AC420-D301.jpg");
  assert.equal(haySwatch(samples, "Frêne", "Steel blue"), "");
  assert.equal(
    thumbUrl({ vendor: "HAY", model: "Hêtre", finish: "Black" }),
    "/app/echantillons/vignette?marque=HAY&modele=H%C3%AAtre&finition=Black",
  );
  assert.equal(thumbUrl({ vendor: "HAY", model: "", finish: "Black" }), "");
  // Chaque pastille de l'outil pro porte un code HAY.
  const fs = await import("node:fs");
  for (const f of fs.readdirSync("public/echantillons/hay")) assert.match(f, /^[A-Z]{2}\d{3}-[A-Z0-9]{4}\.jpg$/, f);
});

test("familles de matière : tissus, bois, métal, autres", async () => {
  const { materialFamily, byFamily } = await import("../app/domain/sample-stock");
  assert.equal(materialFamily({ group: "Hallingdal", model: "Hallingdal", kind: "carte" }), "Tissus");
  assert.equal(materialFamily({ group: "Hêtre", model: "Hêtre", kind: "finition" }), "Bois");
  assert.equal(materialFamily({ group: "Métal laqué mat", model: "Métal laqué mat", kind: "finition" }), "Métal");
  assert.equal(materialFamily({ group: "Échantillons de tapis", model: "", kind: "morceau" }), "Tapis");
  assert.equal(materialFamily({ group: "Céramique", model: "", kind: "finition" }), "Autres");
  const f = byFamily([
    { group: "Hêtre", model: "", kind: "finition" },
    { group: "Remix", model: "Remix", kind: "carte" },
    { group: "Chêne", model: "", kind: "finition" },
  ]);
  assert.deepEqual(f.map((x) => [x.family, x.count, x.groups.length]), [["Tissus", 1, 1], ["Bois", 2, 2]]);
});

test("échantillons : la recherche des produits liés à un échantillon", () => {
  // Kvadrat : la collection et le numéro, sur les fiches de toutes les marques.
  assert.equal(productsQuery({ vendor: "Kvadrat", model: "Hallingdal", finish: "0130" }), "Hallingdal 0130");
  assert.equal(productsQuery({ vendor: "Kvadrat", model: "Re-wool", finish: "0218" }), "Re wool 0218");
  // Ailleurs : marque, modèle et finition, ponctuation retirée.
  assert.equal(productsQuery({ vendor: "Vitra", model: "", finish: "Aluminium poli/noir foncé" }), "Vitra Aluminium poli noir foncé");
  assert.equal(productsQuery({ vendor: "Vitra", model: "Hopsak", finish: "Gris vert" }), "Vitra Hopsak Gris vert");
  // Échantillon d'un modèle sans couleur : le modèle seul.
  assert.equal(productsQuery({ vendor: "Linie Design", model: "Agner", finish: "—" }), "Linie Design Agner");
  assert.equal(productsQuery({ vendor: "&Tradition", model: "", finish: "Chêne huilé" }), "Tradition Chêne huilé");
  assert.equal(
    productsHref({ vendor: "Kvadrat", model: "Hallingdal", finish: "0130" }),
    "/app/catalogue?q=Hallingdal+0130",
  );
});

test("magasin : marques du catalogue plus Kvadrat et HAY, prioritaires d'abord", async () => {
  const { stockVendors } = await import("../app/domain/sample-stock");
  assert.deepEqual(stockVendors(["Zanotta", "Vitra", "Artek", "hay"]), [
    "Vitra",
    "Kvadrat",
    "hay",
    "Artek",
    "Zanotta",
  ]);
});

test("magasin : propositions marquées au magasin, ajouts à la main à part", async () => {
  const { mergeStock, stockKey } = await import("../app/domain/sample-stock");
  const row = (id: number, model: string, finish: string) => ({
    id,
    key: stockKey(model, finish),
    model,
    finish,
    kind: "carte",
    reference: `R${id}`,
    note: "",
  });
  const { list, manual } = mergeStock(
    [
      { model: "Eames", finish: "Noyer" },
      { model: "Eames", finish: "Chêne" },
    ],
    [row(1, "eames", "noyer"), row(2, "Panton", "Rouge")],
  );
  assert.deepEqual(
    list.map((p) => [p.finish, p.held, p.reference]),
    [
      ["Noyer", true, "R1"],
      ["Chêne", false, ""],
    ],
  );
  assert.deepEqual(manual.map((m) => m.model), ["Panton"]);
});
