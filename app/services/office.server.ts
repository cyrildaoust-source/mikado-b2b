import { z } from "zod";
import db from "../db.server";
import { audit } from "./audit-log.server";
import { createInvite, normalizeEmail } from "./auth.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { APP_NAME } from "../domain/brand";
import { firstName } from "../domain/dashboard";
import { asLang, translate } from "../i18n/core";

export const OFFICE_MAX = 25;
export const OFFICE_INVITES_PER_DAY = 10;

export async function officeOwnerId(userId: number) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { officeId: true },
  });
  return u?.officeId ?? userId;
}

export async function officeMemberIds(userId: number) {
  const owner = await officeOwnerId(userId);
  const colleagues = await db.user.findMany({
    where: { officeId: owner },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  return [owner, ...colleagues.map((c) => c.id)];
}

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

export class OfficeRefused extends Error {}

const colleagueSchema = z.object({
  firstName: z.string().trim().min(1, "Indiquez son prénom.").max(80),
  lastName: z.string().trim().min(1, "Indiquez son nom.").max(80),
  email: z.string().trim().email("Indiquez une adresse e-mail valable.").max(250),
});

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
  return u as typeof u & { firm: { name: string; vat: string } };
}

export async function inviteColleague(userId: number, raw: Record<string, unknown>) {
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
    data: { name, email, role: "architect", officeId: owner.id, locale: owner.locale },
  });
  const mail = await sendColleagueInvite(owner, { id: colleague.id, email, firstName: input.firstName });
  await sendMail({
    to: [mikadoAlertEmail()],
    subject: `[${APP_NAME}] Collègue invité · compte n° ${colleague.id}`,
    text: [
      `${owner.name} a invité ${name} (${email}) dans son bureau ${owner.firm.name} (${owner.firm.vat}).`,
      `Pour retirer l'accès : ${appUrl()}/app/utilisateurs#compte-${colleague.id}`,
    ].join("\n"),
    idempotencyKey: `office-invite-alert-${colleague.id}`,
  }).catch((e) => console.error("[bureau] alerte", e));
  return { mailed: mail.sent, name };
}

type Owner = Awaited<ReturnType<typeof ownerOnly>>;
async function sendColleagueInvite(
  owner: Owner,
  colleague: { id: number; email: string; firstName: string },
) {
  const link = `${appUrl()}/invitation/${await createInvite(colleague.id)}`;
  const t = (src: string, v?: Record<string, string>) => translate(asLang(owner.locale), src, v);
  return sendMail({
    to: [colleague.email],
    subject: t("Invitation à rejoindre {app}", { app: APP_NAME }),
    text: [
      t("Bonjour {name},", { name: colleague.firstName }),
      "",
      t("{owner} vous invite à rejoindre {firm} sur {app}.", { owner: owner.name, firm: owner.firm.name, app: APP_NAME }),
      t("Choisissez votre mot de passe avec ce lien, valable 7 jours :"),
      link,
      "",
      t("Vos devis porteront le nom du bureau, et vos commandes comptent pour son statut."),
      "",
      "Mikado Pro",
    ].join("\n"),
    replyTo: mikadoAlertEmail(),
  });
}

export async function reinviteColleague(userId: number, colleagueId: number) {
  const owner = await ownerOnly(userId);
  const c = await db.user.findFirst({
    where: { id: colleagueId, officeId: owner.id, active: true, passwordHash: null },
    select: { id: true, email: true, name: true },
  });
  if (!c) throw new OfficeRefused("Ce collègue a déjà ouvert son accès.");
  const mail = await sendColleagueInvite(owner, { id: c.id, email: c.email, firstName: firstName(c.name) });
  return { mailed: mail.sent };
}

export async function setColleagueCommit(userId: number, colleagueId: number, canCommit: boolean) {
  const owner = await ownerOnly(userId);
  const done = await db.user.updateMany({
    where: { id: colleagueId, officeId: owner.id, active: true },
    data: { canCommit },
  });
  if (!done.count) throw new OfficeRefused("Ce collègue n'est plus dans le bureau.");
  await audit({ kind: "office.commit", actor: String(owner.id), ref: colleagueId, detail: { canCommit } });
}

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
    data: { active: false, sessionVersion: { increment: 1 } },
  });
  if (!done.count) throw new OfficeRefused("Ce collègue n'est plus dans le bureau.");
}
