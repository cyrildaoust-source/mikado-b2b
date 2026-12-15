import { rawText, type FormValue, type Received } from "../domain/form-value";
import { z } from "zod";
import db from "../db.server";
import { officeOwnerId } from "./office.server";
import {
  INDIVIDUAL,
  LEGAL_FORMS,
  bicValid,
  ibanProblem,
  normalizeIban,
} from "../domain/firm-legal";
import {
  COUNTRIES,
  formatAddress,
  normalizePostalCode,
  parseLegacyAddress,
  postalCodeValid,
} from "../domain/postal-address";
import { citiesFor } from "./postcodes.server";
import { translate } from "../i18n/core";
import { KeyedError } from "../lib/keyed-error";

const text = (max: number) => z.string().trim().max(max).default("");

/** Fiche du bureau : l'identité que verra le client sur la proposition. */
export const firmSchema = z
  .object({
    name: text(150),
    /**
     * Adresse imprimée. Recalculée depuis les champs ci-dessous dès qu'ils sont
     * remplis ; seule l'inscription (ou une ancienne fiche) l'envoie telle quelle.
     */
    address: text(500),
    street: text(200),
    box: text(20),
    postalCode: text(12),
    city: text(100),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .default("BE")
      .refine((c) => COUNTRIES.some(([code]) => code === c), "Pays inconnu."),
    vat: z
      .string()
      .trim()
      .max(20)
      .transform((v) => v.toUpperCase().replace(/[\s.]/g, "")),
    legalForm: z
      .string()
      .trim()
      .default("")
      .refine((v) => !v || LEGAL_FORMS.some(([c]) => c === v), "Forme juridique inconnue."),
    // « RPM Bruxelles » ou « Bruxelles » : on garde le tribunal seul.
    rpm: text(60).transform((v) => v.replace(/^RPM\s*/i, "")),
    iban: z.string().max(42).default("").transform(normalizeIban),
    bic: z
      .string()
      .max(11)
      .default("")
      .transform((v) => v.toUpperCase().replace(/\s/g, "")),
    orderNumber: text(30),
    phone: z.string().trim().max(40),
    email: z.union([z.literal(""), z.string().trim().email("Indiquez une adresse e-mail valable.").max(250)]),
    website: z.string().trim().max(250),
    // Conditions de vente du bureau, montrées à son client à l'accord.
    salesTermsUrl: z
      .string()
      .trim()
      .max(300)
      .default("")
      .refine((v) => !v || /^https:\/\/[^\s]+\.[^\s]+$/i.test(v), "Lien des conditions de vente : une adresse en https://."),
  })
  .transform((f) => {
    const postalCode = normalizePostalCode(f.country, f.postalCode);
    const fields = { ...f, postalCode };
    return {
      ...fields,
      address: f.street || postalCode || f.city ? formatAddress(fields) : f.address,
    };
  });
export type FirmInput = z.infer<typeof firmSchema>;
export type Firm = FirmInput & {
  hasLogo: boolean;
  /** Nom du PDF des conditions de vente, vide s'il n'y en a pas. */
  salesTermsPdfName?: string;
  /** Faux quand le numéro d'entreprise n'a pas de TVA active (indépendant en franchise). */
  vatActive: boolean;
  version: number;
  /** Prénom et nom de la personne qui a créé le bureau : le nom d'un indépendant. */
  person: string;
};
export const LOGO_MAX = 1_000_000;

const empty = {
  name: "",
  address: "",
  street: "",
  box: "",
  postalCode: "",
  city: "",
  country: "BE",
  vat: "",
  legalForm: "",
  rpm: "",
  iban: "",
  bic: "",
  orderNumber: "",
  phone: "",
  email: "",
  website: "",
  salesTermsUrl: "",
};

function readFirm(ownerId: number) {
  return db.firmProfile.findUnique({
    where: { userId: ownerId },
    select: {
      name: true,
      address: true,
      street: true,
      box: true,
      postalCode: true,
      city: true,
      country: true,
      vat: true,
      legalForm: true,
      rpm: true,
      iban: true,
      bic: true,
      orderNumber: true,
      phone: true,
      email: true,
      website: true,
      salesTermsUrl: true,
      vatActive: true,
      logoMime: true,
      salesTermsPdfName: true,
      updatedAt: true,
    },
  });
}

