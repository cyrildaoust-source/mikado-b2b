import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogQuery,
  isVisible,
  netPrice,
  visibilityQuery,
  demoProducts,
  demoThumbnail,
} from "../app/services/catalog.server";
import { loader as illustration } from "../app/routes/demo.illustrations.$file";
import { addLineToState } from "../app/services/catalog-quote.server";
import {
  hashPassword,
  weakHash,
  passwordProblem,
  safeNext,
  verifyPassword,
} from "../app/services/auth.server";
import { emptyQuote, lineSchema, selectedLines } from "../app/domain/quote";
import { sized, widths } from "../app/components/catalog/image";

test("les vignettes partagées restituent le SVG d’origine et restent limitées à la démo", async (t) => {
  const mode = process.env.APP_DEMO_MODE;
  t.after(() => {
    if (mode === undefined) delete process.env.APP_DEMO_MODE;
    else process.env.APP_DEMO_MODE = mode;
  });
  const image = demoProducts[0].image;
  const path = demoThumbnail(image);
  const get = (url: string) => illustration({ request: new Request(url, { method: "GET" }) });
  const url = new URL(path, "http://localhost").href;
  process.env.APP_DEMO_MODE = "false";
  assert.throws(() => get(url), { status: 404 });
  process.env.APP_DEMO_MODE = "true";
  assert.throws(() => get(url + ".inconnu"), { status: 404 });
  const response = get(url);
  assert.match(response.headers.get("content-type") ?? "", /^image\/svg\+xml/);
  assert.match(response.headers.get("cache-control") ?? "", /immutable/);
  assert.equal(await response.text(), decodeURIComponent(image.slice(image.indexOf(",") + 1)));
});

test("sans réglage, les fiches actives et en brouillon sont visibles, jamais les archivées", () => {
  assert.equal(visibilityQuery([]), "(((status:active OR status:draft)))");
  assert.equal(isVisible({ vendor: "HAY", status: "ACTIVE" }, []), true);
  assert.equal(isVisible({ vendor: "HAY", status: "DRAFT" }, []), true);
  assert.equal(isVisible({ vendor: "HAY", status: "ARCHIVED" }, []), false);
});

test("une marque masquée disparaît entièrement", () => {
  const rules = [
    { vendor: "IHR", visible: false },
    { vendor: "Knoll", visible: true },
    { vendor: 'Carl Hansen & "Søn"', visible: false },
  ];
  assert.equal(
    visibilityQuery(rules),
    '(((status:active OR status:draft) AND -vendor:"IHR" AND -vendor:"Carl Hansen & \\"Søn\\""))',
  );
  assert.equal(isVisible({ vendor: "IHR", status: "ACTIVE" }, rules), false);
  assert.equal(isVisible({ vendor: "IHR", status: "DRAFT" }, rules), false);
  assert.equal(isVisible({ vendor: "Knoll", status: "DRAFT" }, rules), true);
  assert.equal(isVisible({ vendor: "Knoll", status: "ARCHIVED" }, rules), false);
});

test("le catalogue par variante filtre sur le statut du produit", () => {
  assert.equal(
    visibilityQuery([{ vendor: "IHR", visible: false }], "product_status"),
    '(((product_status:active OR product_status:draft) AND -vendor:"IHR"))',
  );
});

test("les filtres s'ajoutent à la visibilité sans pouvoir l'élargir", () => {
  const q = catalogQuery([], {
    vendors: ["Vitra", "Hay"],
    type: "Chaises",
    q: "eames OR status:archived",
  });
  assert.ok(q.startsWith("(((status:active OR status:draft))) AND "));
  assert.match(q, /\(vendor:"Vitra" OR vendor:"Hay"\)/);
  assert.match(q, /product_type:"Chaises"/);
  assert.doesNotMatch(q, /status:archived/);
});

test("plusieurs familles se combinent en OU", () => {
  const q = catalogQuery([], { types: ["Chaises", "Tables"] });
  assert.match(q, /\(product_type:"Chaises" OR product_type:"Tables"\)/);
});

test("prix public HTVA depuis un catalogue TVAC", () => {
  assert.equal(netPrice("121.00", true), 10000);
  assert.equal(netPrice("100.00", false), 10000);
});

