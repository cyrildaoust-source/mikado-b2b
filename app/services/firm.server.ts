import { z } from "zod";
import type { Prisma } from "@prisma/client";
import db from "../db.server";
import {
  addressComplete,
  formatAddress,
  normalizePostalCode,
  normalizeVat,
  parseLegacyAddress,
  postalCodeValid,
  vatProblem,
  COUNTRIES,
  type Address,
} from "../domain/address";
import { citiesFor } from "./postcodes.server";
import {
  LEGAL_FORMS,
  VAT_REGIMES,
  ibanProblem,
  normalizeIban,
} from "../domain/firm-legal";

/**
 * Cabinet d'architecture (Cyril, 02/12/2026) : l'identité que verra le client
 * sur la proposition, partagée par les architectes du cabinet. Un architecte
 * indépendant a un cabinet à son nom (kind « individual »).
 */

export class FirmRefused extends Error {}

export const firmSchema = z
  .object({
    kind: z.enum(["company", "individual"]).default("company"),
    name: z.string().trim().max(150).default(""),
    street: z.string().trim().max(200).default(""),
    box: z.string().trim().max(20).default(""),
    postalCode: z.string().trim().max(12).default(""),
    city: z.string().trim().max(100).default(""),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .refine((c) => COUNTRIES.some(([code]) => code === c), "Pays inconnu.")
      .default("BE"),
    placeId: z.string().trim().max(300).default(""),
    vat: z.string().trim().max(20).default("").transform(normalizeVat),
    tradeName: z.string().trim().max(150).default(""),
    legalForm: z
      .string()
      .trim()
      .refine((v) => !v || LEGAL_FORMS.some(([c]) => c === v), "Forme inconnue.")
      .default(""),
    vatRegime: z
      .string()
      .refine((v) => VAT_REGIMES.some(([c]) => c === v), "Régime inconnu.")
      .default("liable"),
    rpm: z
      .string()
      .trim()
      .max(60)
      .default("")
      // « RPM Bruxelles » ou « Bruxelles » : on garde le tribunal seul.
      .transform((v) => v.replace(/^RPM\s*/i, "")),
    iban: z.string().max(42).default("").transform(normalizeIban),
    bic: z.string().trim().toUpperCase().max(11).default(""),
    orderNumber: z.string().trim().max(30).default(""),
    contactFirstName: z.string().trim().max(80).default(""),
    contactLastName: z.string().trim().max(80).default(""),
    phone: z.string().trim().max(40).default(""),
    email: z.union([z.literal(""), z.string().trim().email().max(250)]).default(""),
    website: z.string().trim().max(250).default(""),
  })
  .transform((f) => ({
    ...f,
    postalCode: normalizePostalCode(f.country, f.postalCode),
  }));

export type FirmInput = z.infer<typeof firmSchema>;

export type Firm = FirmInput & {
  id: number;
  /** Adresse imprimée sur la proposition. */
  address: string;
  /** Ancienne adresse libre, à revoir : rien n'a été découpé avec certitude. */
  legacyAddress: string;
  /** L'adresse a été découpée depuis l'ancienne fiche : à confirmer. */
  legacyParsed: boolean;
  hasLogo: boolean;
  version: number;
};

export const LOGO_MAX = 1_000_000;

const firmSelect = {
  id: true,
  kind: true,
  name: true,
  street: true,
  box: true,
  postalCode: true,
  city: true,
  country: true,
  placeId: true,
  legacyAddress: true,
  vat: true,
  tradeName: true,
  legalForm: true,
  vatRegime: true,
  rpm: true,
  iban: true,
  bic: true,
  orderNumber: true,
  contactFirstName: true,
  contactLastName: true,
  phone: true,
  email: true,
  website: true,
  logoMime: true,
  updatedAt: true,
} satisfies Prisma.FirmSelect;

type Row = Prisma.FirmGetPayload<{ select: typeof firmSelect }>;

function toFirm(r: Row): Firm {
  const { logoMime, updatedAt, kind, ...rest } = r;
  let address: Address = rest;
  let legacyParsed = false;
  // Ancienne fiche : l'adresse libre est découpée pour l'affichage. Elle n'est
  // enregistrée en champs qu'une fois la fiche revue par l'architecte.
  if (!addressComplete(rest) && rest.legacyAddress) {
    const parsed = parseLegacyAddress(rest.legacyAddress);
    if (parsed) [address, legacyParsed] = [parsed, true];
  }
  return {
    ...rest,
    ...address,
    kind: kind === "individual" ? "individual" : "company",
    address: formatAddress(address) || rest.legacyAddress,
    legacyAddress: legacyParsed ? "" : rest.legacyAddress,
    legacyParsed,
    hasLogo: !!logoMime,
    version: updatedAt.getTime(),
  };
}

/**
 * Cabinet d'un compte d'architecte. Un compte sans cabinet (créé avant le
 * 02/12/2026 hors migration, ou par un script) en reçoit un, dont il est
 * titulaire.
 */
