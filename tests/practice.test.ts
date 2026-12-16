import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isInstagram,
  normalizeInstagram,
  PracticeError,
  practiceProgress,
  practiceSummary,
  professionLabel,
  readPractice,
  readAnswer,
  practiceStep,
  readProfession,
} from "../app/domain/practice";

function form(entries: [string, string][]) {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

test("profession : exigée, « Autre » demande de préciser", () => {
  assert.throws(() => readProfession("", ""), PracticeError);
  assert.deepEqual(readProfession("", "", false), { profession: "", professionOther: "" });
  assert.throws(() => readProfession("plombier", ""), /liste/);
  assert.throws(() => readProfession("autre", " "), /Précisez/);
  assert.deepEqual(readProfession("autre", "  Paysagiste "), {
    profession: "autre",
    professionOther: "Paysagiste",
  });
  assert.deepEqual(readProfession("decorateur", "x"), {
    profession: "decorateur",
    professionOther: "",
  });
  assert.equal(professionLabel("architecte-interieur"), "Architecte d'intérieur");
  assert.equal(professionLabel("autre", "Scénographe"), "Scénographe");
});

test("Instagram : pseudo, @pseudo ou adresse du profil", () => {
  assert.equal(normalizeInstagram("studio.x"), "@studio.x");
  assert.equal(normalizeInstagram("@@studio_x"), "@studio_x");
  assert.equal(normalizeInstagram("https://www.instagram.com/studio.x/"), "@studio.x");
  assert.equal(normalizeInstagram(""), "");
  assert.throws(() => normalizeInstagram("pas un compte"), PracticeError);
  assert.ok(isInstagram("@studio.x"));
  assert.ok(isInstagram("instagram.com/studio.x"));
  assert.ok(!isInstagram("www.studio-x.be"));
});

test("questionnaire : les cases inconnues sont ignorées, les doublons retirés", () => {
  const p = readPractice(
    form([
      ["profession", "architecte"],
      ["teamSize", "2-5"],
      ["projectTypes", "logements"],
      ["projectTypes", "logements"],
      ["projectTypes", "piscines"],
      ["styles", "japandi"],
      ["source", "autre"],
      ["sourceOther", "Un article"],
      ["instagram", "atelier.b"],
    ]),
  );
  assert.deepEqual(p.projectTypes, ["logements"]);
  assert.equal(p.teamSize, "2-5");
  assert.equal(p.budget, "");
  assert.equal(p.instagram, "@atelier.b");
  assert.equal(p.sourceOther, "Un article");
  assert.deepEqual(practiceProgress(p), { answered: 5, total: 9 });
  const rows = practiceSummary(p);
  assert.deepEqual(rows.find((r) => r.label === "Profession")?.value, "Architecte");
  assert.equal(rows.find((r) => r.label === "Projets")?.value, "Maisons et appartements");
  assert.equal(rows.find((r) => r.label === "Nous a connus par")?.value, "Un article");
  assert.ok(!rows.some((r) => r.label.startsWith("Budget")));
});

test("questionnaire : la profession reste obligatoire", () => {
  assert.throws(() => readPractice(form([["styles", "classique"]])), PracticeError);
});

test("Ma pratique : une réponse s'enregistre seule, même sans profession encore choisie", () => {
  const p = readPractice(form([["styles", "classique"]]), { professionRequired: false });
  assert.equal(p.profession, "");
  assert.deepEqual(p.styles, ["classique"]);
  // « Autre » sans précision reste refusé.
  assert.throws(
    () => readPractice(form([["profession", "autre"]]), { professionRequired: false }),
    PracticeError,
  );
});

test("Ma pratique : une seule réponse modifiée et aucun champ voisin écrasé", () => {
  const values = new FormData();
  values.append("profession", "architecte");
  values.append("styles", "classique");
  values.append("styles", "minimaliste");
  values.append("sourceOther", "Presse");
  assert.deepEqual(readAnswer("styles", values), { styles: ["classique", "minimaliste"] });
  assert.deepEqual(readAnswer("regions", values), { regions: [] });
  assert.deepEqual(readAnswer("source", values), { source: "", sourceOther: "" });
  assert.throws(() => readAnswer("profession", new FormData()), PracticeError);
  assert.equal(practiceStep(new URLSearchParams("question=completedAt")).field, null);
  assert.equal(practiceStep(new URLSearchParams("bienvenue=1&question=comment")).field, "profession");
});
