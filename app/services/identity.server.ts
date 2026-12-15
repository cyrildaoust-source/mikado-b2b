import db from "../db.server";
import { audit } from "./audit-log.server";
import { KeyedError } from "../lib/keyed-error";
import { UserRefusal } from "../domain/refusal";

/**
 * Audit, constat 61 : un compte ouvert tout seul sur un numéro de TVA actif
 * n'a pas prouvé qu'il agit pour ce bureau. Il prépare ses devis, mais ne
 * publie pas de lien client, ne commande pas et ne contresigne pas tant que
 * Mikado Deco n'a pas confirmé le rattachement par un contact indépendant
 * (téléphone ou adresse du bureau trouvés ailleurs que dans la demande).
 */
export class IdentityPending extends KeyedError {
  constructor() {
    super(
      "Votre bureau est en cours de vérification par Mikado Pro. Vous pouvez préparer vos devis ; l'envoi au client et la commande s'ouvrent dès la confirmation.",
    );
  }
}

/** Le compte (ou le bureau qu'il a rejoint) est-il vérifié ? */
export async function identityVerified(userId: number) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      identityVerifiedAt: true,
      office: { select: { identityVerifiedAt: true } },
    },
  });
  if (!u) return false;
  if (u.role === "admin") return true;
  return Boolean(u.office ? u.office.identityVerifiedAt : u.identityVerifiedAt);
}

export async function requireVerifiedIdentity(userId: number | null | undefined) {
  if (!userId) return;
  if (!(await identityVerified(userId))) throw new IdentityPending();
}

/** Mikado Deco confirme le rattachement après un contact indépendant. */
export async function confirmIdentity(userId: number, actor: string | null) {
  const done = await db.user.updateMany({
    where: { id: userId, identityVerifiedAt: null },
    data: { identityVerifiedAt: new Date() },
  });
  if (done.count) await audit({ kind: "identity.verified", actor, ref: userId });
  return done.count === 1;
}

/**
 * Audit, constat 03 : un collègue que le bureau limite à la préparation ne
 * publie pas de lien client, ne commande pas et ne contresigne pas.
 */
export class CommitRefused extends KeyedError {
  constructor() {
    super(
      "Votre bureau vous permet de préparer et modifier les devis. L'envoi au client, la commande et la contresignature reviennent à un collègue habilité.",
    );
  }
}
export async function requireCommitRight(userId: number | null | undefined) {
  if (!userId) return;
  const u = await db.user.findUnique({ where: { id: userId }, select: { canCommit: true, active: true } });
  if (!u || !u.active || !u.canCommit) throw new CommitRefused();
}