/**
 * Fiche du bureau d'un compte : la sienne, ou celle de la personne qui a créé
 * le bureau qu'il a rejoint (Cyril, 03/12/2026).
 */
export async function getFirm(userId: number): Promise<Firm> {
  const ownerId = await officeOwnerId(userId);
  const [owner, f] = await Promise.all([
    db.user.findUnique({ where: { id: ownerId }, select: { name: true } }),
    readFirm(ownerId),
  ]);
  const person = owner?.name ?? "";
  if (!f) return { ...empty, hasLogo: false, vatActive: true, version: 0, person };
  const { logoMime, updatedAt, ...rest } = f;
  // Fiche d'avant les champs (ou venue de l'inscription) : l'adresse libre est
  // découpée pour l'affichage, et enregistrée en champs à la sauvegarde.
  const parsed = !rest.street && rest.address ? parseLegacyAddress(rest.address) : null;
  return {
    ...rest,
    ...(parsed ?? {}),
    hasLogo: !!logoMime,
    version: updatedAt.getTime(),
    person,
  };
}

type Required = Pick<Firm, "name" | "address" | "vat" | "legalForm"> & {
  iban?: string;
  rpm?: string;
  person?: string;
};

/**
 * Champs requis pour qu'une proposition porte le nom du bureau (Cyril,
 * 02/12/2026) : nom, adresse, numéro d'entreprise et forme juridique. Le
 * tribunal du RPM n'est plus demandé (Cyril, 05/12/2026) ; une valeur déjà
 * saisie reste imprimée. L'IBAN est requis depuis le 14/12/2026 : le client y
 * verse l'acompte (virement avec QR code). Le reste est facultatif. Un indépendant
 * n'a pas besoin d'un nom de bureau : son propre nom en tient lieu (Cyril,
 * 05/12/2026).
 */
function missingChecks(f: Required) {
  const ownName = f.legalForm === INDIVIDUAL && Boolean(f.person?.trim());
  return [
    ["name", "le nom du bureau", !f.name && !ownName],
    ["legalForm", "la forme juridique", !f.legalForm],
    ["vat", "le numéro d'entreprise", !f.vat],
    ["address", "l'adresse", !f.address],
    // Le client verse l'acompte sur ce compte (Cyril, 14/12/2026).
    ["iban", "l'IBAN du compte qui reçoit les acomptes", !f.iban?.trim()],
  ] as const;
}

/** Champs manquants pour qu'une proposition puisse porter le nom du bureau. */
export function firmMissing(f: Required) {
  return missingChecks(f)
    .filter(([, , miss]) => miss)
    .map(([, label]) => label);
}

/** Les mêmes, par nom de champ du formulaire « Mon bureau ». */
export function firmMissingFields(f: Required) {
  return missingChecks(f)
    .filter(([, , miss]) => miss)
    .map(([k]) => (k === "address" ? "street" : k));
}

/** Champs qu'on complète depuis la fenêtre du PDF (constat 13, 15/12/2026). */
export const FIRM_QUICK_FIELDS = ["name", "legalForm", "vat", "street", "box", "postalCode", "city", "country", "iban"] as const;

/**
 * Fiche actuelle, complétée des seuls champs envoyés par la fenêtre du PDF.
 * Le reste de « Mon bureau » ne bouge pas.
 */
export function withFirmFields(
  firm: Omit<FirmInput, "address"> & { address?: string },
  form: { get(name: string): FormValue },
) {
  const typed = Object.fromEntries(
    FIRM_QUICK_FIELDS.flatMap((k) => {
      const v = rawText(form.get(k));
      return v === null ? [] : [[k, v]];
    }),
  );
  return { ...firm, ...typed };
}

/**
 * Champs que la fenêtre du PDF demande : ceux qui manquent, et l'adresse ou
 * l'IBAN que la validation de « Mon bureau » refuserait à l'enregistrement.
 */
export function firmQuickFields(f: Firm) {
  const fields = new Set(firmMissingFields(f));
  if (fields.size) {
    const issue = storedFirmIssue(f)?.field;
    if (issue === "iban") fields.add("iban");
    if (issue === "street" || issue === "postalCode" || issue === "city") fields.add("street");
  }
  return [...fields];
}

