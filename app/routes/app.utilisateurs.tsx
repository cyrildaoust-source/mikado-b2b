import { professionLabel } from "../domain/practice";
import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { Modal } from "../components/quote/Modal";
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
import { acceptedHistory, byOffice, listClasses } from "../services/classes.server";
import { officeMap } from "../services/office.server";
import { loyaltyStatus, percent } from "../domain/dashboard";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { withFullName } from "../domain/person";
import { publicMessage } from "../services/errors.server";
import { Champ, useVerification } from "../components/form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../domain/form-messages";

export const meta = () => [{ title: pageTitle("Accès") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  // Un seul compte administrateur : tout autre est désactivé (Cyril, 03/12/2026).
  await retireOtherAdmins();
  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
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
  return {
    users: users.map(({ passwordHash, createdAt, identityVerifiedAt, officeId, practice, ...u }) => {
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
    }),
    classes,
    me: c.user?.id ?? null,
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
function readClass(form: FormData, suffix = "") {
  const raw = (k: string) =>
    String(form.get(k + suffix) ?? "")
      .replace(/\s/g, "")
      .replace(",", ".");
  return classInput.safeParse({
    name: form.get("name" + suffix),
    discount: raw("discount"),
    threshold: raw("threshold") || "0",
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    // Bouton « × » d'une ligne du tableau des statuts : il porte l'id à supprimer.
    intent = form.get("delete") ? "class-delete" : String(form.get("intent"));
  // Tableau des statuts : un seul « Enregistrer » pour toutes les lignes
  // (audit du 14/12/2026, constat 17), et la ligne nouvelle si elle est remplie.
  if (intent === "classes-save") {
    const ids = form.getAll("cls").map(Number).filter(Number.isSafeInteger);
    const rows = ids.map((id) => ({ id, parsed: readClass(form, `-${id}`) }));
    const fresh = String(form.get("name-new") ?? "").trim() ? readClass(form, "-new") : null;
    if (rows.some((r) => !r.parsed.success) || (fresh && !fresh.success))
      return { error: "Vérifiez le nom, la remise (0 à 100 %) et le palier." };
    const data = (p: z.infer<typeof classInput>) => ({
      name: p.name,
      discount: p.discount,
      threshold: Math.round(p.threshold * 100),
    });
    const before = new Map(
      (await db.architectClass.findMany({ where: { id: { in: ids } } })).map((k) => [k.id, k]),
    );
    let changed = 0;
    for (const r of rows) {
      const next = data(r.parsed.data!);
      const was = before.get(r.id);
      if (!was || (was.name === next.name && was.discount === next.discount && was.threshold === next.threshold))
        continue;
      await db.architectClass.update({ where: { id: r.id }, data: next });
      await audit({ kind: "class.update", actor: c.actor, ref: r.id, detail: { discount: next.discount, threshold: next.threshold } });
      changed += 1;
    }
    if (fresh?.success) {
      const made = await db.architectClass.create({ data: data(fresh.data) });
      await audit({ kind: "class.create", actor: c.actor, ref: made.id, detail: { discount: made.discount, threshold: made.threshold } });
      return { ok: `Statut ${made.name} créé.` };
    }
    return { ok: changed ? "Statuts enregistrés." : "Rien n'a changé." };
  }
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
    const id = Number(form.get("delete") || form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Statut introuvable." };
    const done = await db.architectClass.deleteMany({ where: { id } });
    if (done.count) await audit({ kind: "class.delete", actor: c.actor, ref: id });
    return done.count
      ? {
          ok: "Statut supprimé. Ses architectes suivent maintenant leur chiffre.",
        }
      : { error: "Statut introuvable." };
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

type Person = ReturnType<typeof useLoaderData<typeof loader>>["users"][number];

export default function Users() {
  const { users, me, classes } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();
  // Inviter : fenêtre ouverte par le bouton, ou par ?inviter=1 (lien direct).
  // Fermer ne navigue pas : le message et le lien d'invitation restent affichés.
  const asked = params.get("inviter") === "1";
  const [inviting, setOpen] = useState(asked);
  useEffect(() => {
    if (asked) setOpen(true);
  }, [asked]);
  const setInviting = (on: boolean) => {
    setOpen(on);
    if (!on && asked) {
      const url = new URL(window.location.href);
      url.searchParams.delete("inviter");
      window.history.replaceState(window.history.state, "", url);
    }
  };
  // Panneau d'une personne : ouvert par un clic, ou par #compte-12 (e-mails).
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => {
    const m = /^#compte-(\d+)$/.exec(window.location.hash);
    if (m) setOpenId(Number(m[1]));
  }, []);
  const person = users.find((u) => u.id === openId) ?? null;
  // Une action envoyée : le panneau et l'invitation se ferment, le message
  // (et le lien d'invitation) s'affiche en haut de page.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!result) return;
    if ("ok" in result) {
      setOpenId(null);
      if (inviting) setInviting(false);
    }
    feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);
  const busy = navigation.state !== "idle";
  return (
    <main className="workspace users-page">
      <header className="list-header">
        <div>
          <h1>Accès</h1>
        </div>
        <button type="button" className="primary" onClick={() => setInviting(true)}>
          Inviter
        </button>
      </header>
      <div ref={feedback}>
        {result && "error" in result && !inviting && !person && (
          <p role="alert" className="error">
            {result.error}
          </p>
        )}
        {result && "ok" in result && (
          <div role="status" className="success">
            <p>{result.ok}</p>
            {"link" in result && result.link && (
              <>
                <p>Lien à envoyer vous-même, valable 7 jours, une seule fois :</p>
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
          <table className="lt-table user-list">
            <thead>
              <tr>
                <th scope="col">Personne</th>
                <th scope="col">Type</th>
                <th scope="col">État</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} id={`compte-${u.id}`} className={u.active ? undefined : "is-off"}>
                  <td className="lt-main">
                    <button
                      type="button"
                      className="lt-person"
                      aria-haspopup="dialog"
                      onClick={() => setOpenId(u.id)}
                    >
                      <span className="lt-title">
                        {u.name}
                        {u.id === me && <span className="muted"> · vous</span>}
                      </span>
                      <small className="lt-wrap">{u.email}</small>
                    </button>
                  </td>
                  <td data-label="Type">{kindLabel(u)}</td>
                  <td data-label="État">
                    <span className="lt-status">
                      <UserState user={u} />
                      {u.toVerify && <s-badge tone="warning">Bureau à vérifier</s-badge>}
                      {u.welcomeFailed && <s-badge tone="critical">E-mail du lien non parti</s-badge>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty-state">
            <h2>Aucun accès</h2>
            <button type="button" className="primary" onClick={() => setInviting(true)}>
              Inviter
            </button>
          </div>
        )}
      </div>
      <Classes classes={classes} architects={users.filter((u) => u.role !== "admin" && !u.house && u.active)} />
      <p className="lt-foot">
        <Link to="/app/reglages">Réglages</Link>
      </p>
      {inviting && (
        <InviteDialog
          error={result && "error" in result ? result.error : undefined}
          busy={busy}
          onClose={() => setInviting(false)}
        />
      )}
      {person && (
        <PersonPanel
          u={person}
          me={me}
          busy={busy}
          error={result && "error" in result ? result.error : undefined}
          onClose={() => setOpenId(null)}
        />
      )}
    </main>
  );
}

const kindLabel = (u: { role: string; house: boolean }) =>
  u.role === "admin" ? "Administrateur" : u.house ? "Mikado Studio" : "Architecte";

/** Inviter une personne (constat 17) : prénom, nom, e-mail et type. */
function InviteDialog({ error, busy, onClose }: { error?: string; busy: boolean; onClose: () => void }) {
  const invite = useVerification();
  return (
    <Modal title="Inviter" onClose={onClose}>
      <Form method="post" className="lt-form" {...invite.props}>
        <div className="name-pair">
          <Champ label="Prénom" requis erreur={invite.erreurs.firstName}>
            <input name="firstName" required maxLength={70} autoComplete="off" data-requis="Indiquez le prénom." />
          </Champ>
          <Champ label="Nom" requis erreur={invite.erreurs.lastName}>
            <input name="lastName" required maxLength={70} autoComplete="off" data-requis="Indiquez le nom." />
          </Champ>
        </div>
        <Champ label="E-mail pro" requis erreur={invite.erreurs.email}>
          <input
            name="email"
            type="email"
            inputMode="email"
            required
            maxLength={250}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="nom@cabinet.be"
            title="Le lien d'invitation est lié à cette adresse. Pas celle du compte admin."
            pattern={EMAIL_PATTERN}
            data-requis="Indiquez l'adresse e-mail, comme nom@cabinet.be."
            data-format={EMAIL_MESSAGE}
          />
        </Champ>
        <Champ label="Type">
          <select
            name="kind"
            defaultValue="architect"
            title="Architecte : ses devis, remise selon son statut. Mikado Studio : l'équipe, devis communs facturés au client."
          >
            <option value="architect">Architecte</option>
            <option value="house">Mikado Studio</option>
          </select>
        </Champ>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <span className="muted">Lien à envoyer vous-même.</span>
          <button type="button" onClick={onClose}>
            Annuler
          </button>
          <button className="primary" name="intent" value="create" disabled={busy}>
            Créer l'accès
          </button>
        </div>
      </Form>
    </Modal>
  );
}

/** Fiche d'une personne : statut, liens, actions dans un menu « … ». */
function PersonPanel({
  u,
  me,
  busy,
  error,
  onClose,
}: {
  u: Person;
  me: number | null;
  busy: boolean;
  error?: string;
  onClose: () => void;
}) {
  const architect = u.role !== "admin" && !u.house;
  const canAct = u.active || u.id !== me;
  return (
    <Modal title={u.name} onClose={onClose} className="lt-panel">
      <dl className="lt-facts">
        <div>
          <dt>E-mail</dt>
          <dd className="lt-wrap">{u.email}</dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>{kindLabel(u)}</dd>
        </div>
        {u.profession && (
          <div>
            <dt>Profession</dt>
            <dd>{u.profession}</dd>
          </div>
        )}
        {u.officeOf && (
          <div>
            <dt>Bureau</dt>
            <dd>de {u.officeOf}</dd>
          </div>
        )}
        <div>
          <dt>État</dt>
          <dd className="lt-status">
            <UserState user={u} />
            {u.toVerify && <s-badge tone="warning">Bureau à vérifier</s-badge>}
            {u.welcomeFailed && <s-badge tone="critical">E-mail du lien non parti</s-badge>}
          </dd>
        </div>
        {architect && (
          <div>
            <dt>Statut</dt>
            <dd>
              {u.current ? `${u.current.name} · ${percent(u.current.discount)}` : "Aucun"}
              <small> · {money(u.volume)} HTVA sur 12 mois</small>
            </dd>
          </div>
        )}
      </dl>
      {architect && (
        <p className="lt-links">
          <Link className="button" to={`/app/cabinet?compte=${u.id}`}>
            Fiche bureau
          </Link>
          <Link className="button" to={`/app/pratique?compte=${u.id}`}>
            {u.practiceDone ? "Pratique" : "Pratique : vide"}
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {canAct && (
        <Form method="post" className="lt-panel-actions">
          <input type="hidden" name="id" value={u.id} />
          <details className="lt-menu">
            <summary aria-label="Actions" title="Actions">
              …
            </summary>
            <div>
              {u.toVerify && u.active && (
                <button
                  name="intent"
                  value="verify"
                  disabled={busy}
                  onClick={(e) => {
                    if (
                      !window.confirm(
                        `Confirmer que ${u.name} agit pour ce bureau ? Faites-le après un contact indépendant de la demande (téléphone ou adresse du bureau trouvés ailleurs).`,
                      )
                    )
                      e.preventDefault();
                  }}
                >
                  Confirmer le bureau
                </button>
              )}
              {u.active && (
                <button name="intent" value="invite" disabled={busy} title="Les liens précédents ne fonctionneront plus.">
                  Nouveau lien
                </button>
              )}
              {u.role !== "admin" && u.active && (
                <button
                  name="intent"
                  value="kind"
                  disabled={busy}
                  onClick={(e) => {
                    if (
                      !window.confirm(
                        u.house
                          ? `Passer ${u.name} en accès architecte ? Ses prochains devis seront facturés au bureau, avec sa remise pro.`
                          : `Passer ${u.name} en compte Mikado Studio ? Plus de remise pro : ses prochains devis seront facturés directement au client, et l'équipe Mikado Studio verra ses devis.`,
                      )
                    )
                      e.preventDefault();
                  }}
                >
                  {u.house ? "Passer en architecte" : "Passer en Mikado Studio"}
                </button>
              )}
              {u.id !== me && (
                <button
                  name="intent"
                  value="toggle"
                  disabled={busy}
                  className={u.active ? "danger" : undefined}
                  onClick={(e) => {
                    // Retrait immédiat : on demande confirmation.
                    if (
                      u.active &&
                      !window.confirm(
                        `Retirer l'accès de ${u.name} ? Ses devis sont conservés et l'accès peut être rouvert.`,
                      )
                    )
                      e.preventDefault();
                  }}
                >
                  {u.active ? "Retirer l'accès" : "Rouvrir l'accès"}
                </button>
              )}
            </div>
          </details>
        </Form>
      )}
    </Modal>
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
  architects: {
    id: number;
    name: string;
    classId: number | null;
    volume: number;
    current: ClassRow | null;
    guarantee: { until: string; keep: number; soon: boolean } | null;
  }[];
}) {
  const euros = (c: number) => String(Math.round(c / 100));
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <section className="list-card class-card" aria-labelledby="classes-title">
        <div className="class-head">
          <h2
            id="classes-title"
            title="Statut = le plus haut entre le choix manuel et le chiffre pro HTVA sur 12 mois (hors livraison). Chaque architecte voit sa remise et la suivante."
          >
            Statuts et remises
          </h2>
        </div>
        {/* Un seul formulaire : toutes les lignes s'enregistrent ensemble. */}
        <Form method="post" className="class-form" key={classes.map((k) => `${k.id}:${k.name}:${k.discount}:${k.threshold}`).join("|")}>
          <input type="hidden" name="intent" value="classes-save" />
          <table className="lt-table class-edit">
            <thead>
              <tr>
                <th scope="col">Statut</th>
                <th scope="col">Remise %</th>
                <th scope="col" title="Chiffre pro HTVA sur 12 mois, hors livraison">
                  Palier 12 mois (€)
                </th>
                <th scope="col">
                  <span className="visually-hidden">Supprimer</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {classes.map((k) => (
                <tr key={k.id}>
                  <td data-label="Statut">
                    <input type="hidden" name="cls" value={k.id} />
                    <input name={`name-${k.id}`} defaultValue={k.name} required maxLength={60} aria-label="Nom du statut" />
                  </td>
                  <td data-label="Remise %">
                    <input
                      name={`discount-${k.id}`}
                      defaultValue={String(k.discount).replace(".", ",")}
                      inputMode="decimal"
                      required
                      aria-label={`Remise de ${k.name}, en pour cent`}
                    />
                  </td>
                  <td data-label="Palier 12 mois (€)">
                    <input
                      name={`threshold-${k.id}`}
                      defaultValue={euros(k.threshold)}
                      inputMode="numeric"
                      aria-label={`Palier de ${k.name}, en euros HTVA`}
                    />
                  </td>
                  <td className="lt-end">
                    <button
                      name="delete"
                      value={k.id}
                      formNoValidate
                      className="lt-icon danger"
                      aria-label={`Supprimer ${k.name}`}
                      title={`Supprimer ${k.name}`}
                      disabled={busy}
                      onClick={(e) => {
                        if (!window.confirm(`Supprimer le statut ${k.name} ? Ses architectes suivront leur chiffre.`))
                          e.preventDefault();
                      }}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
              <tr className="class-new">
                <td data-label="Nouveau">
                  <input name="name-new" maxLength={60} placeholder={classes.length ? "Nouveau statut" : "Ex. Bronze"} aria-label="Nom du nouveau statut" />
                </td>
                <td data-label="Remise %">
                  <input name="discount-new" inputMode="decimal" placeholder="Ex. 5" aria-label="Remise du nouveau statut, en pour cent" />
                </td>
                <td data-label="Palier 12 mois (€)">
                  <input name="threshold-new" inputMode="numeric" placeholder="0 = dès l'inscription" aria-label="Palier du nouveau statut, en euros HTVA" />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
          <div className="class-save">
            <button className="primary" disabled={busy}>
              Enregistrer
            </button>
          </div>
        </Form>
      </section>
      {classes.length > 0 && architects.length > 0 && (
        <section className="list-card class-card" aria-labelledby="class-users">
          <div className="class-head">
            <h2 id="class-users">Statut des architectes</h2>
          </div>
          <table className="lt-table">
            <thead>
              <tr>
                <th scope="col">Architecte</th>
                <th scope="col" className="lt-num">Chiffre 12 mois</th>
                <th scope="col" title="Le statut le plus haut l'emporte : ce minimum ou celui du chiffre.">
                  Statut minimum
                </th>
                <th scope="col">Remise actuelle</th>
              </tr>
            </thead>
            <tbody>
              {architects.map((u) => (
                <tr key={u.id}>
                  <td className="lt-main">
                    <span className="lt-title">{u.name}</span>
                  </td>
                  <td data-label="Chiffre 12 mois" className="lt-num">
                    {money(u.volume)} HTVA
                  </td>
                  <td data-label="Statut minimum">
                    <Form method="post" className="class-pick">
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="intent" value="user-class" />
                      <select
                        name="classId"
                        defaultValue={u.classId ?? ""}
                        aria-label={`Statut minimum de ${u.name}`}
                        onChange={(e) => e.currentTarget.form?.requestSubmit()}
                      >
                        <option value="">Auto</option>
                        {classes.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name}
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
                      <small className="class-guarantee">Garantie jusqu'au {shortDate(u.guarantee.until)}</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
