// Relecture du tour 3 (15/12/2026) : une erreur renvoyée par le serveur est
// une clé française ; l'écran la passe à t() pour le néerlandais et l'anglais.
// Relecture du tour 4 : la clé doit aussi exister dans nl.ts et en.ts, et une
// panne du navigateur (réseau, JSON illisible) ne montre jamais son texte anglais.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { nl } from "../app/i18n/nl";
import { en } from "../app/i18n/en";
import { KeyedError } from "../app/lib/keyed-error";
import { NETWORK_MESSAGE, shownError } from "../app/lib/browser-error";
import { publicError } from "../app/services/errors.server";
import { translate } from "../app/i18n/core";

// Ce que seule l'équipe Mikado Deco lit, en français. Clé : un fichier, ou
// « fichier#fonction » pour une fonction de premier niveau.
const EQUIPE = new Map([
  ["app/routes/app.a-facturer.tsx", "facturation, réservée à l'équipe"],
  ["app/routes/app.matieres.tsx", "bibliothèque de matières, réservée à l'équipe"],
  ["app/routes/app.matieres_.api.tsx", "bibliothèque de matières, réservée à l'équipe"],
  ["app/services/library.server.ts", "ajout et import de matières, réservés à l'équipe"],
  ["app/routes/internal.bibliotheque.ts", "import des coloris par jeton interne"],
  ["app/routes/app.echantillons_.magasin.tsx", "préparation des échantillons en boutique"],
  ["app/routes/app.utilisateurs.tsx", "gestion des accès, réservée à l'équipe"],
  ["app/routes/app.activite_.$id.tsx", "journal d'activité, réservé à l'équipe"],
  ["app/routes/app.suivi.tsx", "suivi des commandes, coché par l'équipe"],
  ["app/components/orders/TeamOrderControls.tsx", "contrôles de commande de l'équipe"],
  ["app/routes/app.parrainage.tsx#AdminView", "vue de l'équipe du parrainage"],
  ["app/routes/app.parrainage.tsx#action", "gestes de l'équipe sur le parrainage (requireAdmin)"],
  ["app/routes/app.marques.tsx#action", "réglage des marques, réservé à l'équipe (requireAdmin)"],
  ["app/services/kvadrat.server.ts", "import des coloris Kvadrat par l'équipe"],
  // Les écrans de l'architecte disent « Il manque encore … » avant d'y arriver ;
  // seule la commande Shopify de l'équipe (convertQuote) laisse passer ce refus.
  // app/domain (relecture du tour 7) : refus lus seulement par l'équipe, ou
  // invariants du code qui ne doivent jamais atteindre l'écran.
  ["app/domain/accounting-csv.ts", "import du journal comptable, réservé à l'équipe"],
  ["app/domain/zip.ts", "import des archives de la bibliothèque de matières"],
  ["app/domain/billing.ts#billingMilestones", "facturation, réservée à l'équipe"],
  ["app/domain/brand-page.ts#readBrandForm", "fiche marque modifiée par l'équipe"],
  ["app/domain/delivery-issue.ts#readIssueUpdate", "suivi d'un signalement par l'équipe"],
  ["app/domain/requests.ts#readAnswer", "réponse de l'équipe à une demande"],
  ["app/domain/quote.ts#assertPriced", "commande Shopify, réservée à l'équipe"],
  ["app/domain/quote.ts#fromGross", "invariant du code : prix source toujours présent"],
  ["app/domain/quote.ts#cents", "invariant du code : montant déjà validé par le schéma"],
  ["app/domain/acceptance-pdf.ts#drawAcceptedLines", "invariant du code : pdf-lib chargé"],
  ["app/services/seller.server.ts#documentSeller", "commande Shopify, réservée à l'équipe"],
  ["app/services/accounting.server.ts", "import des factures, réservé à l'équipe"],
  ["app/services/purge.server.ts", "purge lancée par l'équipe"],
  ["app/services/access-admin.server.ts", "écran Accès, réservé à l'équipe"],
  ["app/services/orders.server.ts#setDelivered", "suivi des commandes, réservé à l'équipe"],
  ["app/services/orders.server.ts#setSchedule", "suivi des commandes, réservé à l'équipe"],
  ["app/services/referral.server.ts#inviteFromRequest", "parrainage, géré par l'équipe"],
  ["app/services/referral.server.ts#dismissRequest", "parrainage, géré par l'équipe"],
  ["app/services/referral.server.ts#setReferrer", "parrainage, géré par l'équipe"],
  ["app/services/referral.server.ts#createStatements", "relevés de parrainage, réservés à l'équipe"],
  ["app/services/referral.server.ts#payOutCredit", "versement du crédit, réservé à l'équipe"],
  ["app/services/referral.server.ts#reserveCredit", "facturation, réservée à l'équipe"],
  ["app/services/referral.server.ts#releaseCredit", "facturation, réservée à l'équipe"],
  ["app/services/decision.server.ts#cancelSignedDecision", "annulation d'une commande, à facturer"],
  ["app/services/decision.server.ts#markInvoiced", "facturation, réservée à l'équipe"],
  ["app/services/decision.server.ts#markPaid", "facturation, réservée à l'équipe"],
  ["app/services/decision.server.ts#addCredit", "facturation, réservée à l'équipe"],
  ["app/services/conversion.server.ts#previewConversion", "commande Shopify, réservée à l'équipe"],
  ["app/services/conversion.server.ts#convertQuote", "commande Shopify, réservée à l'équipe"],
  ["app/services/conversion.server.ts#reconcile", "commande Shopify, réservée à l'équipe"],
  ["app/services/conversion.server.ts#verifyAndComplete", "commande Shopify, réservée à l'équipe"],
  ["app/services/conversion.server.ts#orderFromDecision", "commande Shopify, réservée à l'équipe"],
  ["app/services/shopify-api.server.ts#createDraft", "commande Shopify, réservée à l'équipe"],
  ["app/services/shopify-api.server.ts#verifyCreatedDraft", "commande Shopify, réservée à l'équipe"],
  ["app/services/supplier-orders.server.ts", "bons de commande fournisseurs, lus par l'équipe"],
  // Décisions de Cyril (07/12 et 11/12/2026) : le code du showroom reste tel quel.
  ["app/routes/app.showroom.tsx", "showroom, laissé tel quel"],
  ["app/services/showroom.server.ts", "showroom, laissé tel quel"],
  // Développement et configuration : jamais montrés en production.
  ["app/services/admin-client.server.ts", "configuration Shopify manquante"],
  ["app/services/auth.server.ts#secret", "configuration du serveur"],
  ["app/services/context.server.ts", "garde du mode de démonstration"],
  ["app/services/pseudonym.server.ts", "configuration du serveur"],
  ["app/services/browser.server.ts", "rendu PDF, repris par un message traduit"],
]);