export async function ensureFirmId(
  userId: number,
  tx: Prisma.TransactionClient = db,
): Promise<number | null> {
  const u = await tx.user.findUnique({
    where: { id: userId },
    select: { firmId: true, role: true },
  });
  if (!u || u.role !== "architect") return null;
  if (u.firmId) return u.firmId;
  const firm = await tx.firm.create({ data: {}, select: { id: true } });
  await tx.user.update({
    where: { id: userId },
    data: { firmId: firm.id, firmOwner: true },
  });
  return firm.id;
}

export async function getFirm(firmId: number): Promise<Firm> {
  const r = await db.firm.findUniqueOrThrow({
    where: { id: firmId },
    select: firmSelect,
  });
  return toFirm(r);
}

/** Cabinet d'un architecte, créé au besoin. */
export async function getUserFirm(userId: number) {
  const id = await ensureFirmId(userId);
  return id ? getFirm(id) : null;
}

/** Champs manquants pour qu'une proposition puisse porter le nom du cabinet. */
/**
 * Champs requis pour qu'une proposition porte le nom du cabinet : contact,
 * identité légale, adresse et compte bancaire (voir app/domain/firm-legal.ts).
 */
export function firmMissing(
  f: Pick<
    Firm,
    | "kind"
    | "name"
    | "address"
    | "vat"
    | "legalForm"
    | "rpm"
    | "iban"
    | "contactFirstName"
    | "contactLastName"
    | "email"
    | "phone"
  >,
) {
  const company = f.kind !== "individual";
  const checks: [boolean, string][] = [
    [!f.contactFirstName || !f.contactLastName, "le prénom et le nom du contact"],
    [!f.email, "l'e-mail"],
    [!f.phone, "le téléphone"],
    [!f.name, company ? "la dénomination" : "le nom"],
    [company && !f.legalForm, "la forme juridique"],
    [!f.vat, "le numéro d'entreprise"],
    [company && !f.rpm, "le tribunal de l'entreprise (RPM)"],
    [!f.address, "l'adresse"],
    [!f.iban, "l'IBAN"],
  ];
  return checks.filter(([missing]) => missing).map(([, label]) => label);
}

/** Contrôle d'une fiche avant l'enregistrement ; renvoie le premier problème. */
export function firmProblem(f: FirmInput): string | null {
  const vat = vatProblem(f.vat);
  if (vat) return vat;
  const iban = ibanProblem(f.iban);
  if (iban) return iban;
  if (f.bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(f.bic))
    return "BIC : 8 ou 11 caractères, par exemple GEBABEBB.";
  const anyAddress = f.street || f.postalCode || f.city;
  if (anyAddress) {
    if (!f.street) return "Indiquez la rue et le numéro.";
    if (!/\d/.test(f.street)) return "Ajoutez le numéro dans la rue.";
    if (!postalCodeValid(f.country, f.postalCode))
      return f.country === "BE"
        ? "Le code postal belge a quatre chiffres."
        : "Vérifiez le code postal.";
    if (f.country === "BE" && !citiesFor(f.postalCode).length)
      return `Le code postal ${f.postalCode} n'existe pas en Belgique.`;
    if (!f.city) return "Indiquez la commune.";
  }
  return null;
}

export async function saveFirm(firmId: number, raw: unknown) {
  const data = firmSchema.parse(raw);
  const problem = firmProblem(data);
  if (problem) throw new FirmRefused(problem);
  // L'adresse est revue : l'ancienne adresse libre n'a plus d'usage.
  await db.firm.update({
    where: { id: firmId },
    data: { ...data, legacyAddress: "" },
  });
}

export async function saveLogo(firmId: number, file: File | null) {
  if (!file) {
    await db.firm.update({
      where: { id: firmId },
      data: { logo: null, logoMime: null },
    });
    return;
  }
  if (file.size > LOGO_MAX) throw new FirmRefused("Logo de 1 Mo au plus.");
  const logo = Buffer.from(await file.arrayBuffer());
  // Le type vient du contenu, pas du nom ni de ce que déclare le navigateur.
  const logoMime = sniffImage(logo);
  if (!logoMime) throw new FirmRefused("Logo en PNG, JPEG ou WebP.");
  await db.firm.update({ where: { id: firmId }, data: { logo, logoMime } });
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

export async function getLogo(firmId: number) {
  const f = await db.firm.findUnique({
    where: { id: firmId },
    select: { logo: true, logoMime: true },
  });
  return f?.logo && f.logoMime ? { data: f.logo, mime: f.logoMime } : null;
}

/* ------------------------------------------------------------------ */
/* Architectes du cabinet                                              */
/* ------------------------------------------------------------------ */

export async function firmMembers(firmId: number) {
  return db.user.findMany({
    where: { firmId },
    orderBy: [{ firmOwner: "desc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      firmOwner: true,
      active: true,
      lastLoginAt: true,
      passwordHash: true,
    },
  }).then((rows) =>
    rows.map(({ passwordHash, ...u }) => ({ ...u, ready: !!passwordHash })),
  );
}

export async function openMemberRequests(firmId?: number) {
  return db.firmMemberRequest.findMany({
    where: { status: "open", ...(firmId ? { firmId } : {}) },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      firm: { select: { id: true, name: true } },
      requestedBy: { select: { id: true, name: true } },
    },
  });
}

const memberInput = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().toLowerCase().email().max(250),
});

