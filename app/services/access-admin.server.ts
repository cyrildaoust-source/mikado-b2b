import db from "../db.server";
import type { ArchitectClass } from "../domain/dashboard";
import { audit } from "./audit-log.server";
import { authReady, createInvite, normalizeEmail, refusedAdmin } from "./auth.server";

/**
 * Écran « Accès » de Mikado Deco : statuts des architectes, création des
 * accès, type de compte, retrait. Chaque opération écrit son journal et rend
 * le message à afficher. La route lit le formulaire, ce module décide.
 */
export type AccessResult = { ok: string; token?: string } | { error: string };

type ClassData = Omit<ArchitectClass, "id">;
type Actor = string | null;
type AccessUser = NonNullable<Awaited<ReturnType<typeof findAccess>>>;

export async function createClass(actor: Actor, data: ClassData): Promise<AccessResult> {
  const made = await db.architectClass.create({ data });
  await audit({ kind: "class.create", actor, ref: made.id, detail: { discount: data.discountPercent, threshold: data.thresholdCentsExclVat } });
  return { ok: `Statut ${data.name} créé.` };
}

export async function updateClass(actor: Actor, id: number, data: ClassData): Promise<AccessResult> {
  const done = await db.architectClass.updateMany({ where: { id }, data });
  if (!done.count) return { error: "Statut introuvable." };
  await audit({ kind: "class.update", actor, ref: id, detail: { discount: data.discountPercent, threshold: data.thresholdCentsExclVat } });
  return { ok: `Statut ${data.name} enregistré.` };
}

export async function deleteClass(actor: Actor, id: number): Promise<AccessResult> {
  const done = await db.architectClass.deleteMany({ where: { id } });
  if (!done.count) return { error: "Statut introuvable." };
  await audit({ kind: "class.delete", actor, ref: id });
  return { ok: "Statut supprimé. Ses architectes suivent maintenant leur chiffre." };
}

export async function setUserClass(actor: Actor, id: number, classId: number | null): Promise<AccessResult> {
  if (classId !== null && !(await db.architectClass.findUnique({ where: { id: classId } })))
    return { error: "Statut ou accès introuvable." };
  const done = await db.user.updateMany({ where: { id }, data: { classId } });
  if (!done.count) return { error: "Accès introuvable." };
  await audit({ kind: "account.class", actor, ref: id, detail: { classId } });
  return { ok: "Statut enregistré." };
}

/** Nouvel accès architecte ou boutique, avec son lien d'activation (`token`). */
export async function createAccess(
  actor: Actor,
  input: { name: string; email: string; kind: "architect" | "house" },
): Promise<AccessResult> {
  const email = normalizeEmail(input.email);
  if (await db.user.findUnique({ where: { email } })) return { error: "Cet e-mail a déjà un accès." };
  const user = await db.user.create({
    data: {
      name: input.name,
      email,
      // Jamais de second administrateur depuis cet écran.
      role: "architect",
      house: input.kind === "house",
      // Créé par Mikado Deco : rattachement vérifié (constat 61).
      identityVerifiedAt: new Date(),
    },
  });
  await audit({ kind: "account.create", actor, ref: user.id, detail: { house: user.house } });
  return { ok: `Accès créé pour ${user.name}.`, token: await createInvite(user.id) };
}

export function findAccess(id: number) {
  return db.user.findUnique({ where: { id } });
}

/** Nouveau lien : activation, ou lien de secours qui remplace le mot de passe. */
export async function newAccessLink(actor: Actor, user: AccessUser): Promise<AccessResult> {
  if (refusedAdmin(user)) return { error: "Aucun lien pour un autre compte administrateur." };
  const mode = authReady(user) ? "recovery" : "activation";
  const token = await createInvite(user.id, mode);
  await audit({ kind: "account.invite-link", actor, ref: user.id, detail: { mode } });
  return { ok: `Nouveau lien pour ${user.name}. Les liens précédents ne fonctionnent plus.`, token };
}

/**
 * Type d'accès corrigé après coup (Cyril, 05/12/2026) : un compte créé en
 * architecte pour la boutique passe en compte boutique, et inversement. Les
 * devis déjà contresignés gardent leur facturation.
 */
export async function switchKind(actor: Actor, user: AccessUser): Promise<AccessResult> {
  if (user.role !== "architect") return { error: "Seul un accès architecte ou boutique change de type." };
  const toHouse = !user.house;
  if (toHouse && (user.officeId || (await db.user.count({ where: { officeId: user.id } }))))
    return {
      error: `${user.name} fait partie d'un bureau avec des collègues : un compte Mikado Studio n'en a pas.`,
    };
  // Constat 68 : les versions déjà publiées gardent leur débiteur figé.
  // Une acceptation qui attend la contresignature avec un débiteur lu sur
  // le compte (version ancienne) bloque le changement.
  const pending = await db.quoteDecision.count({
    where: { status: "accepted", quote: { ownerId: user.id }, revision: { debtor: null } },
  });
  if (pending)
    return {
      error: `${user.name} a ${pending} acceptation${pending > 1 ? "s" : ""} en attente de contresignature émise${pending > 1 ? "s" : ""} avant le figement du débiteur : faites-la${pending > 1 ? "s" : ""} contresigner ou rouvrir avant de changer le type.`,
    };
  await db.user.update({ where: { id: user.id }, data: { house: toHouse } });
  await audit({ kind: "account.kind", actor, ref: user.id, detail: { house: toHouse } });
  return {
    ok: `${
      toHouse
        ? `${user.name} est maintenant un compte Mikado Studio : sans remise pro, ses prochains devis sont facturés au client et partagés avec l'équipe Mikado Studio.`
        : `${user.name} est maintenant un accès architecte.`
    } Les versions déjà émises gardent leur facturation.`,
  };
}

/** Retire ou rouvre un accès. Retirer fait tomber les sessions ouvertes. */
export async function toggleAccess(actor: Actor, selfId: number | undefined, user: AccessUser): Promise<AccessResult> {
  if (user.id === selfId) return { error: "Vous ne pouvez pas retirer votre propre accès." };
  if (!user.active && refusedAdmin(user))
    return {
      error: "Ce compte administrateur ne peut pas être rouvert : seul le compte de Cyril ouvre cette interface.",
    };
  await db.user.update({
    where: { id: user.id },
    // Rouvrir le compte ne ranime pas un ancien cookie.
    data: user.active ? { active: false, sessionVersion: { increment: 1 } } : { active: true },
  });
  await audit({ kind: "account.active", actor, ref: user.id, detail: { active: !user.active } });
  return {
    ok: user.active ? `Accès retiré à ${user.name}. Ses devis sont conservés.` : `Accès rouvert pour ${user.name}.`,
  };
}