function* files(dir: string, ext = /\.tsx$/): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p, ext);
    else if (ext.test(e.name)) yield p;
  }
}

/** Fonction de premier niveau qui contient la position `at`. */
function owner(text: string, at: number) {
  const before = text.slice(0, at);
  const all = [
    ...before.matchAll(/^(?:export )?(?:default )?(?:async )?(?:function\*? |const )([\w$]+)/gm),
  ];
  return all.at(-1)?.[1] ?? "";
}

const exempt = (f: string, text: string, at: number) =>
  EQUIPE.has(f) || EQUIPE.has(`${f}#${owner(text, at)}`);

const lineOf = (text: string, at: number) => text.slice(0, at).split("\n").length;

const BRUT = /\{\s*[\w$]+(?:\??\.[\w$]+)*\??\.error\s*\}/g;
// `{error}` affiché tel quel : permis seulement si la variable est déjà traduite.
const NU = /\{\s*(error|err|erreur)\s*\}/g;

test("erreurs du serveur : traduites à l'écran", () => {
  const found: string[] = [];
  for (const f of files("app")) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(BRUT))
      if (!exempt(f, text, m.index)) found.push(`${f}:${lineOf(text, m.index)} ${m[0]}`);
    for (const m of text.matchAll(NU)) {
      if (exempt(f, text, m.index)) continue;
      // Déjà traduite à sa déclaration : `const error = … t(…) …`.
      if (new RegExp(`\\b(?:const|let) ${m[1]} = [^;\\n]*\\btt?\\(`).test(text)) continue;
      // Seul un enfant JSX (`>{error}`) est un affichage.
      if (!/>\s*$/.test(text.slice(0, m.index))) continue;
      found.push(`${f}:${lineOf(text, m.index)} ${m[0]}`);
    }
  }
  assert.deepEqual(found, [], "Écrire {t(x.error)} : la clé doit exister dans nl.ts et en.ts.");
});

