import type { FormFields } from "../domain/form-value";
import { z } from "zod";
import db from "../db.server";
import { audit } from "./audit-log.server";
import { createInvite, normalizeEmail } from "./auth.server";
import { appUrl, mikadoAlertEmail, sendMail, shortSenderName } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { APP_NAME } from "../domain/brand";
import { firstName } from "../domain/dashboard";
import { asLang, translate } from "../i18n/core";
import { KeyedError } from "../lib/keyed-error";

/**
 * Bureau partagé (Cyril, 03/12/2026). La personne qui crée le bureau en tient
 * la fiche (nom, adresse, numéro d'entreprise, logo) et invite ses collègues.
 * Un collègue invité porte `officeId` = l'identifiant de cette personne : il
 * signe ses devis au nom du bureau, et le chiffre de tout le bureau fait le
 * statut de chacun. Une autre structure, à un autre numéro, vient par le
 * parrainage.
 */

/** Plus de collègues que cela : Mikado Deco s'en occupe. */
export const OFFICE_MAX = 25;
/** Invitations par bureau sur 24 heures. */
export const OFFICE_INVITES_PER_DAY = 10;

/** Identifiant de la personne qui tient le bureau de ce compte. */
export async function officeOwnerId(userId: number) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { officeId: true },
  });
  return u?.officeId ?? userId;
}

/** Tous les comptes du bureau, la personne qui l'a créé d'abord. */
export async function officeMemberIds(userId: number) {
  const owner = await officeOwnerId(userId);
  const colleagues = await db.user.findMany({
    where: { officeId: owner },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  return [owner, ...colleagues.map((c) => c.id)];
}

/** Rattachement de chaque compte à son bureau, pour les listes de Mikado Deco. */
export async function officeMap() {
  const rows = await db.user.findMany({
    where: { officeId: { not: null } },
    select: { id: true, officeId: true },
  });
  return new Map(rows.map((r) => [r.id, r.officeId!]));
}

export async function officeTeam(userId: number) {
  const owner = await officeOwnerId(userId);
  const users = await db.user.findMany({
    where: { OR: [{ id: owner }, { officeId: owner }] },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      passwordHash: true,
      lastLoginAt: true,
      createdAt: true,
      canCommit: true,
    },
  });
  return {
    ownerId: owner,
    isOwner: owner === userId,
    // La personne qui a créé le bureau d'abord, puis les collègues par ancienneté.
    members: [
      ...users.filter((u) => u.id === owner),
      ...users.filter((u) => u.id !== owner),
    ].map(({ passwordHash, ...u }) => ({
      ...u,
      owner: u.id === owner,
      me: u.id === userId,
      ready: !!passwordHash,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      createdAt: u.createdAt.toISOString(),
    })),
  };
}
export type OfficeTeam = Awaited<ReturnType<typeof officeTeam>>;

export class OfficeRefused extends KeyedError {}

const colleagueSchema = z.object({
  firstName: z.string().trim().min(1, "Indiquez son prénom.").max(80),
  lastName: z.string().trim().min(1, "Indiquez son nom.").max(80),
  email: z.string().trim().email("Indiquez une adresse e-mail valable.").max(250),
});

/** Seule la personne qui a créé le bureau invite et retire ses collègues. */
async function ownerOnly(userId: number) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      role: true,
      house: true,
      active: true,
      officeId: true,
      locale: true,
      email: true,
      firm: { select: { name: true, vat: true } },
    },
  });
  if (!u || !u.active || u.role !== "architect" || u.house)
    throw new OfficeRefused("Seul un compte architecte invite des collègues.");
  if (u.officeId)
    throw new OfficeRefused("Seule la personne qui a créé le bureau invite des collègues.");
  if (!u.firm?.name || !u.firm.vat)
    throw new OfficeRefused(
      "Complétez d'abord le nom du bureau et son numéro d'entreprise.",
    );
  // SAFETY: la requête ne garde que les comptes avec un bureau.
  return u as typeof u & { firm: { name: string; vat: string } };
}

/**
 * Invite un collègue dans le bureau : son compte est créé tout de suite, relié
 * au bureau, et il reçoit un lien pour choisir son mot de passe (7 jours). Le
 * lien n'est envoyé qu'à son adresse (constat 63) : si l'e-mail ne part pas,
 * l'invitant renvoie l'invitation.
 */
export async function inviteColleague(userId: number, raw: FormFields) {
  const owner = await ownerOnly(userId);
  const input = colleagueSchema.parse(raw);
  const email = normalizeEmail(input.email);
  const name = `${input.firstName} ${input.lastName}`;
  const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (exists)
    throw new OfficeRefused(
      "Cette adresse a déjà un accès. Écrivez à Mikado Pro pour la rattacher à votre bureau.",
    );
  const count = await db.user.count({ where: { officeId: owner.id } });
  if (count >= OFFICE_MAX)
    throw new OfficeRefused("Votre bureau est complet. Écrivez à Mikado Pro.");
  const recent = await db.user.count({
    where: { officeId: owner.id, createdAt: { gte: new Date(Date.now() - 86400_000) } },
  });
  if (recent >= OFFICE_INVITES_PER_DAY)
    throw new OfficeRefused("Trop d'invitations aujourd'hui. Réessayez demain.");
  const colleague = await db.user.create({
    // Le collègue ouvre l'application dans la langue de son bureau (13/12/2026).
    data: { name, email, role: "architect", officeId: owner.id, locale: owner.locale },
  });
  const mail = await sendColleagueInvite(owner, { id: colleague.id, email, firstName: input.firstName });
  await sendMail({
    to: [mikadoAlertEmail()],
    subject: `[${APP_NAME}] Collègue invité · compte n° ${colleague.id}`,
    text: [
      `${owner.name} a invité ${name} (${email}) dans son bureau ${owner.firm.name} (${owner.firm.vat}).`,
      `Pour retirer l'accès : ${appUrl()}/app/utilisateurs?compte=${colleague.id}#compte-${colleague.id}`,
    ].join("\n"),
    idempotencyKey: `office-invite-alert-${colleague.id}`,
  }).catch((e) => console.error("[bureau] alerte", e));
  // Constat 63 : le lien ne part qu'au collègue, jamais à l'écran de l'invitant.
  return { mailed: mail.sent, name };
}