/**
 * Enregistre les champs manquants depuis un devis, avec la validation de
 * « Mon bureau » ; seule la personne qui a créé le bureau modifie sa fiche.
 */
export async function completeFirm(userId: number, form: { get(name: string): FormValue }) {
  if ((await officeOwnerId(userId)) !== userId)
    throw Error("Seule la personne qui a créé le bureau modifie sa fiche.");
  await saveFirm(userId, withFirmFields(await getFirm(userId), form), { lockIdentity: true });
  return firmMissing(await getFirm(userId));
}

/** Refus d'enregistrement qui nomme le champ à corriger. */
export class FirmIssueError extends KeyedError {
  constructor(
    readonly field: FirmField,
    key: string,
    vars?: Record<string, string>,
  ) {
    super(key, vars);
  }
}

/** Champ du formulaire « Mon bureau » visé par un problème de fiche. */
export type FirmField = "iban" | "bic" | "street" | "postalCode" | "city";

/**
 * Contrôle d'une fiche avant l'enregistrement : le premier problème et le champ
 * qu'il vise, pour l'afficher sous ce champ (audit du 11/12/2026 : l'erreur
 * tombait en haut de page, sans dire où corriger).
 */
export function firmIssue(
  f: FirmInput,
): { field: FirmField; message: string; vars?: Record<string, string> } | null {
  const iban = ibanProblem(f.iban);
  if (iban) return { field: "iban", message: iban };
  if (!bicValid(f.bic)) return { field: "bic", message: "BIC : 8 ou 11 caractères, par exemple GEBABEBB." };
  if (f.street || f.postalCode || f.city) {
    if (!f.street) return { field: "street", message: "Indiquez la rue et le numéro." };
    // « s/n » (sans numéro) : lieu-dit, château, ferme (audit du 11/12/2026).
    if (!/\d/.test(f.street) && !/(^|[\s,])s\/n\b/i.test(f.street))
      return {
        field: "street",
        message: "Ajoutez le numéro dans la rue, ou « s/n » si l'adresse n'en a pas.",
      };
    if (!postalCodeValid(f.country, f.postalCode))
      return {
        field: "postalCode",
        message:
          f.country === "BE" ? "Le code postal belge a quatre chiffres." : "Vérifiez le code postal.",
      };
    if (f.country === "BE" && !citiesFor(f.postalCode).length)
      return {
        field: "postalCode",
        message: "Le code postal {cp} n'existe pas en Belgique.",
        vars: { cp: f.postalCode },
      };
    if (!f.city) return { field: "city", message: "Indiquez la commune." };
  }
  return null;
}

/** Contrôle d'une fiche avant l'enregistrement ; renvoie le premier problème. */
export function firmProblem(f: FirmInput): string | null {
  const issue = firmIssue(f);
  return issue ? translate("fr", issue.message, issue.vars) : null;
}

/** Le problème d'une fiche déjà enregistrée, avant toute saisie. */
export function storedFirmIssue(f: Received) {
  const parsed = firmSchema.safeParse(f);
  return parsed.success ? firmIssue(parsed.data) : null;
}

/**
 * Retour vers un devis après « Mon bureau » (Cyril, 03/12/2026) : seul un
 * chemin de devis de l'outil est suivi, jamais une adresse extérieure.
 */
export function quoteReturn(raw: string | null | undefined) {
  return raw && /^\/app\/quotes\/\d+$/.test(raw) ? raw : null;
}

/**
 * Identité figée (Cyril, 03/12/2026) : une fois remplis, le nom du cabinet et
 * le numéro de TVA ne changent plus depuis la fiche de l'architecte, pour que
 * tout reste nominatif. Mikado Deco les corrige depuis « Accès ».
 */
export const IDENTITY_FIELDS = ["name", "vat"] as const;

export function lockedFields(f: Pick<Firm, "name" | "vat">) {
  return IDENTITY_FIELDS.filter((k) => f[k] !== "");
}