test("erreurs du serveur : le motif reconnaît les formes brutes", () => {
  const brut = (s: string) => [...s.matchAll(BRUT)].length > 0;
  assert.ok(brut("<p>{result.error}</p>"));
  assert.ok(brut("<p>{f.data.error}</p>"));
  assert.ok(brut("<p>{f.data?.error}</p>"));
  assert.ok(!brut("<p>{t(f.data.error)}</p>"));
  assert.ok(!brut("{f.data?.error && (<p>…</p>)}"));
  const nu = (s: string) => [...s.matchAll(NU)].length > 0;
  assert.ok(nu("<p>{error}</p>"));
  assert.ok(!nu("<p>{t(error)}</p>"));
  const nuJsx = (s: string) => [...s.matchAll(NU)].some((m) => />\s*$/.test(s.slice(0, m.index)));
  assert.ok(nuJsx("<p>\n  {error}\n</p>"));
  assert.ok(!nuJsx("function Page({ error }: Props)"));
});

/** Gabarit avec variables : l'écran ne trouve pas sa clé (relecture du tour 5). */
const GABARIT = "gabarit `${…}` : écrire une KeyedError(clé, variables)";

/**
 * Classes d'erreur de app/ (relecture du tour 6, 15/12/2026) : nom → parent et
 * fichier. Une sous-classe de KeyedError lève son texte comme une clé.
 */
function errorClasses() {
  const found = new Map<string, { parent: string; file: string }>();
  for (const f of files("app", /\.tsx?$/))
    for (const m of readFileSync(f, "utf8").matchAll(/\bclass ([\w$]+) extends ([\w$]+)/g))
      found.set(m[1], { parent: m[2], file: f });
  const chain = (name: string): string[] => {
    const c = found.get(name);
    return c ? [name, ...chain(c.parent)] : [name];
  };
  return { found, chain };
}

const CLASSES = errorClasses();
const isError = (name: string) => CLASSES.chain(name).includes("Error");
const isKeyed = (name: string) => CLASSES.chain(name).includes("KeyedError");

/** Classes qui gardent un texte libre : refus lus par l'équipe seulement. */
const CLASSES_EQUIPE = new Map([
  ["DeliveryRefused", "livraison cochée par l'équipe (app.suivi)"],
  ["ReferralRefused", "gestes de l'équipe sur le parrainage (app.parrainage)"],
]);

/** Ce qui lève un texte : Error, KeyedError et ses sous-classes, et leur super(). */
const THROWERS = ["Error", "KeyedError", "super", ...[...CLASSES.found.keys()].filter(isKeyed)];

/** Chaînes de premier niveau du premier argument, à partir de `i` (alternatives comprises). */
function literals(text: string, i: number): string[] {
  const out: string[] = [];
  let depth = 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      const raw = text.slice(i + 1, j);
      // Une chaîne comparée (`x === "failed"`) n'est pas un texte.
      const compared =
        /[=!]=\s*$/.test(text.slice(0, i)) || /^\s*(?:[=!]==?|in\b)/.test(text.slice(j + 1));
      if (depth === 0 && !compared)
        out.push(c === '"' ? JSON.parse(`"${raw}"`) : c === "`" && raw.includes("${") ? GABARIT : raw);
      i = j;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if ((c === "," || c === ";") && depth === 0) break;
  }
  return out;
}

/**
 * Textes d'erreur et de confirmation du serveur : premier argument d'un
 * lanceur (THROWERS), et la valeur de `error:` ou `ok:`. Un gabarit à
 * variables sort en GABARIT.
 */
function serverTexts(text: string, throwers = THROWERS): { key: string; at: number }[] {
  const out: { key: string; at: number }[] = [];
  const re = new RegExp(`\\b(?:${throwers.join("|")})\\(|\\b(?:error|ok)\\s*:\\s*`, "g");
  for (const m of text.matchAll(re))
    for (const key of literals(text, m.index + m[0].length)) out.push({ key, at: m.index });
  return out.filter((x) => /[A-Za-zÀ-ÿ]/.test(x.key));
}

test("erreurs du serveur : chaque texte a sa clé en néerlandais et en anglais", () => {
  const missing: string[] = [];
  for (const dir of ["app/services", "app/routes", "app/domain"])
    for (const f of files(dir, /\.tsx?$/)) {
      const text = readFileSync(f, "utf8");
      for (const { key, at } of serverTexts(text)) {
        if (exempt(f, text, at) || (key in nl && key in en)) continue;
        missing.push(`${f}:${lineOf(text, at)} ${key}`);
      }
    }
  assert.deepEqual(missing, [], "Ajouter la clé dans nl.ts et en.ts, ou justifier l'exception ci-dessus.");
});

