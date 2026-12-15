import { test } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { createElement, Fragment, Suspense, type ReactElement, type ReactNode } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { DateField } from "../app/components/DateField";
import { LangProvider } from "../app/i18n/react";
import { codeKeys, unusedKeys } from "../app/i18n/keys";
import { nl } from "../app/i18n/nl";
import { en } from "../app/i18n/en";
import {
  formatMoney,
  langFromAcceptLanguage,
  translate,
  type Lang,
} from "../app/i18n/core";
import {
  accessLines,
  emptyQuote,
  inClientLanguage,
  paymentSchedule,
  paymentText,
  quoteSchema,
} from "../app/domain/quote";
import { clientLeadText } from "../app/domain/lead-time";

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("traduction : chaque texte du code a sa version néerlandaise et anglaise", () => {
  const keys = codeKeys();
  const missing = [...keys].filter(([k]) => !(k in nl) || !(k in en));
  assert.deepEqual(
    missing.map(([k, f]) => `${f} : ${k}`),
    [],
    "Lancer `npx tsx scripts/i18n-manquants.ts` pour la liste.",
  );
});

test("traduction : chaque clé des dictionnaires sert encore dans le code", () => {
  for (const [name, dict] of [["nl", nl], ["en", en]] as const)
    assert.deepEqual(unusedKeys(dict), [], `${name} : clés que plus rien n'utilise, à retirer.`);
});

test("traduction : une clé posée dans une constante compte comme utilisée", () => {
  assert.deepEqual(unusedKeys({ "Proposer une alternative": "x", "Clé jamais écrite nulle part": "y" }), [
    "Clé jamais écrite nulle part",
  ]);
});

test("traduction : les variables entre accolades sont les mêmes dans les trois langues", () => {
  for (const [name, dict] of [["nl", nl], ["en", en]] as const)
    for (const [k, v] of Object.entries(dict))
      assert.deepEqual(vars(v), vars(k), `${name} : « ${k} »`);
});

test("traduction : une clé inconnue retombe sur le français, variables remplies", () => {
  assert.equal(translate("nl", "Texte absent du dictionnaire {x}", { x: 3 }), "Texte absent du dictionnaire 3");
  assert.equal(translate("nl", "Total TVAC"), "Totaal incl. btw");
  assert.equal(translate("en", "TVA {n} %", { n: 21 }), "VAT 21%");
});

test("traduction : montants à la belge dans chaque langue", () => {
  assert.equal(formatMoney("fr", 123456).replace(/\s/g, " "), "1 234,56 €");
  assert.equal(formatMoney("nl", 123456).replace(/\s/g, " "), "€ 1.234,56");
  assert.equal(formatMoney("en", 123456), "€1,234.56");
});

test("traduction : langue du navigateur", () => {
  assert.equal(langFromAcceptLanguage("nl-BE,nl;q=0.9,fr;q=0.8"), "nl");
  assert.equal(langFromAcceptLanguage("de-DE,en;q=0.5"), "en");
  assert.equal(langFromAcceptLanguage("de-DE"), "fr");
  assert.equal(langFromAcceptLanguage(null), "fr");
});

test("devis : la langue du client vaut le français sur un ancien devis", () => {
  // Un ancien enregistrement : le devis sans son champ de langue.
  const { language: _language, ...old } = emptyQuote();
  assert.equal(quoteSchema.parse(old).language, "fr");
});

test("devis : conditions, échéances, accès et délai dans la langue du client", () => {
  const s = quoteSchema.parse({ ...emptyQuote(), language: "nl", payment: "deposit", depositPercent: 30 });
  assert.equal(s.terms, "Voorschot van 30 % bij bestelling, saldo van 70 % vóór levering");
  assert.equal(paymentText("full", null, "", "en"), "Full payment on order");
  assert.deepEqual(
    paymentSchedule(s, 10000).map((x) => x.label),
    ["Voorschot · 30 %", "Saldo vóór levering"],
  );
  assert.deepEqual(
    accessLines({ floor: "2", lift: "yes", hoist: "unknown", parking: "", hours: "", notes: "" }, "en"),
    ["Floor: 2", "Lift: yes"],
  );
  assert.match(
    // SAFETY: fixture partielle : le test n'exerce que ces champs.
    clientLeadText({ kind: "known", min: 20, max: 30, missing: 0 } as never, "nl"),
    /^Ongeveer 4 tot 6 weken na het voorschot/,
  );
});

test("devis : les textes posés par l'outil passent dans la langue du client, pas ceux du bureau", () => {
  const base = quoteSchema.parse({ ...emptyQuote(), language: "en" });
  const v = inClientLanguage({ ...base, delivery: "À confirmer" });
  assert.equal(v.delivery, "To be confirmed");
  assert.equal(v.terms, "To be agreed on order");
  assert.match(v.note, /^Alternatives not selected/);
  const own = inClientLanguage({ ...base, note: "Livraison au 2e étage." });
  assert.equal(own.note, "Livraison au 2e étage.");
  const fr = quoteSchema.parse(emptyQuote());
  assert.equal(inClientLanguage(fr), fr);
});

test("traduction : délais du catalogue et fenêtre de livraison", async () => {
  const { translateLead } = await import("../app/i18n/core");
  const { deliveryWindow } = await import("../app/domain/lead-time");
  assert.equal(translateLead("nl", "Estimation : 5-7 jours ouvrés"), "Schatting: 5-7 werkdagen");
  assert.equal(translateLead("en", "6 à 8 semaines"), "6-8 weeks");
  assert.equal(translateLead("fr", "Estimation : 5-7 jours ouvrés"), "Estimation : 5-7 jours ouvrés");
  assert.equal(deliveryWindow("2027-01-07", "2027-01-19", "nl"), "tussen 7 en 19 januari 2027");
  assert.equal(deliveryWindow("2027-01-07", "2027-01-19"), "entre le 7 et le 19 janvier 2027");
});

function suspendUntilOpened() {
  let opened = false;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let reached!: () => void;
  const suspended = new Promise<void>((r) => (reached = r));
  const Hold = ({ children }: { children: ReactNode }) => {
    if (!opened) {
      reached();
      throw held;
    }
    return createElement(Fragment, { children });
  };
  return {
    Hold,
    suspended,
    open() {
      opened = true;
      release();
    },
  };
}

function renderInLang(lang: Lang, Hold: (p: { children: ReactNode }) => ReactElement) {
  return new Promise<string>((resolve, reject) => {
    let html = "";
    const sink = new Writable({
      write(chunk, _encoding, done) {
        html += String(chunk);
        done();
      },
      final(done) {
        resolve(html);
        done();
      },
    });
    const date = createElement(DateField, {
      label: "Date",
      value: "2024-01-15",
      onChange: () => {},
    });
    const { pipe } = renderToPipeableStream(
      createElement(LangProvider, {
        lang,
        children: createElement(Suspense, {
          fallback: null,
          children: createElement(Hold, { children: date }),
        }),
      }),
      { onAllReady: () => pipe(sink), onError: reject },
    );
  });
}

test("traduction : deux rendus serveur de langues différentes ne se mélangent pas", async () => {
  const dutch = suspendUntilOpened();
  const english = suspendUntilOpened();
  const nlHtml = renderInLang("nl", dutch.Hold);
  const enHtml = renderInLang("en", english.Hold);
  await dutch.suspended;
  await english.suspended;
  dutch.open();
  await new Promise((r) => setImmediate(r));
  english.open();
  const [nl, en] = await Promise.all([nlHtml, enHtml]);
  assert.match(nl, /januari 2024/);
  assert.match(en, /January 2024/);
});