type Owner = Awaited<ReturnType<typeof ownerOnly>>;
/** L'invitation, envoyée à l'adresse du collègue seulement. */
async function sendColleagueInvite(
  owner: Owner,
  colleague: { id: number; email: string; firstName: string },
) {
  const link = `${appUrl()}/invitation/${await createInvite(colleague.id)}`;
  // Dans la langue de l'invitant : celle de son bureau.
  const lang = asLang(owner.locale);
  const t = (src: string, v?: Record<string, string>) => translate(lang, src, v);
  const title = t("{owner} vous invite sur {app}", { owner: owner.name, app: APP_NAME });
  return sendMail({
    to: [colleague.email],
    subject: title,
    // Une réponse va à l'invitant, pas à Mikado Deco (audit du 15/12/2026).
    replyTo: owner.email || mikadoAlertEmail(),
    ...renderMail({
      lang,
      preheader: t("Lien valable 7 jours."),
      title,
      lead: `${t("Bonjour {name},", { name: colleague.firstName })} ${t("vous rejoignez le bureau {firm}. Vos devis porteront son nom.", { firm: shortSenderName(owner.firm.name) })}`,
      blocks: [
        { kind: "button", label: t("Choisir mon mot de passe"), href: link },
        { kind: "note", text: t("Lien valable 7 jours.") },
      ],
    }),
  });
}

/** Nouveau lien pour un collègue qui n'a pas encore choisi son mot de passe. */
export async function reinviteColleague(userId: number, colleagueId: number) {
  const owner = await ownerOnly(userId);
  const c = await db.user.findFirst({
    where: { id: colleagueId, officeId: owner.id, active: true, passwordHash: null },
    select: { id: true, email: true, name: true },
  });
  if (!c) throw new OfficeRefused("Ce collègue a déjà ouvert son accès.");
  // Nouveau lien envoyé au collègue ; l'ancien est fermé par createInvite.
  const mail = await sendColleagueInvite(owner, { id: c.id, email: c.email, firstName: firstName(c.name) });
  return { mailed: mail.sent };
}

/**
 * Retire un collègue du bureau : son accès est coupé, ses devis restent.
 * Mikado Deco peut le rouvrir depuis « Accès ».
 */
/** Constat 03 : la personne qui a créé le bureau règle le droit d'engager. */
export async function setColleagueCommit(userId: number, colleagueId: number, canCommit: boolean) {
  const owner = await ownerOnly(userId);
  const done = await db.user.updateMany({
    where: { id: colleagueId, officeId: owner.id, active: true },
    data: { canCommit },
  });
  if (!done.count) throw new OfficeRefused("Ce collègue n'est plus dans le bureau.");
  await audit({ kind: "office.commit", actor: String(owner.id), ref: colleagueId, detail: { canCommit } });
}

/**
 * Constat 03 : reprise des dossiers (congés, départ). Les devis d'un membre
 * passent à un autre membre actif du bureau ; les signatures déjà posées
 * gardent leur auteur.
 */
export async function transferQuotes(userId: number, fromId: number, toId: number) {
  const owner = await ownerOnly(userId);
  if (fromId === toId) throw new OfficeRefused("Choisissez un autre membre du bureau.");
  const members = await db.user.findMany({
    where: { id: { in: [fromId, toId] }, OR: [{ id: owner.id }, { officeId: owner.id }] },
    select: { id: true, active: true },
  });
  const from = members.find((m) => m.id === fromId);
  const to = members.find((m) => m.id === toId);
  if (!from || !to) throw new OfficeRefused("Ces comptes ne sont pas dans votre bureau.");
  if (!to.active) throw new OfficeRefused("Le compte qui reprend les devis doit être actif.");
  const done = await db.quote.updateMany({ where: { ownerId: fromId }, data: { ownerId: toId } });
  await audit({ kind: "office.transfer", actor: String(owner.id), ref: fromId, detail: { to: toId, quotes: done.count } });
  return done.count;
}

export async function removeColleague(userId: number, colleagueId: number) {
  const owner = await ownerOnly(userId);
  const done = await db.user.updateMany({
    where: { id: colleagueId, officeId: owner.id, active: true },
    // Les sessions ouvertes tombent : rouvrir le compte ne les ranime pas.
    data: { active: false, sessionVersion: { increment: 1 } },
  });
  if (!done.count) throw new OfficeRefused("Ce collègue n'est plus dans le bureau.");
}