test("ajouter une finition crée une ligne retenue, sans toucher aux autres", () => {
  const line = lineSchema.parse({
    id: "x",
    name: "Chaise",
    qty: 1,
    price: 20000,
    discount: 0,
    vatRate: 21,
  });
  const once = addLineToState(emptyQuote(), line, 4);
  const twice = addLineToState(once, line, 1);
  assert.equal(twice.groups.length, 2);
  assert.notEqual(twice.groups[0].items[0].id, twice.groups[1].items[0].id);
  assert.equal(twice.groups[0].sectionId, twice.groups[1].sectionId);
  assert.deepEqual(
    selectedLines(twice).map((l) => l.qty),
    [4, 1],
  );
});

test("la démonstration a des brouillons pour tester le réglage des marques", () => {
  assert.ok(demoProducts.some((p) => p.status === "DRAFT"));
  assert.equal(new Set(demoProducts.map((p) => p.numericId)).size, demoProducts.length);
});

test("mot de passe haché et vérifié", async () => {
  const stored = await hashPassword("un-mot-de-passe-long");
  assert.match(stored, /^scrypt17\$/);
  assert.equal(await verifyPassword("un-mot-de-passe-long", stored), true);
  assert.equal(await verifyPassword("autre-mot-de-passe", stored), false);
  assert.equal(await verifyPassword("x", null), false);
  assert.equal(await verifyPassword("x", "bcrypt$a$b"), false);
  assert.equal(await verifyPassword("x", "constructor$a$b"), false);
  const { scryptSync, randomBytes } = await import("node:crypto");
  const salt = randomBytes(16);
  const old = `scrypt$${salt.toString("base64")}$${scryptSync("un-mot-de-passe-long", salt, 64).toString("base64")}`;
  assert.equal(await verifyPassword("un-mot-de-passe-long", old), true);
  assert.equal(weakHash(old), true);
  assert.equal(weakHash(stored), false);
  assert.ok(passwordProblem("court"));
  assert.equal(passwordProblem("assez-long-ici"), null);
});

test("la redirection après connexion reste dans l'outil", () => {
  assert.equal(safeNext("/app/quotes/3"), "/app/quotes/3");
  assert.equal(safeNext("/app"), "/app");
  assert.equal(safeNext("//evil.example/app"), "/app");
  assert.equal(safeNext("https://evil.example"), "/app");
  assert.equal(safeNext("/application"), "/app");
});

test("les photos Shopify sont demandées à la bonne taille", () => {
  assert.equal(
    sized("https://cdn.shopify.com/s/files/a.jpg?v=1", 600),
    "https://cdn.shopify.com/s/files/a.jpg?v=1&width=600",
  );
  assert.equal(sized("data:image/svg+xml,abc", 600), "data:image/svg+xml,abc");
  assert.equal(sized("https://example.com/a.jpg", 600), "https://example.com/a.jpg");
  assert.equal(
    widths("https://cdn.shopify.com/s/files/a.jpg", [300, 600]),
    "https://cdn.shopify.com/s/files/a.jpg?width=300 300w, https://cdn.shopify.com/s/files/a.jpg?width=600 600w",
  );
  assert.equal(widths("data:image/svg+xml,abc", [300, 600]), undefined);
  assert.equal(widths("https://example.com/a.jpg", [300, 600]), undefined);
  const photo = "https://cdn.shopify.com/s/files/a.jpg?v=2&width=800&crop=center";
  assert.equal(widths(photo, [240, 400, 180]), [240, 400, 180].map((w) =>
    `https://cdn.shopify.com/s/files/a.jpg?v=2&width=${w}&crop=center ${w}w`,
  ).join(", "));
});

test("une référence cherchée exactement présélectionne sa finition", async () => {
  const { searchedVariant } = await import("../app/services/catalog.server");
  const vs = [
    { id: "a", sku: "HKL-1" },
    { id: "b", sku: "HKL-2" },
  ];
  assert.deepEqual(searchedVariant(vs, " hkl-2 "), { variant: vs[1], exact: true });
  assert.deepEqual(searchedVariant(vs, "HKL"), { variant: vs[0], exact: false });
  assert.deepEqual(searchedVariant(vs, ""), { variant: vs[0], exact: false });
});