test("erreurs du serveur : le relevé voit les formes courantes", () => {
  const keys = (s: string) => serverTexts(s).map((x) => x.key);
  assert.deepEqual(keys(`throw new Error("A.")`), ["A."]);
  assert.deepEqual(keys(`return { error: "B.", field: "name" }`), ["B."]);
  assert.deepEqual(keys(`return { ok: done ? "C." : "D." }`), ["C.", "D."]);
  assert.deepEqual(keys(`return { error: publicMessage(e, "devis") }`), []);
  assert.deepEqual(keys("return { ok: `${n} photos` }"), [GABARIT]);
  assert.deepEqual(keys("throw Error(`${n} pages au plus.`)"), [GABARIT]);
  assert.deepEqual(keys("throw new KeyedError(\"{n} pages au plus.\", { n })"), ["{n} pages au plus."]);
  assert.deepEqual(keys("throw Error(`Sans variable.`)"), ["Sans variable."]);
  assert.deepEqual(keys(`return { ok: s === "failed" ? "E." : "F." }`), ["E.", "F."]);
  const sub = (s: string) => serverTexts(s, [...THROWERS, "Refus"]).map((x) => x.key);
  assert.deepEqual(sub(`throw new Refus("G.")`), ["G."]);
  assert.deepEqual(sub(`super(write ? "H." : "I.")`), ["H.", "I."]);
  assert.deepEqual(sub("throw new Refus(`Prix introuvable pour ${names}.`)"), [GABARIT]);
});

test("erreurs du serveur : toute classe d'erreur hérite de KeyedError", () => {
  const plain = [...CLASSES.found]
    .filter(([name]) => isError(name) && !isKeyed(name) && name !== "KeyedError")
    .filter(([name, c]) => !CLASSES_EQUIPE.has(name) && !EQUIPE.has(c.file))
    .map(([name, c]) => `${c.file} ${name}`);
  assert.deepEqual(plain, [], "Écrire `extends KeyedError` : son texte est une clé, ses variables vont à l'écran.");
  for (const name of CLASSES_EQUIPE.keys()) assert.ok(CLASSES.found.has(name), name);
});

/**
 * Partie navigateur d'un fichier de route : composants (nom en majuscule) et
 * hooks (`useX`). loader, action et leurs aides tournent sur le serveur : leurs
 * messages passent par publicMessage() et le relevé des textes du serveur.
 */
const browserPart = (name: string) => /^(?:[A-Z]|use[A-Z])/.test(name);

test("erreurs du navigateur : jamais le texte anglais d'une panne", () => {
  const found: string[] = [];
  for (const dir of ["app/components", "app/routes"])
    for (const f of files(dir)) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\b(?:e|err|error)\.message\b/g))
        if (dir === "app/components" || browserPart(owner(text, m.index)))
          found.push(`${f}:${lineOf(text, m.index)}`);
    }
  assert.deepEqual(found, [], "Passer par shownError() de app/lib/browser-error.ts.");
});

test("erreurs du navigateur : la partie navigateur d'une route se reconnaît", () => {
  assert.ok(browserPart("Carnet") && browserPart("useAutosave"));
  assert.ok(!browserPart("action") && !browserPart("loader") && !browserPart("user"));
  const route = "export async function action() {\n  x;\n}\nexport default function Page() {\n  y;\n}";
  assert.equal(owner(route, route.indexOf("x;")), "action");
  assert.equal(owner(route, route.indexOf("y;")), "Page");
});

/**
 * Textes d'erreur posés dans le navigateur : `Error("…")`, `KeyedError("…")`,
 * `setNotice("…")`, `setError("…")`, le repli de `shownError(…, "…")` et le
 * `text: "…"` d'un message `{ text, vars }`.
 */
