import { CopyLink } from "../components/ui/CopyLink";
import { StatusBadge } from "~/components/StatusBadge";
import { Ellipsis } from "lucide-react";
import { Modal } from "../components/quote/Modal";
import { Accordion } from "../components/ui/accordion";
import { SettingsSection } from "../components/SettingsSection";
import { Choice } from "../components/form/Choice";
import { DialogFooter } from "../components/ui/dialog";
import { professionLabel } from "../domain/practice";
import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import { authReady, retireOtherAdmins } from "../services/auth.server";
import { readForm } from "../services/form.server";
import { confirmIdentity } from "../services/identity.server";
import {
  purgeAllowed,
  purgeQuotes,
  PurgeRefused,
  resetPro,
} from "../services/purge.server";
import { PURGE_WORD, RESET_WORD } from "../domain/purge";
import {
  acceptedHistory,
  byOffice,
  listClasses,
} from "../services/classes.server";
import { officeMap } from "../services/office.server";
import { loyaltyStatus, percent, WINDOW_MONTHS } from "../domain/dashboard";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { withFullName } from "../domain/person";
import { publicError, publicMessage } from "../services/errors.server";
import { Champ, useVerification } from "../components/form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../domain/form-messages";
import { publishStatusAfter } from "../services/program-status.server";
import { audit } from "../services/audit-log.server";
import { useConfirmation } from "../components/Confirmation";
import { voirPlus, type Tranche } from "../lib/voir-plus";
import { VoirPlus } from "../components/VoirPlus";
import {
  type AccessResult,
  createAccess,
  createClass,
  deleteClass,
  findAccess,
  newAccessLink,
  switchKind,
  toggleAccess,
  updateClass,
} from "../services/access-admin.server";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";

export const meta = () => [{ title: pageTitle("Accès") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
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
      supabaseId: true,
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
    db.auditLog.findMany({
      where: { kind: "welcome.failed" },
      select: { ref: true },
    }),
  ]);
  const failed = new Set(unsent.map((l) => Number(l.ref)));
  const history = byOffice(
    raw,
    offices,
    users.map((u) => u.id),
  );
  const ownerOf = (id: number) => offices.get(id) ?? id;
  const byId = new Map(users.map((u) => [u.id, u]));
  const rows = users.map(
    ({
      passwordHash,
      supabaseId,
      createdAt,
      identityVerifiedAt,
      officeId,
      practice,
      ...u
    }) => {
      const ready = authReady({ passwordHash, supabaseId });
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
        officeOf: offices.has(u.id) ? (head?.name ?? null) : null,
        ready,
        profession: practice?.profession
          ? professionLabel(practice.profession, practice.professionOther)
          : null,
        practiceDone: Boolean(practice?.completedAt),
        welcomeFailed: !ready && failed.has(u.id),
        toVerify:
          u.role !== "admin" &&
          !(officeId
            ? byId.get(officeId)?.identityVerifiedAt
            : identityVerifiedAt),
        volume: status.volume,
        current: status.current,
        guarantee: status.guarantee,
      };
    },
  );
  // Deux listes paginées (« Voir plus ») : les accès, et le statut des architectes.
  const url = new URL(request.url);
  const architects = rows.filter(
    (u) => u.role !== "admin" && !u.house && u.active,
  );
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
    purge: purgeAllowed(),
  };
}

const newUser = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(250),
  kind: z.enum(["architect", "house"]).default("architect"),
});

function inviteUrl(request: Request, token: string) {
  return `${new URL(request.url).origin}/invitation/${token}`;
}

