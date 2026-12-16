
// Profession et pratique des architectes (Cyril, 13/12/2026) : la profession
// se demande à l'inscription, le reste dans un questionnaire après le premier
// accès, modifiable dans « Ma pratique » et lu par Mikado Deco dans « Accès ».
// Les listes sont ici, une seule fois : le formulaire, l'enregistrement et
// l'affichage côté équipe s'en servent tous.

import type { FormValue } from "./form-value";
import type { JsonInput } from "./json-tree";
import { keysOf } from "./one-of";
import { KeyedError } from "../lib/keyed-error";

export type Choice = readonly [code: string, label: string];

export const PROFESSIONS = [
  ["architecte", "Architecte"],
  ["architecte-interieur", "Architecte d'intérieur"],
  ["decorateur", "Décorateur"],
  ["autre", "Autre"],
] as const satisfies readonly Choice[];

export type Profession = (typeof PROFESSIONS)[number][0];

export const TEAM_SIZES = [
  ["seul", "Seul"],
  ["2-5", "2 à 5 personnes"],
  ["6-15", "6 à 15 personnes"],
  ["16+", "Plus de 15"],
] as const satisfies readonly Choice[];

export const PROJECT_TYPES = [
  ["logements", "Maisons et appartements"],
  ["renovation", "Rénovations"],
  ["neuf", "Constructions neuves"],
  ["bureaux", "Bureaux"],
  ["horeca", "Hôtels et restaurants"],
  ["commerces", "Commerces"],
  ["publics", "Lieux publics"],
] as const satisfies readonly Choice[];

export const PROJECTS_PER_YEAR = [
  ["1-5", "1 à 5"],
  ["6-15", "6 à 15"],
  ["16-30", "16 à 30"],
  ["30+", "Plus de 30"],
] as const satisfies readonly Choice[];

export const BUDGETS = [
  ["-10k", "Moins de 10 000 €"],
  ["10-30k", "10 000 à 30 000 €"],
  ["30-100k", "30 000 à 100 000 €"],
  ["100k+", "Plus de 100 000 €"],
] as const satisfies readonly Choice[];

export const REGIONS = [
  ["bruxelles", "Bruxelles"],
  ["wallonie", "Wallonie"],
  ["flandre", "Flandre"],
  ["luxembourg", "Luxembourg"],
  ["france", "France"],
  ["ailleurs", "Ailleurs"],
] as const satisfies readonly Choice[];

export const STYLES = [
  ["contemporain", "Contemporain"],
  ["minimaliste", "Minimaliste"],
  ["classique", "Classique"],
  ["scandinave", "Scandinave"],
  ["japandi", "Japandi"],
  ["industriel", "Industriel"],
  ["mediterraneen", "Méditerranéen"],
  ["eclectique", "Éclectique"],
] as const satisfies readonly Choice[];

export const INTERESTS = [
  ["prix", "Les prix pro"],
  ["devis", "Les devis à mon nom"],
  ["catalogue", "Le catalogue et l'inspiration"],
  ["echantillons", "Les échantillons"],
  ["showroom", "Le showroom à Uccle"],
  ["suivi", "Le suivi des commandes"],
] as const satisfies readonly Choice[];

export const SOURCES = [
  ["confrere", "Un confrère ou une consœur"],
  ["instagram", "Instagram"],
  ["google", "Google"],
  ["showroom", "Le showroom à Uccle"],
  ["evenement", "Un salon ou un événement"],
  ["marque", "Une marque"],
  ["autre", "Autre"],
] as const satisfies readonly Choice[];

