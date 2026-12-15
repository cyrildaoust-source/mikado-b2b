import { professionLabel } from "../domain/practice";
import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import {
  createInvite,
  normalizeEmail,
  refusedAdmin,
  retireOtherAdmins,
} from "../services/auth.server";
import { readForm } from "../services/form.server";
import { confirmIdentity } from "../services/identity.server";
import { audit } from "../services/audit-log.server";
import { purgeAllowed, purgeQuotes, PurgeRefused, resetPro } from "../services/purge.server";
import { PURGE_WORD, RESET_WORD } from "../domain/purge";
import { acceptedHistory, byOffice, listClasses } from "../services/classes.server";
import { officeMap } from "../services/office.server";
import { loyaltyStatus, percent } from "../domain/dashboard";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { withFullName } from "../domain/person";
import { publicError, publicMessage } from "../services/errors.server";
import { Champ, useVerification } from "../components/form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../domain/form-messages";
import { publishStatusAfter } from "../services/program-status.server";
import { useConfirmation } from "../components/Confirmation";
import { voirPlus, type Tranche } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";

export const meta = () => [{ title: pageTitle("Accès") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // Un seul compte administrateur : tout autre est désactivé (Cyril, 03/12/2026).
  await retireOtherAdmins();
  const users = await db.user.findMany({
    // Les plus récents d'abord : avec « Voir plus », un compte qu'on vient
    // d'inviter reste en haut de la première tranche (14/12/2026).
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      house: true,
      active: true,
      lastLoginAt: true,
      passwordHash: true,
      identityVerifiedAt: true,
      officeId: true,
      classId: true,
      createdAt: true,
      practice: {
        select: { profession: true, professionOther: true, completedAt: true },
      },
    },
  });
  const now = new Date();
  const [classes, raw, offices, unsent] = await Promise.all([
    listClasses(),
    acceptedHistory(c.shop, null, now),
    officeMap(),
    // Constat 88 : liens de bienvenue qui ne sont pas partis.
    db.auditLog.findMany({ where: { kind: "welcome.failed" }, select: { ref: true } }),
  ]);
  const failed = new Set(unsent.map((l) => Number(l.ref)));
  // Statut par bureau : un collègue a le statut et le chiffre de son bureau.
  const history = byOffice(raw, offices, users.map((u) => u.id));
  const ownerOf = (id: number) => offices.get(id) ?? id;
  const byId = new Map(users.map((u) => [u.id, u]));
  const rows = users.map(({ passwordHash, createdAt, identityVerifiedAt, officeId, practice, ...u }) => {
      const head = byId.get(ownerOf(u.id));
      const status = loyaltyStatus(
        classes,
        head?.classId ?? u.classId,
        history.get(u.id) || [],
        head?.createdAt ?? createdAt,
        now,
      );
      return {
        ...u,
        /** Bureau rejoint : le nom de la personne qui l'a créé. */
        officeOf: offices.has(u.id) ? (head?.name ?? null) : null,
        ready: !!passwordHash,
        // Profession et questionnaire (Cyril, 13/12/2026).
        profession: practice?.profession
          ? professionLabel(practice.profession, practice.professionOther)
          : null,
        practiceDone: Boolean(practice?.completedAt),
        welcomeFailed: !passwordHash && failed.has(u.id),
        // Constat 61 : un collègue suit la vérification de son bureau.
        toVerify:
          u.role !== "admin" &&
          !(officeId ? byId.get(officeId)?.identityVerifiedAt : identityVerifiedAt),
        volume: status.volume,
        current: status.current,
        guarantee: status.guarantee,
      };
    });
  // Deux listes paginées (« Voir plus ») : les accès, et le statut des architectes.
  const url = new URL(request.url);
  const architects = rows.filter((u) => u.role !== "admin" && !u.house && u.active);
  return {
    // Lien d'un e-mail (`?compte=12#compte-12`) : la tranche du compte est là.
    users: voirPlus(url, "comptes").cut(
      rows,
      rows.length,
      (u) => u.id === Number(url.searchParams.get("compte")),
    ),
    architects: voirPlus(url, "statuts").cut(architects, architects.length),
    classes,
    me: c.user?.id ?? null,
    // Constat 46 : les effacements n'existent pas en production.
    purge: purgeAllowed(),
  };
}