function browserTexts(text: string): { key: string; at: number }[] {
  const out: { key: string; at: number }[] = [];
  const re =
    /\b(?:(?:Keyed)?Error|setNotice|setError|shownError\([^,()]*,|text:)\(?\s*(?:"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/g;
  for (const m of text.matchAll(re))
    out.push({
      key: m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2].includes("${") ? GABARIT : m[2],
      at: m.index,
    });
  return out.filter((x) => /[A-Za-zÀ-ÿ]/.test(x.key));
}

test("erreurs du navigateur : chaque texte a sa clé en néerlandais et en anglais", () => {
  const missing: string[] = [];
  for (const dir of ["app/components", "app/routes", "app/lib"])
    for (const f of files(dir, /\.tsx?$/)) {
      const text = readFileSync(f, "utf8");
      for (const { key, at } of browserTexts(text)) {
        if (dir === "app/routes" && !browserPart(owner(text, at))) continue;
        if (exempt(f, text, at) || (key in nl && key in en)) continue;
        missing.push(`${f}:${lineOf(text, at)} ${key}`);
      }
    }
  assert.deepEqual(missing, [], "Ajouter la clé dans nl.ts et en.ts ; une variable passe par KeyedError.");
});

test("erreurs du navigateur : le relevé voit les formes courantes", () => {
  const keys = (s: string) => browserTexts(s).map((x) => x.key);
  assert.deepEqual(keys(`throw Error("A.")`), ["A."]);
  assert.deepEqual(keys(`setNotice("B.")`), ["B."]);
  assert.deepEqual(keys(`setError("C.")`), ["C."]);
  assert.deepEqual(keys(`setNotice(shownError(e, "D."))`), ["D."]);
  assert.deepEqual(keys("throw Error(`« ${f.name} » dépasse 4 Mo.`)"), [GABARIT]);
  assert.deepEqual(keys(`throw new KeyedError("« {name} » dépasse 4 Mo.", { name })`), ["« {name} » dépasse 4 Mo."]);
  assert.deepEqual(keys(`setError("")`), []);
  assert.deepEqual(keys(`setNotice({ text: "E {n}.", vars: { n } })`), ["E {n}."]);
});

/**
 * Refus du serveur relancé dans le navigateur (relecture du tour 6) : une
 * seule convention, `KeyedError(data.error, data.vars)`, que shownError lit.
 * Un `Error(variable)` perdrait les variables, ou montrerait un texte anglais
 * (`r.statusText`).
 */
const RELANCE = /\bError\(\s*(?![\s)"'`])/g;

test("erreurs du navigateur : un refus du serveur se relance en KeyedError", () => {
  const found: string[] = [];
  for (const dir of ["app/components", "app/routes", "app/lib"])
    for (const f of files(dir, /\.tsx?$/))
    {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(RELANCE)) {
        if (dir === "app/routes" && !browserPart(owner(text, m.index))) continue;
        if (!exempt(f, text, m.index)) found.push(`${f}:${lineOf(text, m.index)}`);
      }
    }
  assert.deepEqual(found, [], "Écrire throw new KeyedError(data.error || \"Repli.\", data.vars).");
});

test("erreurs du navigateur : le motif de relance", () => {
  const relance = (s: string) => [...s.matchAll(RELANCE)].length > 0;
  assert.ok(relance("throw Error(d.error || \"\")"));
  assert.ok(relance("throw Error(\n  r.status === 404 ? \"A.\" : \"B.\")"));
  assert.ok(relance("throw Error(r.statusText)"));
  assert.ok(!relance("throw Error(\"A.\")"));
  assert.ok(!relance("throw Error()"));
  assert.ok(!relance("throw new KeyedError(d.error, d.vars)"));
});

test("erreurs du serveur : chaque exception existe encore", () => {
  for (const k of EQUIPE.keys()) {
    const [f, fn] = k.split("#");
    assert.ok(existsSync(f), k);
    if (fn) assert.match(readFileSync(f, "utf8"), new RegExp(`^(?:export )?(?:async )?(?:function |const )${fn}\\b`, "m"), k);
  }
});

test("erreur à variables : la clé et les variables vont jusqu'à l'écran", () => {
  const e = new KeyedError("« {name} » dépasse 4 Mo.", { name: "plan.pdf" });
  assert.equal(e.message, "« plan.pdf » dépasse 4 Mo.");
  assert.deepEqual(publicError(e, "test"), { error: "« {name} » dépasse 4 Mo.", vars: { name: "plan.pdf" } });
  assert.deepEqual(shownError(e, "Repli."), { text: "« {name} » dépasse 4 Mo.", vars: { name: "plan.pdf" } });
  assert.equal(translate("nl", e.key, e.vars), "‘plan.pdf’ is groter dan 4 MB.");
  assert.equal(translate("en", e.key, e.vars), "‘plan.pdf’ is over 4 MB.");
  assert.deepEqual(shownError(new TypeError("Failed to fetch"), "Repli."), { text: NETWORK_MESSAGE });
  assert.deepEqual(shownError(Error("Photo illisible."), "Repli."), { text: "Photo illisible." });
});