export const PRACTICE_QUESTIONS = {
  teamSize: { short: "Équipe", label: "Votre équipe", choices: TEAM_SIZES, multiple: false },
  projectTypes: { short: "Projets", label: "Vos projets", choices: PROJECT_TYPES, multiple: true },
  projectsPerYear: {
    short: "Projets par an",
    label: "Projets avec mobilier par an",
    choices: PROJECTS_PER_YEAR,
    multiple: false,
  },
  budget: {
    short: "Budget moyen par projet, HTVA",
    label: "Budget mobilier moyen par projet, HTVA",
    choices: BUDGETS,
    multiple: false,
  },
  regions: { short: "Régions", label: "Où vous travaillez", choices: REGIONS, multiple: true },
  styles: { short: "Styles", label: "Vos styles", choices: STYLES, multiple: true },
  interests: {
    short: "Intérêts",
    label: "Ce qui vous intéresse chez Mikado Pro",
    choices: INTERESTS,
    multiple: true,
  },
  source: {
    short: "Nous a connus par",
    label: "Comment nous avez-vous connus ?",
    choices: SOURCES,
    multiple: false,
  },
} as const;

export type PracticeKey = keyof typeof PRACTICE_QUESTIONS;

export type Practice = {
  profession: string;
  professionOther: string;
  teamSize: string;
  projectTypes: string[];
  projectsPerYear: string;
  budget: string;
  regions: string[];
  styles: string[];
  interests: string[];
  source: string;
  sourceOther: string;
  brands: string;
  instagram: string;
  comment: string;
};

export const EMPTY_PRACTICE: Practice = {
  profession: "",
  professionOther: "",
  teamSize: "",
  projectTypes: [],
  projectsPerYear: "",
  budget: "",
  regions: [],
  styles: [],
  interests: [],
  source: "",
  sourceOther: "",
  brands: "",
  instagram: "",
  comment: "",
};

const codes = (list: readonly Choice[]) => new Set(list.map(([c]) => c));
const labelOf = (list: readonly Choice[], code: string) =>
  list.find(([c]) => c === code)?.[1] ?? "";
const text = (v: FormValue | JsonInput, max: number) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export class PracticeError extends KeyedError {
  constructor(
    key: string,
    readonly field: string,
  ) {
    super(key);
  }
}

/**
 * Profession donnée à l'inscription ou dans « Ma pratique ». « Autre » exige
 * de préciser ; une valeur inconnue est refusée.
 */
export function readProfession(code: FormValue | JsonInput, other: FormValue | JsonInput, required = true) {
  const profession = text(code, 40);
  const professionOther = profession === "autre" ? text(other, 80) : "";
  if (!profession) {
    if (required)
      throw new PracticeError(
        "Votre profession ?",
        "profession",
      );
    return { profession: "", professionOther: "" };
  }
  if (!codes(PROFESSIONS).has(profession))
    throw new PracticeError("Choisissez une profession dans la liste.", "profession");
  if (profession === "autre" && professionOther.length < 2)
    throw new PracticeError(
      "Précisez votre profession.",
      "professionOther",
    );
  return { profession, professionOther };
}

export function professionLabel(code: string, other = "") {
  if (code === "autre") return other ? other : "Autre profession";
  return labelOf(PROFESSIONS, code);
}

/** Pseudo Instagram : « @studio.x », depuis « studio.x », « @studio.x » ou l'adresse du profil. */
export function normalizeInstagram(raw: FormValue | JsonInput) {
  const v = text(raw, 120);
  if (!v) return "";
  const m = v.match(/instagram\.com\/([A-Za-z0-9._]+)/i);
  const handle = (m ? m[1] : v.replace(/^@+/, "")).replace(/\/+$/, "");
  if (!/^[A-Za-z0-9._]{1,30}$/.test(handle))
    throw new PracticeError(
      "Compte Instagram, ex. @votrebureau.",
      "instagram",
    );
  return `@${handle}`;
}

export function isInstagram(raw: string) {
  const v = raw.trim();
  return /instagram\.com\//i.test(v) || /^@[A-Za-z0-9._]+$/.test(v);
}

/**
 * Lit le questionnaire envoyé (FormData) : les cases inconnues sont ignorées,
 * rien n'est obligatoire sauf la profession. Dans Ma pratique, chaque réponse
 * s'enregistre seule : la profession peut y manquer encore
 * (`professionRequired: false`).
 */
