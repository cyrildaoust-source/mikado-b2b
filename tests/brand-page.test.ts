import test from "node:test";
import assert from "node:assert/strict";
import { brandLibraries, brandPage, parseCatalogues, readBrandForm } from "../app/domain/brand-page";
import { BRAND_LIBRARIES } from "../app/domain/models3d";

const form = (v: Record<string, string | string[]>) => ({
  get: (n: string) => String((Array.isArray(v[n]) ? v[n][0] : v[n]) ?? ""),
  // SAFETY: les valeurs du formulaire de test sont des chaînes ou des listes de chaînes.
  getAll: (n: string) => (Array.isArray(v[n]) ? (v[n] as string[]) : v[n] ? [v[n] as string] : []),
});

test("valeurs relevées par défaut, sans réglage", () => {
  // Délai habituel publié par l'importateur (mikado.pro_lead_times).
  const b = brandPage("Muuto", undefined, "5-7 jours ouvrés");
  assert.equal(b.leadTime, "5-7 jours ouvrés");
  assert.equal(b.mediabox, "https://download.muuto.com/digitalshowroom/");
  assert.equal(b.library?.url, BRAND_LIBRARIES.get("Muuto")?.url);
  assert.equal(b.productFiles, false);
  assert.equal(brandPage("Carl Hansen & Søn").productFiles, true);
  assert.deepEqual(brandPage("Marque inconnue").leadTime, "");
});

test("chaîne vide : Cyril retire la valeur par défaut", () => {
  const b = brandPage("Muuto", { vendor: "Muuto", visible: true, leadTime: "", mediabox: "", library3d: "" }, "5-7 jours ouvrés");
  assert.equal(b.leadTime, "");
  assert.equal(b.mediabox, "");
  assert.equal(b.library, null);
  assert.equal(brandLibraries([{ vendor: "Muuto", visible: true, library3d: "" }]).get("Muuto"), undefined);
});

test("catalogues : https seulement, doublons retirés", () => {
  assert.deepEqual(
    parseCatalogues(
      JSON.stringify([
        { label: " Collection  2026 ", url: "https://brand.example/c.pdf" },
        { label: "Bis", url: "https://brand.example/c.pdf" },
        { label: "Faux", url: "javascript:alert(1)" },
        { url: "https://brand.example/b" },
      ]),
    ),
    [
      { label: "Collection 2026", url: "https://brand.example/c.pdf" },
      { label: "Catalogue", url: "https://brand.example/b" },
    ],
  );
  assert.deepEqual(parseCatalogues("pas du json"), []);
});

test("formulaire : valeur identique au défaut gardée à null, lien http refusé", () => {
  const lib = BRAND_LIBRARIES.get("Muuto");
  assert.ok(lib);
  const ok = readBrandForm(
    "Muuto",
    // SAFETY: le formulaire de test renvoie ses deux lecteurs dans l'ordre get, getAll.
    ...Object.values(
      form({
        leadTime: "5-7 jours ouvrés",
        mediabox: "https://download.muuto.com/digitalshowroom/",
        library3d: lib.url,
        library3dAccess: lib.access,
        library3dFormats: lib.formats.join(", "),
        catalogueLabel: ["Collection", ""],
        catalogueUrl: ["https://muuto.example/cat.pdf", ""],
      }),
    ) as [(n: string) => string, (n: string) => string[]],
    "5-7 jours ouvrés",
  );
  assert.ok("data" in ok);
  assert.equal(ok.data.leadTime, null);
  assert.equal(ok.data.mediabox, null);
  assert.equal(ok.data.library3d, null);
  assert.equal(ok.data.catalogues, JSON.stringify([{ url: "https://muuto.example/cat.pdf", label: "Collection" }]));
  const bad = readBrandForm(
    "Muuto",
    // SAFETY: le formulaire de test renvoie ses deux lecteurs dans l'ordre get, getAll.
    ...(Object.values(form({ mediabox: "http://x.example" })) as [(n: string) => string, (n: string) => string[]]),
  );
  assert.ok("error" in bad);
});

test("bibliothèque de Cyril pour une marque sans relevé", () => {
  const libs = brandLibraries([
    { vendor: "Kvadrat", visible: true, library3d: "https://k.example/3d", library3dAccess: "free_account", library3dFormats: "dwg, skp" },
  ]);
  assert.deepEqual(libs.get("Kvadrat"), { url: "https://k.example/3d", access: "free_account", formats: ["DWG", "SKP"] });
});