export async function saveFirm(
  userId: number,
  raw: Received,
  {
    lockIdentity = false,
    vatActive,
  }: { lockIdentity?: boolean; vatActive?: boolean } = {},
) {
  userId = await officeOwnerId(userId);
  const data: FirmInput & { vatActive?: boolean } = firmSchema.parse(raw);
  const issue = firmIssue(data);
  if (issue) throw new FirmIssueError(issue.field, issue.message, issue.vars);
  // Seul Mikado Deco change ce drapeau, depuis la fiche ouverte par « Accès ».
  if (vatActive !== undefined) data.vatActive = vatActive;
  if (lockIdentity) {
    const now = await db.firmProfile.findUnique({
      where: { userId },
      select: { name: true, vat: true },
    });
    // Ce qui est déjà rempli reste tel quel, quoi que le formulaire envoie.
    for (const k of IDENTITY_FIELDS) if (now?.[k]) data[k] = now[k];
  }
  await db.firmProfile.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
}

export async function saveLogo(userId: number, file: File | null) {
  userId = await officeOwnerId(userId);
  if (!file) {
    await db.firmProfile.updateMany({
      where: { userId },
      data: { logo: null, logoMime: null },
    });
    return;
  }
  if (file.size > LOGO_MAX) throw Error("Logo de 1 Mo au plus.");
  const logo = Buffer.from(await file.arrayBuffer());
  // Le type vient du contenu, pas du nom ni de ce que déclare le navigateur.
  const logoMime = sniffImage(logo);
  if (!logoMime) throw Error("Logo en PNG, JPEG ou WebP.");
  await db.firmProfile.upsert({
    where: { userId },
    create: { userId, logo, logoMime },
    update: { logo, logoMime },
  });
}

export const TERMS_PDF_MAX = 3_000_000;

/**
 * Conditions générales de vente du bureau en PDF (Cyril, 14/12/2026). Le
 * contenu doit être un PDF qui s'ouvre ; null retire le fichier.
 */
export async function saveTermsPdf(userId: number, file: File | null) {
  userId = await officeOwnerId(userId);
  if (!file) {
    await db.firmProfile.updateMany({
      where: { userId },
      data: { salesTermsPdf: null, salesTermsPdfName: "" },
    });
    return;
  }
  if (file.size > TERMS_PDF_MAX) throw Error("Conditions de vente : 3 Mo au plus.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-")
    throw Error("Conditions de vente en PDF.");
  try {
    const { PDFDocument } = await import("pdf-lib");
    await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch {
    throw Error("Ce PDF ne s'ouvre pas : enregistrez-le à nouveau en PDF, sans mot de passe.");
  }
  const name = (file.name || "conditions-de-vente.pdf").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 120);
  await db.firmProfile.upsert({
    where: { userId },
    create: { userId, salesTermsPdf: bytes, salesTermsPdfName: name },
    update: { salesTermsPdf: bytes, salesTermsPdfName: name },
  });
}

/** PDF des conditions de vente du bureau, s'il y en a un. */
export async function getTermsPdf(userId: number) {
  const f = await db.firmProfile.findUnique({
    where: { userId: await officeOwnerId(userId) },
    select: { salesTermsPdf: true, salesTermsPdfName: true },
  });
  return f?.salesTermsPdf ? { data: f.salesTermsPdf, name: f.salesTermsPdfName } : null;
}

export function sniffImage(b: Uint8Array): string | null {
  const at = (i: number, bytes: number[]) =>
    bytes.every((x, k) => b[i + k] === x);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]))
    return "image/webp";
  return null;
}

export async function getLogo(userId: number) {
  const f = await db.firmProfile.findUnique({
    where: { userId: await officeOwnerId(userId) },
    select: { logo: true, logoMime: true },
  });
  return f?.logo && f.logoMime ? { data: f.logo, mime: f.logoMime } : null;
}

/** Constat 14 : seuil d'alerte de marge du bureau, privé, en %. null : aucun. */
export async function saveMarginAlert(userId: number, raw: FormValue) {
  userId = await officeOwnerId(userId);
  const text = String(raw ?? "").trim().replace(",", ".");
  const value = text === "" ? null : Number(text);
  if (value !== null && (!Number.isInteger(value) || value < 0 || value > 90))
    throw Error("Seuil en pour cent entier, de 0 à 90, ou vide.");
  await db.firmProfile.upsert({
    where: { userId },
    create: { userId, marginAlert: value },
    update: { marginAlert: value },
  });
  return value;
}

export async function getMarginAlert(userId: number) {
  const f = await db.firmProfile.findUnique({
    where: { userId: await officeOwnerId(userId) },
    select: { marginAlert: true },
  });
  return f?.marginAlert ?? null;
}