export function readPractice(
  form: {
    get(k: string): FormValue;
    getAll(k: string): FormValue[];
  },
  { professionRequired = true }: { professionRequired?: boolean } = {},
): Practice {
  const one = (k: PracticeKey) => {
    const v = text(form.get(k), 40);
    return codes(PRACTICE_QUESTIONS[k].choices).has(v) ? v : "";
  };
  const many = (k: PracticeKey) => {
    const allowed = codes(PRACTICE_QUESTIONS[k].choices);
    return [...new Set(form.getAll(k).map((v) => text(v, 40)))].filter((v) =>
      allowed.has(v),
    );
  };
  const source = one("source");
  return {
    ...readProfession(form.get("profession"), form.get("professionOther"), professionRequired),
    teamSize: one("teamSize"),
    projectTypes: many("projectTypes"),
    projectsPerYear: one("projectsPerYear"),
    budget: one("budget"),
    regions: many("regions"),
    styles: many("styles"),
    interests: many("interests"),
    source,
    sourceOther: source === "autre" ? text(form.get("sourceOther"), 120) : "",
    brands: text(form.get("brands"), 300),
    instagram: normalizeInstagram(form.get("instagram")),
    comment: String(form.get("comment") ?? "").trim().slice(0, 1000),
  };
}

export const PRACTICE_STEPS = ["profession", ...keysOf(PRACTICE_QUESTIONS)] as const;
export type PracticeField = (typeof PRACTICE_STEPS)[number] | "brands" | "instagram" | "comment";

export function practiceStep(search: URLSearchParams) {
  const welcome = search.has("bienvenue");
  const guided = welcome || search.has("parcours");
  const fields: readonly PracticeField[] = guided
    ? PRACTICE_STEPS
    : [...PRACTICE_STEPS, "brands", "instagram", "comment"];
  const field = fields.find((k) => k === search.get("question")) ?? (guided ? "profession" : null);
  return { welcome, guided, field };
}

// Limiter la mise à jour à la question affichée, y compris si toutes les cases
// ont été décochées. Les réponses enregistrées dans un autre onglet sont intactes.
export function readAnswer(field: PracticeField, form: FormData): Partial<Practice> {
  const input = new FormData();
  for (const key of [field, field + "Other"])
    for (const value of form.getAll(key)) input.append(key, value);
  const p = readPractice(input, { professionRequired: field === "profession" });
  if (field === "profession") return { profession: p.profession, professionOther: p.professionOther };
  if (field === "source") return { source: p.source, sourceOther: p.sourceOther };
  return { [field]: p[field] };
}

export function practiceProgress(p: Practice) {
  return { answered: PRACTICE_STEPS.filter((k) => p[k].length).length, total: PRACTICE_STEPS.length };
}

export function answerText(p: Practice, k: PracticeField, translate: (label: string) => string) {
  if (k === "profession") return p.profession === "autre" ? p.professionOther : translate(professionLabel(p.profession));
  if (k === "brands" || k === "instagram" || k === "comment") return p[k];
  if (k === "source" && p.source === "autre" && p.sourceOther) return p.sourceOther;
  const v = p[k];
  return (Array.isArray(v) ? v : v ? [v] : [])
    .map((c) => translate(labelOf(PRACTICE_QUESTIONS[k].choices, c)))
    .filter(Boolean).join(", ");
}

export function practiceSummary(p: Practice, translate = (s: string) => s): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  for (const k of PRACTICE_STEPS) {
    const value = answerText(p, k, translate);
    if (value) rows.push({ label: k === "profession" ? "Profession" : PRACTICE_QUESTIONS[k].short, value });
  }
  if (p.brands) rows.push({ label: "Marques prescrites", value: p.brands });
  if (p.instagram) rows.push({ label: "Instagram", value: p.instagram });
  if (p.comment) rows.push({ label: "Son mot", value: p.comment });
  return rows;
}