const newUser = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(250),
  // Type d'accès : architecte, compte boutique de Mikado Deco (fait des devis,
  // facturés au client) ou équipe (tableau de bord, règle l'outil).
  kind: z.enum(["architect", "house"]).default("architect"),
});

// L'adresse de la page ouverte : un lien créé sur une Preview mène à cette Preview.
function inviteUrl(request: Request, token: string) {
  return `${new URL(request.url).origin}/invitation/${token}`;
}

const classInput = z.object({
  name: z.string().trim().min(1).max(60),
  // Saisie belge : « 12,5 » comme « 12.5 ».
  discount: z.coerce.number().min(0).max(100),
  threshold: z.coerce.number().min(0).max(100000000),
});
function readClass(form: FormData) {
  const raw = (k: string) =>
    String(form.get(k) ?? "")
      .replace(/\s/g, "")
      .replace(",", ".");
  return classInput.safeParse({
    name: form.get("name"),
    discount: raw("discount"),
    threshold: raw("threshold") || "0",
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    intent = String(form.get("intent"));
  if (intent === "class-create" || intent === "class-update") {
    const parsed = readClass(form);
    if (!parsed.success)
      return { error: "Vérifiez le nom, la remise (0 à 100 %) et le palier." };
    const data = {
      name: parsed.data.name,
      discount: parsed.data.discount,
      threshold: Math.round(parsed.data.threshold * 100),
    };
    if (intent === "class-create") {
      const made = await db.architectClass.create({ data });
      await audit({ kind: "class.create", actor: c.actor, ref: made.id, detail: { discount: data.discount, threshold: data.threshold } });
      return { ok: `Statut ${data.name} créé.` };
    }
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Statut introuvable." };
    const done = await db.architectClass.updateMany({ where: { id }, data });
    if (done.count)
      await audit({ kind: "class.update", actor: c.actor, ref: id, detail: { discount: data.discount, threshold: data.threshold } });
    return done.count
      ? { ok: `Statut ${data.name} enregistré.` }
      : { error: "Statut introuvable." };
  }
  if (intent === "class-delete") {
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Statut introuvable." };
    const done = await db.architectClass.deleteMany({ where: { id } });
    if (done.count) await audit({ kind: "class.delete", actor: c.actor, ref: id });
    return done.count
      ? {
          ok: "Statut supprimé. Ses architectes suivent maintenant leur chiffre.",
        }
      : { error: "Statut introuvable." };
  }
  if (intent === "purge-quotes") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== PURGE_WORD)
      return { error: `Recopiez ${PURGE_WORD} pour confirmer.` };
    let n: number;
    try {
      n = await purgeQuotes(c.shop, c.actor);
    } catch (e) {
      if (e instanceof PurgeRefused) return publicError(e, "purge");
      throw e;
    }
    return {
      ok: n
        ? `${n} devis supprimé${n > 1 ? "s" : ""}. La numérotation repart à zéro.`
        : "Il n'y avait aucun devis.",
    };
  }
  if (intent === "reset") {
    if (String(form.get("confirm") || "").trim().toUpperCase() !== RESET_WORD)
      return { error: `Recopiez ${RESET_WORD} pour confirmer.` };
    try {
      const r = await resetPro(c.shop, c.actor);
      return {
        ok: `Effacé : ${r.quotes} devis${r.shopify ? ` (dont ${r.shopify} déjà passés en commande Shopify, qui restent dans Shopify)` : ""}, ${r.users} accès, ${r.firms} fiches bureau, ${r.requests} demandes d'accès. Il ne reste que le compte de l'équipe.`,
      };
    } catch (e) {
      return { error: publicMessage(e, "reset") };
    }
  }
  if (intent === "user-class") {
    const id = Number(form.get("id")),
      raw = String(form.get("classId") || ""),
      classId = raw ? Number(raw) : null;
    if (
      !Number.isSafeInteger(id) ||
      (classId !== null &&
        !(await db.architectClass.findUnique({ where: { id: classId } })))
    )
      return { error: "Statut ou accès introuvable." };
    const done = await db.user.updateMany({ where: { id }, data: { classId } });
    if (done.count) await audit({ kind: "account.class", actor: c.actor, ref: id, detail: { classId } });
    if (done.count) publishStatusAfter(c.shop, c.admin, { userId: id });
    return done.count
      ? { ok: "Statut enregistré." }
      : { error: "Accès introuvable." };
  }
  if (intent === "create") {
    const parsed = newUser.safeParse(withFullName(Object.fromEntries(form)));
    if (!parsed.success) return { error: "Vérifiez le prénom, le nom et l'e-mail." };
    const email = normalizeEmail(parsed.data.email);
    if (await db.user.findUnique({ where: { email } }))
      return { error: "Cet e-mail a déjà un accès." };
    const user = await db.user.create({
      data: {
        name: parsed.data.name,
        email,
        // Jamais de second administrateur depuis cet écran.
        role: "architect",
        house: parsed.data.kind === "house",
        // Créé par Mikado Deco : rattachement vérifié (constat 61).
        identityVerifiedAt: new Date(),
      },
    });
    await audit({ kind: "account.create", actor: c.actor, ref: user.id, detail: { house: user.house } });
    return {
      ok: `Accès créé pour ${user.name}.`,
      link: inviteUrl(request, await createInvite(user.id)),
    };
  }
  const id = Number(form.get("id"));
  const user = Number.isSafeInteger(id)
    ? await db.user.findUnique({ where: { id } })
    : null;
  if (!user) return { error: "Accès introuvable." };
  if (intent === "invite" && refusedAdmin(user))
    return { error: "Aucun lien pour un autre compte administrateur." };
  if (intent === "invite") {
    const mode = user.passwordHash ? "recovery" : "activation";
    // Compte déjà activé : lien de secours, qui remplace le mot de passe.
    const link = inviteUrl(request, await createInvite(user.id, mode));
    await audit({ kind: "account.invite-link", actor: c.actor, ref: user.id, detail: { mode } });
    return {
      ok: `Nouveau lien pour ${user.name}. Les liens précédents ne fonctionnent plus.`,
      link,
    };
  }
  // Type d'accès corrigé après coup (Cyril, 05/12/2026) : un compte créé en
  // architecte pour la boutique passe en compte boutique, et inversement. Les
  // devis déjà contresignés gardent leur facturation.
  if (intent === "kind") {
    if (user.role !== "architect")
      return { error: "Seul un accès architecte ou boutique change de type." };
    const toHouse = !user.house;
    if (
      toHouse &&
      (user.officeId || (await db.user.count({ where: { officeId: user.id } })))
    )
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
    await db.user.update({ where: { id }, data: { house: toHouse } });
    await audit({ kind: "account.kind", actor: c.actor, ref: user.id, detail: { house: toHouse } });
    return {
      ok: `${
        toHouse
          ? `${user.name} est maintenant un compte Mikado Studio : sans remise pro, ses prochains devis sont facturés au client et partagés avec l'équipe Mikado Studio.`
          : `${user.name} est maintenant un accès architecte.`
      } Les versions déjà émises gardent leur facturation.`,
    };
  }
  if (intent === "verify") {
    if (user.role === "admin") return { error: "Rien à vérifier pour l'équipe." };
    const done = await confirmIdentity(user.officeId ?? user.id, c.actor);
    return done
      ? { ok: `Bureau de ${user.name} confirmé : envoi au client et commande ouverts.` }
      : { error: "Ce bureau était déjà confirmé." };
  }
  if (intent === "toggle") {
    if (user.id === c.user?.id)
      return { error: "Vous ne pouvez pas retirer votre propre accès." };
    if (!user.active && refusedAdmin(user))
      return {
        error:
          "Ce compte administrateur ne peut pas être rouvert : seul le compte de Cyril ouvre cette interface.",
      };
    await db.user.update({
      where: { id },
      // Retirer l'accès fait tomber les sessions ouvertes : rouvrir le compte
      // ne ranime pas un ancien cookie.
      data: user.active
        ? { active: false, sessionVersion: { increment: 1 } }
        : { active: true },
    });
    await audit({ kind: "account.active", actor: c.actor, ref: id, detail: { active: !user.active } });
    return {
      ok: user.active
        ? `Accès retiré à ${user.name}. Ses devis sont conservés.`
        : `Accès rouvert pour ${user.name}.`,
    };
  }
  return { error: "Action inconnue." };
}

export default function Users() {
  const { users: accounts, architects, me, classes, purge } = useLoaderData<typeof loader>();
  const users = accounts.items;
  const result = useActionData<typeof action>();
  const invite = useVerification();
  const { guardClick, dialog } = useConfirmation();
  // Le mot recopié ne reste pas dans le champ après l'envoi.
  const purgeForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (result) purgeForm.current?.reset();
  }, [result]);
  // Le message (et le lien d'invitation) est en haut de page : on y revient
  // après chaque action, sinon il reste hors de l'écran sur téléphone.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);
  return (
    <main className="workspace">
      <header className="list-header">
        <div>
          <h1>Accès</h1>
          <p>Les personnes qui peuvent ouvrir l'outil pro.</p>
        </div>
      </header>
      <div ref={feedback}>
      {result && "error" in result && (
        <p role="alert" className="error">
          {result.error}
        </p>
      )}
      {result && "ok" in result && (
        <div role="status" className="success">
          <p>{result.ok}</p>
          {"link" in result && result.link && (
            <>
              <p>
                Envoyez-lui ce lien vous-même (e-mail ou WhatsApp). Il sert une
                seule fois, pendant 7 jours, pour choisir son mot de passe :
              </p>
              <div className="invite-link">
                <input
                  readOnly
                  aria-label="Lien d'invitation"
                  value={result.link}
                  onFocus={(e) => e.target.select()}
                />
                <CopyButton text={result.link} />
              </div>
            </>
          )}
        </div>
      )}
      </div>
      <div className="list-card">
        {users.length > 0 ? (
          <table className="quote-table user-table">
            <thead>
              <tr>
                <th>Personne</th>
                <th>Rôle</th>
                <th>État</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} id={`compte-${u.id}`} className={u.active ? undefined : "is-off"}>
                  <td>
                    <span className="user-name">
                      {u.name}
                      {u.id === me && <span className="muted"> · vous</span>}
                    </span>
                    <small>{u.email}</small>
                    {u.profession && <small>{u.profession}</small>}
                    {u.officeOf && (
                      <small className="muted">Bureau de {u.officeOf}</small>
                    )}
                  </td>
                  <td>
                    {u.role === "admin" ? (
                      "Administrateur"
                    ) : u.house ? (
                      "Compte Mikado Studio"
                    ) : (
                      <>
                        Architecte
                        <small>
                          <Link to={`/app/cabinet?compte=${u.id}`}>
                            Fiche bureau
                          </Link>
                        </small>
                        <small>
                          <Link to={`/app/pratique?compte=${u.id}`}>
                            {u.practiceDone ? "Pratique" : "Pratique (pas remplie)"}
                          </Link>
                        </small>
                      </>
                    )}
                  </td>
                  <td>
                    <UserState user={u} />
                    {u.toVerify && (
                      <s-badge tone="warning">Bureau à vérifier</s-badge>
                    )}
                    {u.welcomeFailed && (
                      <s-badge tone="critical">E-mail du lien non parti</s-badge>
                    )}
                  </td>
                  <td className="row-actions">
                    {(u.active || u.id !== me) && (
                      <Form method="post">
                        <input type="hidden" name="id" value={u.id} />
                        {u.toVerify && u.active && (
                          <button
                            name="intent"
                            value="verify"
                            onClick={guardClick({
                              title: `Confirmer que ${u.name} agit pour ce bureau ?`,
                              detail:
                                "Faites-le après un contact indépendant de la demande (téléphone ou adresse du bureau trouvés ailleurs).",
                              confirm: "Confirmer le bureau",
                            })}
                          >
                            Confirmer le bureau
                          </button>
                        )}
                        {u.active && (
                          <button name="intent" value="invite">
                            Nouveau lien
                          </button>
                        )}
                        {u.role !== "admin" && u.active && (
                          <button
                            name="intent"
                            value="kind"
                            onClick={guardClick(
                              u.house
                                ? {
                                    title: `Passer ${u.name} en accès architecte ?`,
                                    detail:
                                      "Ses prochains devis seront facturés au bureau, avec sa remise pro.",
                                    confirm: "Passer en accès architecte",
                                  }
                                : {
                                    title: `Passer ${u.name} en compte Mikado Studio ?`,
                                    detail:
                                      "Plus de remise pro : ses prochains devis seront facturés directement au client, et l'équipe Mikado Studio verra ses devis.",
                                    confirm: "Passer en compte Mikado Studio",
                                  },
                            )}
                          >
                            {u.house ? "Passer en architecte" : "Passer en compte Mikado Studio"}
                          </button>
                        )}
                        {u.id !== me && (
                          <button
                            name="intent"
                            value="toggle"
                            className={u.active ? "danger" : undefined}
                            // Retrait immédiat : on demande confirmation.
                            onClick={
                              u.active
                                ? guardClick({
                                    title: `Retirer l'accès de ${u.name} ?`,
                                    detail:
                                      "Ses devis sont conservés et l'accès peut être rouvert.",
                                    confirm: "Retirer l'accès",
                                    danger: true,
                                  })
                                : undefined
                            }
                          >
                            {u.active ? "Retirer l'accès" : "Rouvrir l'accès"}
                          </button>
                        )}
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty-state">
            <h2>Aucun accès pour l'instant</h2>
            <p>Ajoutez une première personne ci-dessous.</p>
          </div>
        )}
        <VoirPlus page={accounts} />
      </div>
      <div className="list-card">
        {/* La clé vide le formulaire une fois l'accès créé. */}
        <Form method="post" className="user-form" key={users.length} {...invite.props}>
          <h2>Ajouter une personne</h2>
          <p className="muted form-consigne">
            Prénom, nom et adresse e-mail sont obligatoires. La personne
            complète le reste en ouvrant son invitation.
          </p>
          <Champ label="Prénom" requis erreur={invite.erreurs.firstName}>
            <input
              name="firstName"
              required
              maxLength={70}
              autoComplete="off"
              data-requis="Indiquez le prénom."
            />
          </Champ>
          <Champ label="Nom" requis erreur={invite.erreurs.lastName}>
            <input
              name="lastName"
              required
              maxLength={70}
              autoComplete="off"
              data-requis="Indiquez le nom."
            />
          </Champ>
          <Champ
            label="Adresse e-mail professionnelle"
            requis
            erreur={invite.erreurs.email}
            aide="Exemple : nom@cabinet.be. Le lien d'invitation est lié à cette adresse."
          >
            <input
              name="email"
              type="email"
              inputMode="email"
              required
              maxLength={250}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              pattern={EMAIL_PATTERN}
              data-requis="Indiquez l'adresse e-mail, comme nom@cabinet.be."
              data-format={EMAIL_MESSAGE}
            />
          </Champ>
          <Champ label="Type d'accès">
            <select name="kind" defaultValue="architect">
              <option value="architect">Architecte</option>
              <option value="house">
                Compte Mikado Studio (devis communs à l'équipe, facturés au client)
              </option>
            </select>
          </Champ>
          <button className="primary" name="intent" value="create">
            Créer l'accès
          </button>
          <p className="user-form-help">
            L'architecte voit ses propres devis et démarre au palier ouvert dès
            l'inscription (chiffre 0 €). Les comptes Mikado Studio sont l'équipe
            de Mikado Deco : ils voient et contresignent les devis les uns des
            autres. Utilisez une autre adresse que celle du compte admin. Un lien d'invitation est créé, à envoyer vous-même.
          </p>
        </Form>
      </div>
      <Classes
        classes={classes}
        architects={architects}
      />
      {purge && (
        <>
          <section className="list-card danger-card" aria-labelledby="purge-title">
            <h2 id="purge-title">Vider tous les devis</h2>
            <p className="muted">
              Supprime définitivement tous les devis, de tous les architectes, avec
              leurs versions, liens client, acceptations et mood boards. Les
              commandes déjà créées dans Shopify ne sont pas touchées. À faire une
              seule fois, avant le lancement.
            </p>
            <Form method="post" className="danger-form" ref={purgeForm}>
              <label>
                Recopiez {PURGE_WORD} pour confirmer
                <input name="confirm" autoComplete="off" required />
              </label>
              <button className="danger" name="intent" value="purge-quotes">
                Supprimer tous les devis
              </button>
            </Form>
          </section>
          <section className="list-card danger-card" aria-labelledby="reset-title">
            <h2 id="reset-title">Repartir de zéro</h2>
            <p className="muted">
              Supprime définitivement tous les devis et tous les accès, sauf le
              compte de l'équipe Mikado Deco : architectes, comptes Mikado Studio,
              collègues, fiches bureau, invitations et demandes d'accès. Shopify
              n'est pas touché. Téléchargez d'abord la sauvegarde.
            </p>
            <p>
              <a className="button" href="/app/utilisateurs/sauvegarde" download>
                Télécharger la sauvegarde
              </a>
            </p>
            <Form method="post" className="danger-form">
              <label>
                Recopiez {RESET_WORD} pour confirmer
                <input name="confirm" autoComplete="off" required />
              </label>
              <button className="danger" name="intent" value="reset">
                Tout effacer sauf l'équipe
              </button>
            </Form>
          </section>
        </>
      )}
      {dialog}
    </main>
  );
}