/** Le titulaire demande l'ajout d'un architecte ; Mikado Deco crée l'accès. */
export async function requestMember(
  firmId: number,
  requestedById: number,
  raw: unknown,
) {
  const parsed = memberInput.safeParse(raw);
  if (!parsed.success) throw new FirmRefused("Vérifiez le nom et l'e-mail.");
  const { name, email } = parsed.data;
  if (await db.user.findUnique({ where: { email }, select: { id: true } }))
    throw new FirmRefused(
      "Cette adresse a déjà un accès. Écrivez à Mikado Deco pour la rattacher au cabinet.",
    );
  const open = await db.firmMemberRequest.findFirst({
    where: { email, status: "open" },
    select: { id: true },
  });
  if (open) throw new FirmRefused("Une demande est déjà en cours pour cette adresse.");
  return db.firmMemberRequest.create({
    data: { firmId, requestedById, name, email },
    select: { id: true, name: true, email: true },
  });
}

/** Mikado Deco crée le compte d'un architecte dans un cabinet. */
export async function addMember(
  firmId: number,
  raw: unknown,
  requestId?: number,
) {
  const parsed = memberInput.safeParse(raw);
  if (!parsed.success) throw new FirmRefused("Vérifiez le nom et l'e-mail.");
  const { name, email } = parsed.data;
  return db.$transaction(async (tx) => {
    if (await tx.user.findUnique({ where: { email }, select: { id: true } }))
      throw new FirmRefused("Cet e-mail a déjà un accès.");
    if (requestId) {
      const done = await tx.firmMemberRequest.updateMany({
        where: { id: requestId, firmId, status: "open" },
        data: { status: "invited", handledAt: new Date() },
      });
      if (!done.count) throw new FirmRefused("Demande déjà traitée.");
    }
    const hasOwner = await tx.user.count({ where: { firmId, firmOwner: true } });
    const u = await tx.user.create({
      data: { name, email, role: "architect", firmId, firmOwner: !hasOwner },
    });
    if (requestId)
      await tx.firmMemberRequest.update({
        where: { id: requestId },
        data: { userId: u.id },
      });
    return u;
  });
}

export async function dismissMemberRequest(id: number) {
  const done = await db.firmMemberRequest.updateMany({
    where: { id, status: "open" },
    data: { status: "dismissed", handledAt: new Date() },
  });
  if (!done.count) throw new FirmRefused("Demande déjà traitée.");
}

/**
 * Mikado Deco rattache un architecte existant à un cabinet. Ses devis déjà
 * faits restent dans le chiffre de son ancien cabinet ; s'il en était le
 * titulaire, un autre membre le devient.
 */
export async function moveMember(userId: number, firmId: number | "new") {
  return db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, firmId: true, firmOwner: true },
    });
    if (!u || u.role !== "architect") throw new FirmRefused("Architecte introuvable.");
    const target =
      firmId === "new"
        ? (await tx.firm.create({ data: {}, select: { id: true } })).id
        : firmId;
    if (target === u.firmId) return target;
    if (firmId !== "new" && !(await tx.firm.findUnique({ where: { id: target } })))
      throw new FirmRefused("Cabinet introuvable.");
    const hasOwner = await tx.user.count({
      where: { firmId: target, firmOwner: true },
    });
    await tx.user.update({
      where: { id: userId },
      data: { firmId: target, firmOwner: !hasOwner },
    });
    if (u.firmId && u.firmOwner) await promoteNext(tx, u.firmId);
    return target;
  });
}

async function promoteNext(tx: Prisma.TransactionClient, firmId: number) {
  const next = await tx.user.findFirst({
    where: { firmId },
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (next) await tx.user.update({ where: { id: next.id }, data: { firmOwner: true } });
}

/** Mikado Deco nomme le titulaire du cabinet : un seul par cabinet. */
export async function setOwner(firmId: number, userId: number) {
  await db.$transaction(async (tx) => {
    const u = await tx.user.findFirst({ where: { id: userId, firmId } });
    if (!u) throw new FirmRefused("Cet architecte n'est pas dans le cabinet.");
    await tx.user.updateMany({ where: { firmId }, data: { firmOwner: false } });
    await tx.user.update({ where: { id: userId }, data: { firmOwner: true } });
  });
}

/** Cabinets pour les listes de choix de Mikado Deco. */
export async function listFirms() {
  const rows = await db.firm.findMany({
    where: { members: { some: {} } },
    select: {
      id: true,
      name: true,
      members: { select: { name: true }, orderBy: { createdAt: "asc" } },
    },
  });
  return rows
    .map((f) => ({
      id: f.id,
      label: f.name || `Cabinet de ${f.members[0]?.name ?? "?"}`,
      members: f.members.length,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
}