const classInput = z.object({
  name: z.string().trim().min(1).max(60),
  discountPercent: z.coerce.number().min(0).max(100),
  thresholdEuros: z.coerce.number().min(0).max(100000000),
});
function readClass(form: FormData) {
  const raw = (k: string) =>
    String(form.get(k) ?? "")
      .replace(/\s/g, "")
      .replace(",", ".");
  return classInput.safeParse({
    name: form.get("name"),
    discountPercent: raw("discount"),
    thresholdEuros: raw("threshold") || "0",
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const form = await readForm(request),
    intent = String(form.get("intent"));
  const withLink = (r: AccessResult) =>
    "token" in r && r.token
      ? { ok: r.ok, link: inviteUrl(request, r.token) }
      : r;
  if (intent === "class-create" || intent === "class-update") {
    const parsed = readClass(form);
    if (!parsed.success)
      return { error: "Vérifiez le nom, la remise (0 à 100 %) et le palier." };
    const data = {
      name: parsed.data.name,
      discountPercent: parsed.data.discountPercent,
      thresholdCentsExclVat: Math.round(parsed.data.thresholdEuros * 100),
    };
    if (intent === "class-create") return createClass(c.actor, data);
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Statut introuvable." };
    return updateClass(c.actor, id, data);
  }
  if (intent === "class-delete") {
    const id = Number(form.get("id"));
    if (!Number.isSafeInteger(id)) return { error: "Statut introuvable." };
    return deleteClass(c.actor, id);
  }
  if (intent === "purge-quotes") {
    if (
      String(form.get("confirm") || "")
        .trim()
        .toUpperCase() !== PURGE_WORD
    )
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
    if (
      String(form.get("confirm") || "")
        .trim()
        .toUpperCase() !== RESET_WORD
    )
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
    if (done.count)
      await audit({
        kind: "account.class",
        actor: c.actor,
        ref: id,
        detail: { classId },
      });
    if (done.count) publishStatusAfter(c.shop, c.admin, { userId: id });
    return done.count
      ? { ok: "Statut enregistré." }
      : { error: "Accès introuvable." };
  }
  if (intent === "create") {
    const parsed = newUser.safeParse(withFullName(Object.fromEntries(form)));
    if (!parsed.success)
      return { error: "Vérifiez le prénom, le nom et l'e-mail." };
    return withLink(await createAccess(c.actor, parsed.data));
  }
  const id = Number(form.get("id"));
  const user = Number.isSafeInteger(id) ? await findAccess(id) : null;
  if (!user) return { error: "Accès introuvable." };
  if (intent === "invite") return withLink(await newAccessLink(c.actor, user));
  if (intent === "kind") return switchKind(c.actor, user);
  if (intent === "verify") {
    if (user.role === "admin")
      return { error: "Rien à vérifier pour l'équipe." };
    const done = await confirmIdentity(user.officeId ?? user.id, c.actor);
    return done
      ? {
          ok: `Bureau de ${user.name} confirmé : envoi au client et commande ouverts.`,
        }
      : { error: "Ce bureau était déjà confirmé." };
  }
  if (intent === "toggle") return toggleAccess(c.actor, c.user?.id, user);
  return { error: "Action inconnue." };
}

export default function Users() {
  const {
    users: accounts,
    architects,
    me,
    classes,
    purge,
  } = useLoaderData<typeof loader>();
  const users = accounts.items;
  const result = useActionData<typeof action>();
  const [inviting, setInviting] = useState(false);
  const [person, setPerson] = useState<number | null>(null);
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const invite = useVerification();
  const initialResult = useRef(result);
  useEffect(() => {
    if (result === initialResult.current) return;

    if (result && "ok" in result) {
      setInviting(false);
      setPerson(null);
    }
  }, [result]);
  const { guardClick, dialog, guard } = useConfirmation();
  // Le mot recopié ne reste pas dans le champ après l'envoi.
  const purgeForm = useRef<HTMLFormElement>(null);
  const resetForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!result) return;
    purgeForm.current?.reset();
    resetForm.current?.reset();
  }, [result]);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result && !inviting && person === null)
      feedback.current?.scrollIntoView({ block: "center" });
  }, [result, inviting, person]);
  return (
    <main className="workspace">
      <header className="list-header">
        <h1>Accès</h1>
        <Button
          type="button"
          onClick={() => {
            initialResult.current = result;
            setInviting(true);
          }}
        >
          Inviter
        </Button>
      </header>
      <div ref={feedback}>
        {!inviting && person === null && result && "error" in result && (
          <p role="alert" className="error">
            {result.error}
          </p>
        )}
        {result && "ok" in result && (
          <div role="status" className="success">
            <p>{result.ok}</p>
            {"link" in result && result.link && (
              <>
                <p>Lien à transmettre · usage unique · valable 7 jours</p>
                <CopyLink link={result.link} />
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
                <tr
                  key={u.id}
                  id={`compte-${u.id}`}
                  className={u.active ? undefined : "is-off"}
                >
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
                    {u.role === "admin"
                      ? "Administrateur"
                      : u.house
                        ? "Compte Mikado Studio"
                        : "Architecte"}
                  </td>
                  <td>
                    <UserState user={u} />
                    {u.toVerify && (
                      <StatusBadge tone="warning">
                        Bureau à vérifier
                      </StatusBadge>
                    )}
                    {u.welcomeFailed && (
                      <StatusBadge tone="critical">
                        E-mail du lien non parti
                      </StatusBadge>
                    )}
                  </td>
                  <td className="row-actions">
                    {(u.active || u.id !== me) && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Gérer l’accès de ${u.name}`}
                          size="icon"
                          onClick={() => {
                            initialResult.current = result;
                            setPerson(u.id);
                          }}
                        >
                          <Ellipsis aria-hidden />
                        </Button>
                        {person === u.id && (
                          <Modal title={u.name} onClose={() => setPerson(null)}>
                            <p className="text-muted-foreground wrap-anywhere">
                              {u.email}
                            </p>
                            {u.role !== "admin" && !u.house && (
                              <div className="flex flex-wrap gap-3">
                                <Button variant="secondary" asChild>
                                  <Link to={`/app/cabinet?compte=${u.id}`}>
                                    Fiche bureau
                                  </Link>
                                </Button>
                                <Button variant="secondary" asChild>
                                  <Link to={`/app/pratique?compte=${u.id}`}>
                                    {u.practiceDone
                                      ? "Pratique"
                                      : "Pratique à compléter"}
                                  </Link>
                                </Button>
                              </div>
                            )}
                            {result &&
                              result !== initialResult.current &&
                              "error" in result && (
                                <p role="alert">{result.error}</p>
                              )}
                            <Form method="post" className="grid gap-3">
                              <input type="hidden" name="id" value={u.id} />
                              {u.toVerify && u.active && (
                                <Button
                                  variant="secondary"
                                  name="intent"
                                  value="verify"
                                  onClick={guardClick({
                                    title: `Confirmer que ${u.name} agit pour ce bureau ?`,
                                    detail:
                                      "Contactez le bureau via un numéro ou une adresse trouvés indépendamment de la demande.",
                                    confirm: "Confirmer le bureau",
                                  })}
                                >
                                  Confirmer le bureau
                                </Button>
                              )}
                              {u.active && (
                                <Button
                                  variant="secondary"
                                  name="intent"
                                  value="invite"
                                  onClick={guardClick({
                                    title: "Remplacer le lien d’accès ?",
                                    detail: u.email,
                                    confirm: "Créer le lien",
                                  })}
                                >
                                  Nouveau lien
                                </Button>
                              )}
                              {u.role !== "admin" && u.active && (
                                <Button
                                  variant="secondary"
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
                                            "L’équipe Mikado Studio verra ses devis. Ses prochains devis seront facturés au client sans remise pro.",
                                          confirm:
                                            "Passer en compte Mikado Studio",
                                        },
                                  )}
                                >
                                  {u.house
                                    ? "Passer en architecte"
                                    : "Passer en compte Mikado Studio"}
                                </Button>
                              )}
                              {u.id !== me && (
                                <Button
                                  name="intent"
                                  value="toggle"
                                  variant={
                                    u.active ? "destructive" : "secondary"
                                  }
                                  onClick={
                                    u.active
                                      ? guardClick({
                                          title: `Retirer l'accès de ${u.name} ?`,
                                          detail:
                                            "Ses devis sont conservés et l'accès peut être rouvert.",
                                          confirm: "Retirer l'accès",
                                          danger: true,
                                        })
                                      : guardClick({
                                          title: `Rouvrir l’accès de ${u.name} ?`,
                                          confirm: "Rouvrir l’accès",
                                        })
                                  }
                                >
                                  {u.active
                                    ? "Retirer l'accès"
                                    : "Rouvrir l'accès"}
                                </Button>
                              )}
                            </Form>
                          </Modal>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty-state">
            <h2>Aucun accès pour l'instant</h2>
          </div>
        )}
        <VoirPlus page={accounts} />
      </div>
      {inviting && (
        <Modal
          title="Inviter"
          onClose={() => {
            if (!busy) setInviting(false);
          }}
        >
          <Form
            method="post"
            className="grid min-w-0 gap-4 [&_[data-slot=input]]:border-0 [&_[data-slot=input]]:bg-muted [&_[data-slot=input]]:shadow-none"
            {...invite.props}
          >
            <input type="hidden" name="intent" value="create" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Champ label="Prénom" requis erreur={invite.erreurs.firstName}>
                <Input
                  name="firstName"
                  required
                  maxLength={70}
                  autoComplete="off"
                  data-requis="Indiquez le prénom."
                />
              </Champ>
              <Champ label="Nom" requis erreur={invite.erreurs.lastName}>
                <Input
                  name="lastName"
                  required
                  maxLength={70}
                  autoComplete="off"
                  data-requis="Indiquez le nom."
                />
              </Champ>
            </div>
            <Champ label="E-mail pro" requis erreur={invite.erreurs.email}>
              <Input
                name="email"
                placeholder="nom@cabinet.be"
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
            <Champ label="Type">
              <Choice
                name="kind"
                defaultValue="architect"
                options={[
                  ["architect", "Architecte"],
                  ["house", "Mikado Studio · devis partagés"],
                ]}
              />
            </Champ>
            {result &&
              result !== initialResult.current &&
              "error" in result && <p role="alert">{result.error}</p>}
            <DialogFooter className="mt-2 sm:items-center">
              <span className="mr-auto text-xs text-muted-foreground">
                Lien à transmettre.
              </span>
              <Button
                variant="ghost"
                type="button"
                disabled={busy}
                onClick={() => setInviting(false)}
              >
                Annuler
              </Button>
              <Button type="submit" disabled={busy}>
                Créer l’accès
              </Button>
            </DialogFooter>
          </Form>
        </Modal>
      )}
      <Accordion
        type="multiple"
        defaultValue={architects.pages > 1 ? ["architects"] : []}
        className="mt-4"
      >
        <Classes classes={classes} architects={architects} />
        {purge && (
          <SettingsSection value="purge" title="Suppression des données">
            <section
              className="list-card danger-card"
              aria-labelledby="purge-title"
            >
              <h2 id="purge-title">Vider tous les devis</h2>
              <p className="muted">
                Efface aussi les versions, liens, acceptations et planches. Les
                commandes Shopify restent intactes.
              </p>
              <Form
                method="post"
                className="danger-form"
                ref={purgeForm}
                onSubmit={guard({
                  title: "Supprimer définitivement tous les devis ?",
                  confirm: "Supprimer les devis",
                  danger: true,
                })}
              >
                <Label>
                  Recopiez {PURGE_WORD} pour confirmer
                  <Input name="confirm" autoComplete="off" required />
                </Label>
                <Button
                  variant="destructive"
                  name="intent"
                  value="purge-quotes"
                >
                  Supprimer tous les devis
                </Button>
              </Form>
            </section>
            <section
              className="list-card danger-card"
              aria-labelledby="reset-title"
            >
              <h2 id="reset-title">Repartir de zéro</h2>
              <p className="muted">
                Supprime définitivement tous les devis et tous les accès, sauf
                le compte de l'équipe Mikado Deco : architectes, comptes Mikado
                Studio, collègues, fiches bureau, invitations et demandes
                d'accès. Shopify n'est pas touché. Téléchargez d'abord la
                sauvegarde.
              </p>
              <p>
                <Button asChild variant="secondary">
                  <a href="/app/utilisateurs/sauvegarde" download>
                    Télécharger la sauvegarde
                  </a>
                </Button>
              </p>
              <Form
                method="post"
                className="danger-form"
                ref={resetForm}
                onSubmit={guard({
                  title: "Effacer tous les devis et les accès hors équipe ?",
                  confirm: "Tout effacer",
                  danger: true,
                })}
              >
                <Label>
                  Recopiez {RESET_WORD} pour confirmer
                  <Input name="confirm" autoComplete="off" required />
                </Label>
                <Button variant="destructive" name="intent" value="reset">
                  Tout effacer sauf l'équipe
                </Button>
              </Form>
            </section>
          </SettingsSection>
        )}
      </Accordion>
      {dialog}
    </main>
  );
}

