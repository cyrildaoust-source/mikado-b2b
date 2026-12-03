import { z } from "zod";
import db from "../db.server";
import { officeOwnerId } from "./office.server";

/** Fiche du bureau : l'identité que verra le client sur la proposition. */
export const firmSchema = z.object({
  name: z.string().trim().max(150),
  address: z.string().trim().max(500),
  vat: z
    .string()
    .trim()
    .max(20)
    .transform((v) => v.toUpperCase().replace(/[\s.]/g, "")),
  phone: z.string().trim().max(40),
  email: z.union([z.literal(""), z.string().trim().email().max(250)]),
  website: z.string().trim().max(250),
});
export type Firm = z.infer<typeof firmSchema> & {
  hasLogo: boolean;
  /** Faux quand le numéro d'entreprise n'a pas de TVA active (indépendant en franchise). */
  vatActive: boolean;
  version: number;
};

export const LOGO_MAX = 1_000_000;

const empty = { name: "", address: "", vat: "", phone: "", email: "", website: "" };

/**
 * Fiche du bureau d'un compte : la sienne, ou celle de la personne qui a créé
 * le bureau qu'il a rejoint (Cyril, 03/12/2026).
 */
export async function getFirm(userId: number): Promise<Firm> {
  const f = await db.firmProfile.findUnique({
    where: { userId: await officeOwnerId(userId) },
    select: {
      name: true,
      address: true,
      vat: true,
      phone: true,
      email: true,
      website: true,
      vatActive: true,
      logoMime: true,
      updatedAt: true,
    },
  });
  if (!f) return { ...empty, hasLogo: false, vatActive: true, version: 0 };
  const { logoMime, updatedAt, ...rest } = f;
  return { ...rest, hasLogo: !!logoMime, version: updatedAt.getTime() };
}

const REQUIRED = [
  ["name", "le nom du bureau"],
  ["address", "l'adresse"],
  ["vat", "le numéro d'entreprise"],
] as const;

/** Champs manquants pour qu'une proposition puisse porter le nom du bureau. */
export function firmMissing(f: Pick<Firm, "name" | "address" | "vat">) {
  return REQUIRED.filter(([k]) => !f[k]).map(([, label]) => label);
}

/** Les mêmes, par nom de champ du formulaire « Mon bureau ». */
export function firmMissingFields(f: Pick<Firm, "name" | "address" | "vat">) {
  return REQUIRED.filter(([k]) => !f[k]).map(([k]) => k);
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
  raw: unknown,
  {
    lockIdentity = false,
    vatActive,
  }: { lockIdentity?: boolean; vatActive?: boolean } = {},
) {
  userId = await officeOwnerId(userId);
  const data: z.infer<typeof firmSchema> & { vatActive?: boolean } =
    firmSchema.parse(raw);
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