function UserState({
  user,
}: {
  user: { active: boolean; ready: boolean; lastLoginAt: string | Date | null };
}) {
  if (!user.active) return <s-badge tone="critical">Accès retiré</s-badge>;
  if (!user.ready) return <s-badge>Invitation en attente</s-badge>;
  return (
    <s-badge tone="success">
      {user.lastLoginAt
        ? `Connecté le ${new Date(user.lastLoginAt).toLocaleDateString("fr-BE")}`
        : "Prêt"}
    </s-badge>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        const field = e.currentTarget.parentElement?.querySelector("input");
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {
          // Presse-papiers refusé : le lien est sélectionné, prêt à copier.
          setDone(false);
          field?.select();
        }
      }}
    >
      {done ? "Lien copié" : "Copier le lien"}
    </button>
  );
}

type ClassRow = {
  id: number;
  name: string;
  discount: number;
  threshold: number;
};

/** Classes d'architectes et classe de chacun. */
const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

function Classes({
  classes,
  architects,
}: {
  classes: ClassRow[];
  architects: Tranche<{
    id: number;
    name: string;
    classId: number | null;
    volume: number;
    current: ClassRow | null;
    guarantee: { until: string; keep: number; soon: boolean } | null;
  }>;
}) {
  const euros = (c: number) => String(Math.round(c / 100));
  const { guardClick, dialog } = useConfirmation();
  return (
    <>
      {dialog}
      <section className="list-card class-card" aria-labelledby="classes-title">
        <div className="class-head">
          <h2 id="classes-title">Statuts et remises</h2>
          <p>
            Chaque architecte voit sa remise et la suivante sur son accueil. Son
            statut est le plus haut entre celui choisi plus bas et celui que
            son chiffre ouvre : la marchandise que Mikado Deco lui facture au
            prix pro HTVA, hors livraison, sur les 12 derniers mois.
          </p>
        </div>
        <table className="class-table">
          <thead>
            <tr>
              <th>Statut</th>
              <th>Remise (%)</th>
              <th>Palier, € HTVA sur 12 mois</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {classes.map((k) => (
              <tr key={k.id}>
                <td data-label="Statut">
                  <input
                    form={`class-${k.id}`}
                    name="name"
                    defaultValue={k.name}
                    required
                    maxLength={60}
                    aria-label="Nom du statut"
                  />
                </td>
                <td data-label="Remise (%)">
                  <input
                    form={`class-${k.id}`}
                    name="discount"
                    defaultValue={String(k.discount).replace(".", ",")}
                    inputMode="decimal"
                    required
                    aria-label="Remise en pour cent"
                  />
                </td>
                <td data-label="Palier, € HTVA sur 12 mois">
                  <input
                    form={`class-${k.id}`}
                    name="threshold"
                    defaultValue={euros(k.threshold)}
                    inputMode="numeric"
                    aria-label="Palier en euros HTVA"
                  />
                </td>
                <td className="row-actions">
                  <Form method="post" id={`class-${k.id}`}>
                    <input type="hidden" name="id" value={k.id} />
                    <button name="intent" value="class-update">
                      Enregistrer
                    </button>
                    <button
                      name="intent"
                      value="class-delete"
                      className="danger"
                      onClick={guardClick({
                        title: `Supprimer le statut ${k.name} ?`,
                        detail: "Ses architectes suivront leur chiffre.",
                        confirm: "Supprimer",
                        danger: true,
                      })}
                    >
                      Supprimer
                    </button>
                  </Form>
                </td>
              </tr>
            ))}
            <tr className="class-new" key={`new-${classes.length}`}>
              <td data-label="Nouveau statut">
                <input
                  form="class-new"
                  name="name"
                  required
                  maxLength={60}
                  placeholder={
                    classes.length ? "Nouveau statut" : "Ex. Bronze"
                  }
                  aria-label="Nom du nouveau statut"
                />
              </td>
              <td data-label="Remise (%)">
                <input
                  form="class-new"
                  name="discount"
                  inputMode="decimal"
                  required
                  placeholder="Ex. 5"
                  aria-label="Remise du nouveau statut, en pour cent"
                />
              </td>
              <td data-label="Palier, € HTVA sur 12 mois">
                <input
                  form="class-new"
                  name="threshold"
                  inputMode="numeric"
                  placeholder="0 = dès l'inscription"
                  aria-label="Palier du nouveau statut, en euros HTVA"
                />
              </td>
              <td className="row-actions">
                <Form method="post" id="class-new">
                  <button
                    className="primary"
                    name="intent"
                    value="class-create"
                  >
                    Ajouter
                  </button>
                </Form>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      {classes.length > 0 && architects.items.length > 0 && (
        <section className="list-card class-card" aria-labelledby="class-users">
          <div className="class-head">
            <h2 id="class-users">Statut des architectes</h2>
          </div>
          <table className="class-table">
            <thead>
              <tr>
                <th>Architecte</th>
                <th>Chiffre 12 mois</th>
                <th>Statut choisi</th>
                <th>Remise actuelle</th>
              </tr>
            </thead>
            <tbody>
              {architects.items.map((u) => (
                <tr key={u.id}>
                  <td data-label="Architecte">{u.name}</td>
                  <td data-label="Chiffre 12 mois">{money(u.volume)} HTVA</td>
                  <td data-label="Statut choisi">
                    <Form method="post" className="class-pick">
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="intent" value="user-class" />
                      <select
                        name="classId"
                        defaultValue={u.classId ?? ""}
                        aria-label={`Statut de ${u.name}`}
                        onChange={(e) => e.currentTarget.form?.requestSubmit()}
                      >
                        <option value="">Selon le chiffre</option>
                        {classes.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name} au minimum
                          </option>
                        ))}
                      </select>
                      <noscript>
                        <button>Enregistrer</button>
                      </noscript>
                    </Form>
                  </td>
                  <td data-label="Remise actuelle">
                    {u.current ? (
                      <s-badge tone="success">
                        {u.current.name} · {percent(u.current.discount)}
                      </s-badge>
                    ) : (
                      <span className="muted">Aucune</span>
                    )}
                    {u.guarantee && (
                      <small className="class-guarantee">
                        Garantie jusqu'au {shortDate(u.guarantee.until)}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <VoirPlus page={architects} />
        </section>
      )}
    </>
  );
}