function UserState({
  user,
}: {
  user: { active: boolean; ready: boolean; lastLoginAt: string | Date | null };
}) {
  if (!user.active)
    return <StatusBadge tone="critical">Accès retiré</StatusBadge>;
  if (!user.ready) return <StatusBadge>Invitation en attente</StatusBadge>;
  return (
    <StatusBadge tone="success">
      {user.lastLoginAt
        ? `Connecté le ${new Date(user.lastLoginAt).toLocaleDateString("fr-BE")}`
        : "Prêt"}
    </StatusBadge>
  );
}

const THRESHOLD_LABEL = `Palier, € HTVA sur ${WINDOW_MONTHS} mois`;
const VOLUME_LABEL = `Chiffre ${WINDOW_MONTHS} mois`;

type ClassRow = {
  id: number;
  name: string;
  discountPercent: number;
  thresholdCentsExclVat: number;
};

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
  const { dialog, guard } = useConfirmation();
  const [current, setCurrent] = useState<ClassRow | "new" | null>(null);
  const item = current && current !== "new" ? current : null;
  const result = useActionData<typeof action>();
  const initial = useRef(result);
  const busy = useNavigation().state !== "idle";
  const edit = (value: ClassRow | "new") => {
    initial.current = result;
    setCurrent(value);
  };
  useEffect(() => {
    if (result !== initial.current && result && "ok" in result)
      setCurrent(null);
  }, [result]);
  return (
    <>
      {dialog}
      <SettingsSection value="classes" title="Statuts et remises">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <span className="text-sm text-muted-foreground">
            Le palier le plus avantageux s’applique selon les achats HTVA sur{" "}
            {WINDOW_MONTHS} mois, hors livraison, ou le statut choisi.
          </span>
          <Button type="button" variant="secondary" onClick={() => edit("new")}>
            Ajouter un statut
          </Button>
        </div>
        {classes.map((k) => (
          <div className="flex flex-wrap items-center gap-2 py-2" key={k.id}>
            <div className="mr-auto min-w-0 wrap-anywhere">
              <span className="font-medium">
                {k.name} · {percent(k.discountPercent)}
              </span>
              <span className="block text-xs text-muted-foreground">
                {k.thresholdCentsExclVat
                  ? `Dès ${money(k.thresholdCentsExclVat)}`
                  : "À l’inscription"}
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Modifier ${k.name}`}
              onClick={() => edit(k)}
            >
              Modifier
            </Button>
          </div>
        ))}
        {current && (
          <Modal
            title={item ? "Modifier le statut" : "Ajouter un statut"}
            onClose={() => {
              if (!busy) setCurrent(null);
            }}
          >
            <Form method="post" className="grid min-w-0 gap-4">
              <input
                type="hidden"
                name="intent"
                value={item ? "class-update" : "class-create"}
              />
              {item && <input type="hidden" name="id" value={item.id} />}
              <Champ label="Statut">
                <Input
                  name="name"
                  defaultValue={item?.name}
                  required
                  maxLength={60}
                />
              </Champ>
              <Champ label="Remise (%)">
                <Input
                  name="discount"
                  inputMode="decimal"
                  defaultValue={item?.discountPercent
                    .toString()
                    .replace(".", ",")}
                  required
                />
              </Champ>
              <Champ label={THRESHOLD_LABEL}>
                <Input
                  name="threshold"
                  inputMode="decimal"
                  defaultValue={
                    item
                      ? String(item.thresholdCentsExclVat / 100).replace(
                          ".",
                          ",",
                        )
                      : ""
                  }
                  placeholder="0"
                />
              </Champ>
              <p className="text-sm text-muted-foreground">
                La remise s’applique à tous les membres du statut.
              </p>
              {result && result !== initial.current && "error" in result && (
                <p role="alert">{result.error}</p>
              )}
              <DialogFooter>
                {item && (
                  <Button
                    variant="ghost"
                    type="submit"
                    form="delete-class"
                    className="text-destructive sm:mr-auto"
                    disabled={busy}
                  >
                    Supprimer
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setCurrent(null)}
                  disabled={busy}
                >
                  Annuler
                </Button>
                <Button type="submit" disabled={busy}>
                  Enregistrer
                </Button>
              </DialogFooter>
            </Form>
            {item && (
              <Form
                method="post"
                id="delete-class"
                onSubmit={guard({
                  title: `Supprimer le statut ${item.name} ?`,
                  detail: "Les remises seront recalculées selon les achats.",
                  confirm: "Supprimer",
                  danger: true,
                })}
              >
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="intent" value="class-delete" />
              </Form>
            )}
          </Modal>
        )}
      </SettingsSection>
      {classes.length > 0 && architects.items.length > 0 && (
        <SettingsSection value="architects" title="Statut des architectes">
          <table className="class-table">
            <thead>
              <tr>
                <th>Architecte</th>
                <th>{VOLUME_LABEL}</th>
                <th>Statut choisi</th>
                <th>Remise actuelle</th>
              </tr>
            </thead>
            <tbody>
              {architects.items.map((u) => (
                <tr key={u.id}>
                  <td data-label="Architecte">{u.name}</td>
                  <td className="class-volume" data-label={VOLUME_LABEL}>
                    {money(u.volume)} HTVA
                  </td>
                  <td data-label="Statut choisi">
                    <Form
                      method="post"
                      className="class-pick flex min-w-0 flex-wrap gap-1"
                      onSubmit={guard({
                        title: "Modifier le statut de cet architecte ?",
                        confirm: "Confirmer",
                      })}
                    >
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="intent" value="user-class" />
                      <NativeSelect
                        name="classId"
                        defaultValue={u.classId ?? ""}
                        aria-label={`Statut de ${u.name}`}
                      >
                        <option value="">Selon le chiffre</option>
                        {classes.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name} au minimum
                          </option>
                        ))}
                      </NativeSelect>
                      <Button variant="secondary">Enregistrer</Button>
                    </Form>
                  </td>
                  <td data-label="Remise actuelle">
                    {u.current ? (
                      <StatusBadge tone="success">
                        {u.current.name} · {percent(u.current.discountPercent)}
                      </StatusBadge>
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
        </SettingsSection>
      )}
    </>
  );
}
