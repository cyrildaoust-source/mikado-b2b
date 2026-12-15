// Cyril, 07/12/2026 : dans l'application, l'outil et le fournisseur des
// architectes s'appellent « Mikado Pro ». « Mikado Deco » ne reste que pour la
// société (factures, conditions générales, adresse, vendeur des documents), la
// boutique (« arrivé chez Mikado Deco ») et le bureau de Cyril et Stéphania
// (« équipe Mikado Deco »). Toute autre mention fait échouer ce test.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SOCIETE = new Set([
  "app/routes/conditions.tsx",
  "app/routes/mentions-legales.tsx",
  "app/domain/legal.ts",
  "app/domain/acceptance-pdf.ts",
  "app/domain/journal.ts",
  "app/services/company.server.ts",
  "app/services/seller.server.ts",
  "app/services/shopify-api.server.ts",
  "app/services/moodboard.server.ts",
  "app/services/pdf.server.ts",
  "app/services/client-notice.server.ts",
  "app/services/acceptance-confirm.server.ts",
  "app/services/mail-layout.server.ts",
  "app/services/recipient.server.ts",
  "app/services/project-export.server.ts",
  "app/components/LegacyQuoteDocument.tsx",
  "app/components/QuoteDocument.tsx",
  // Traductions (13/12/2026) : chaque entrée reprend un texte français déjà
  // contrôlé ici dans son fichier d'origine.
  "app/i18n/nl.ts",
  "app/i18n/en.ts",
]);
// Audit architecte du 15/12/2026 (constats 1, 18 et 33) : ce qui part chez
// Mikado Deco, la boutique, le dit : « Envoyer à Mikado Deco », « Réponse de
// Mikado Deco ». Une erreur qui renvoie vers la boutique dit « Écrivez à
// Mikado Deco » (relecture du 15/12/2026, constat 16). La boutique qui
// vérifie, confirme une date ou un statut, ou contacte l'architecte, est la
// société (relecture du tour 3, 15/12/2026).
const ADMIS =
  /vérifier par Mikado Deco|confirmer (?:avec|par) Mikado Deco|Mikado Deco (?:vérifie|confirme|vous contacte)|[Ee]nvoy(?:er|ée?) à Mikado Deco|[EeÉé]crivez à Mikado Deco|[Rr]éponse de Mikado Deco|by: "Mikado Deco"|Écrire à Mikado Deco|Mikado Deco vous répond|Mikado Deco reçoit|Mikado Deco est prévenu|factur|conditions générales|équipe (de )?Mikado Deco|ompte Mikado Deco|Compte de la boutique|[Rr]éservée? à Mikado Deco|chez Mikado Deco|\(Mikado Deco\)|seller\?\.name|architect\?\.name|Rue du Doyenné|v !== "Mikado Deco"|<h2>Mikado Deco<\/h2>|de Mikado Deco\.$|Mikado Deco n'y apparaît pas|: "Mikado Deco";$|^Mikado Deco le \{|de Mikado Deco : ils voient|l'outil par Mikado Deco|ou Mikado Deco, est prévenue|Mikado Deco suit|les \{(?:link|lien)\} de Mikado Deco\./i;

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.tsx?$/.test(e.name)) yield p;
  }
}

test("« Mikado Deco » ne désigne que la société, la boutique ou le bureau", () => {
  const found: string[] = [];
  for (const f of files("app")) {
    if (SOCIETE.has(f)) continue;
    const text = readFileSync(f, "utf8");
    // Le nom coupé par un retour à la ligne échappait au contrôle par ligne.
    for (const m of text.matchAll(/^(?!\s*(\/\/|\*|\/\*)).*Mikado\s*\n\s*Deco\b.*$/gm))
      found.push(`${f}: nom coupé sur deux lignes : ${m[0].replace(/\s+/g, " ").trim()}`);
    text
      .split("\n")
      .forEach((line, i) => {
        const l = line.trim();
        if (!l.includes("Mikado Deco")) return;
        if (/^(\/\/|\*|\/\*|\{\/\*)/.test(l) || /\/\/ .*Mikado Deco/.test(l)) return;
        if (!ADMIS.test(l)) found.push(`${f}:${i + 1}: ${l}`);
      });
  }
  assert.deepEqual(found, [], "écrire « Mikado Pro », ou justifier la mention dans ce test");
});
