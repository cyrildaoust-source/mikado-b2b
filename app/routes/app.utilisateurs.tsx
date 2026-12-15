import { dateFiche } from "~/lib/dates";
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
import { ConfirmAction } from "../components/ui/ConfirmAction";
import { ArchitectClassPick, classDeleteSummary } from "../components/account/ArchitectClassPick";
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
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";

export const meta = () => [{ title: pageTitle("Architectes") }];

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
      return { ok: `Palier ${made.name} créé.` };
    }
    return { ok: changed ? "Paliers enregistrés." : "Rien n'a changé." };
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
      return { ok: `Palier ${data.name} créé.` };
    }
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Palier introuvable." };
    const done = await db.architectClass.updateMany({ where: { id }, data });
    if (done.count)
      await audit({ kind: "class.update", actor: c.actor, ref: id, detail: { discount: data.discount, threshold: data.threshold } });
    return done.count
      ? { ok: `Palier ${data.name} enregistré.` }
      : { error: "Palier introuvable." };
  }
  if (intent === "class-delete") {
    const id = Number(form.get("delete") || form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Palier introuvable." };
    const done = await db.architectClass.deleteMany({ where: { id } });
    if (done.count) await audit({ kind: "class.delete", actor: c.actor, ref: id });
    return done.count
      ? {
          ok: "Palier supprimé. Ses architectes suivent maintenant leur chiffre.",
        }
      : { error: "Palier introuvable." };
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
      return { error: "Palier ou accès introuvable." };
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
          <h1>Architectes</h1>
        </div>
        <Button type="button" onClick={() => setInviting(true)}>
          Inviter
        </Button>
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
                  <Input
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
            <Button type="button" onClick={() => setInviting(true)}>
              Inviter
            </Button>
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
            <Input name="firstName" required maxLength={70} autoComplete="off" data-requis="Indiquez le prénom." />
          </Champ>
          <Champ label="Nom" requis erreur={invite.erreurs.lastName}>
            <Input name="lastName" required maxLength={70} autoComplete="off" data-requis="Indiquez le nom." />
          </Champ>
        </div>
        <Champ label="E-mail pro" requis erreur={invite.erreurs.email}>
          <Input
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
          <NativeSelect
            name="kind"
            defaultValue="architect"
            title="Architecte : ses devis, remise selon son statut. Mikado Studio : l'équipe, devis communs facturés au client."
          >
            <option value="architect">Architecte</option>
            <option value="house">Mikado Studio</option>
          </NativeSelect>
        </Champ>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <span className="muted">Lien à envoyer vous-même.</span>
          <Button variant="outline" type="button" onClick={onClose}>
            Annuler
          </Button>
          <Button name="intent" value="create" disabled={busy}>
            Créer l'accès
          </Button>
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
            <dt>Palier</dt>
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
                <ConfirmAction
                  name="intent"
                  value="verify"
                  disabled={busy}
                  title={`Confirmer le bureau de ${u.name} ?`}
                  description="Envoi au client et commande s'ouvrent pour tout le bureau. À faire après un contact trouvé ailleurs que dans la demande."
                  confirmLabel="Confirmer le bureau"
                >
                  Confirmer le bureau
                </ConfirmAction>
              )}
              {u.active && (
                <button name="intent" value="invite" disabled={busy} title="Les liens précédents ne fonctionneront plus.">
                  Nouveau lien
                </button>
              )}
              {u.role !== "admin" && u.active && (
                <ConfirmAction
                  name="intent"
                  value="kind"
                  disabled={busy}
                  title={u.house ? `Passer ${u.name} en architecte ?` : `Passer ${u.name} en Mikado Studio ?`}
                  description={
                    u.house
                      ? "Ses prochains devis sont facturés au bureau, avec sa remise pro."
                      : "Plus de remise pro : ses prochains devis sont facturés au client, et l'équipe Mikado Studio les voit."
                  }
                  confirmLabel={u.house ? "Passer en architecte" : "Passer en Mikado Studio"}
                  undo={{
                    label: u.house ? `${u.name} passé en architecte` : `${u.name} passé en Mikado Studio`,
                    action: "/app/utilisateurs",
                    data: { intent: "kind", id: String(u.id) },
                  }}
                >
                  {u.house ? "Passer en architecte" : "Passer en Mikado Studio"}
                </ConfirmAction>
              )}
              {u.id !== me && (
                <ConfirmAction
                  name="intent"
                  value="toggle"
                  disabled={busy}
                  className={u.active ? "danger" : undefined}
                  confirm={u.active}
                  tone="danger"
                  title={`Retirer l'accès de ${u.name} ?`}
                  description={`${u.email} est déconnecté tout de suite. Ses devis restent.`}
                  confirmLabel="Retirer l'accès"
                  undo={{
                    label: u.active ? `Accès retiré à ${u.name}` : `Accès rouvert pour ${u.name}`,
                    action: "/app/utilisateurs",
                    data: { intent: "toggle", id: String(u.id) },
                  }}
                >
                  {u.active ? "Retirer l'accès" : "Rouvrir l'accès"}
                </ConfirmAction>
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
        ? `Connecté le ${dateFiche(user.lastLoginAt)}`
        : "Prêt"}
    </s-badge>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="outline"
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
    </Button>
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
            title="Palier = le plus haut entre le choix manuel et le chiffre pro HTVA sur 12 mois (hors livraison). Chaque architecte voit sa remise et la suivante."
          >
            Paliers et remises
          </h2>
        </div>
        {/* Un seul formulaire : toutes les lignes s'enregistrent ensemble. */}
        <Form method="post" className="class-form" key={classes.map((k) => `${k.id}:${k.name}:${k.discount}:${k.threshold}`).join("|")}>
          <input type="hidden" name="intent" value="classes-save" />
          <table className="lt-table class-edit">
            <thead>
              <tr>
                <th scope="col">Palier</th>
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
                  <td data-label="Palier">
                    <input type="hidden" name="cls" value={k.id} />
                    <Input name={`name-${k.id}`} defaultValue={k.name} required maxLength={60} aria-label="Nom du statut" />
                  </td>
                  <td data-label="Remise %">
                    <Input
                      name={`discount-${k.id}`}
                      defaultValue={String(k.discount).replace(".", ",")}
                      inputMode="decimal"
                      required
                      aria-label={`Remise de ${k.name}, en pour cent`}
                    />
                  </td>
                  <td data-label="Palier 12 mois (€)">
                    <Input
                      name={`threshold-${k.id}`}
                      defaultValue={euros(k.threshold)}
                      inputMode="numeric"
                      aria-label={`Palier de ${k.name}, en euros HTVA`}
                    />
                  </td>
                  <td className="lt-end">
                    <ConfirmAction
                      name="delete"
                      value={String(k.id)}
                      className="lt-icon danger"
                      aria-label={`Supprimer ${k.name}`}
                      formNoValidate
                      disabled={busy}
                      tone="danger"
                      title={`Supprimer le statut ${k.name} ?`}
                      description={classDeleteSummary(k, architects)}
                      confirmLabel="Supprimer"
                    >
                      ×
                    </ConfirmAction>
                  </td>
                </tr>
              ))}
              <tr className="class-new">
                <td data-label="Nouveau">
                  <Input name="name-new" maxLength={60} placeholder={classes.length ? "Nouveau statut" : "Ex. Bronze"} aria-label="Nom du nouveau statut" />
                </td>
                <td data-label="Remise %">
                  <Input name="discount-new" inputMode="decimal" placeholder="Ex. 5" aria-label="Remise du nouveau statut, en pour cent" />
                </td>
                <td data-label="Palier 12 mois (€)">
                  <Input name="threshold-new" inputMode="numeric" placeholder="0 = dès l'inscription" aria-label="Palier du nouveau statut, en euros HTVA" />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
          <div className="class-save">
            <ConfirmAction
              className="primary"
              disabled={busy}
              title="Enregistrer les statuts ?"
              description="Les remises des architectes concernés changent tout de suite, sur leurs prochains devis."
              confirmLabel="Enregistrer"
            >
              Enregistrer
            </ConfirmAction>
          </div>
        </Form>
      </section>
      {classes.length > 0 && architects.length > 0 && (
        <section className="list-card class-card" aria-labelledby="class-users">
          <div className="class-head">
            <h2 id="class-users">Palier des architectes</h2>
          </div>
          <table className="lt-table">
            <thead>
              <tr>
                <th scope="col">Architecte</th>
                <th scope="col" className="lt-num">Chiffre 12 mois</th>
                <th scope="col" title="Le statut le plus haut l'emporte : ce minimum ou celui du chiffre.">
                  Palier minimum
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
                  <td data-label="Palier minimum">
                    <ArchitectClassPick user={u} classes={classes} />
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
