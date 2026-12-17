import { Search, UserPlus, X } from "lucide-react";
import { accessList } from "../domain/access-list";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/ui/collapsible";
import { DropdownMenuItem } from "../components/ui/DeferredMenu";
import { StatusBadge } from "../components/StatusBadge";
import { initials } from "../domain/account";
import { CopyLink } from "../components/ui/CopyLink";
import { professionLabel } from "../domain/practice";
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useSubmit,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { z } from "zod";
import db from "../db.server";
import { context, requireAdmin } from "../services/context.server";
import { authReady, retireOtherAdmins } from "../services/auth.server";
import { readForm } from "../services/form.server";
import { confirmIdentity } from "../services/identity.server";
import { purgeAllowed, purgeQuotes, PurgeRefused, resetPro } from "../services/purge.server";
import { PURGE_WORD, RESET_WORD } from "../domain/purge";
import { acceptedHistory, byOffice, listClasses } from "../services/classes.server";
import { officeMap } from "../services/office.server";
import { loyaltyStatus, percent, WINDOW_MONTHS } from "../domain/dashboard";
import { money } from "../domain/format";
import { pageTitle } from "../domain/brand";
import { withFullName } from "../domain/person";
import { publicError, publicMessage } from "../services/errors.server";
import { parseInvitation } from "../domain/invitation";
import { publishStatusAfter } from "../services/program-status.server";
import { audit } from "../services/audit-log.server";
import { RowMenu } from "../components/ui/RowMenu";
import { Disclosure } from "../components/Disclosure";
import { useConfirmation, type Question } from "../components/Confirmation";
import { numberedPage, type NumberedPage } from "../lib/pagination";
import { useListPreview } from "../components/VoirPlus";
import { PageLinks } from "../components/ui/PageLinks";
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
import { NativeSelect } from "~/components/ui/native-select";
import { Button, buttonVariants } from "~/components/ui/button";

export const meta = () => [{ title: pageTitle("Accès") }];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  await retireOtherAdmins();
  const users = await db.user.findMany({
    // Les invitations les plus récentes restent en tête de liste.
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
  const [classes, raw, offices, unsent, pendingRequests] = await Promise.all([
    listClasses(),
    acceptedHistory(c.shop, null, now),
    officeMap(),
    db.auditLog.findMany({ where: { kind: "welcome.failed" }, select: { ref: true } }),
    db.referralRequest.count({ where: { status: "open" } }),
  ]);
  const failed = new Set(unsent.map((l) => Number(l.ref)));
  const history = byOffice(raw, offices, users.map((u) => u.id));
  const ownerOf = (id: number) => offices.get(id) ?? id;
  const byId = new Map(users.map((u) => [u.id, u]));
  const rows = users.map(({ passwordHash, supabaseId, createdAt, identityVerifiedAt, officeId, practice, ...u }) => {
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
          !(officeId ? byId.get(officeId)?.identityVerifiedAt : identityVerifiedAt),
        volume: status.volume,
        current: status.current,
        guarantee: status.guarantee,
      };
    });
  // Les deux listes partagent la même vue des bureaux et du chiffre réalisé.
  const url = new URL(request.url);
  const architects = rows.filter((u) => u.role !== "admin" && !u.house && u.active);
  const { matches, query, filter, options, target } = accessList(rows, url.searchParams);
  return {
    query, filter, options, target, pendingRequests,
    total: rows.length,
    accountTarget: url.searchParams.has("compte") || url.searchParams.has("comptes") || !!query || filter !== "tous",
    users: numberedPage(url, "comptes", matches, (u) => u.id === target),
    architects: numberedPage(url, "statuts", architects),
    showTiers: url.searchParams.has("statuts"),
    classes,
    me: c.user?.id ?? null,
    purge: purgeAllowed(),
  };
}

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
    "token" in r && r.token ? { ok: r.ok, link: inviteUrl(request, r.token) } : r;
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
    const parsed = parseInvitation(form);
    if (parsed.status !== "success") return { error: "Vérifiez le prénom, le nom et l'e-mail." };
    return withLink(await createAccess(c.actor, withFullName(parsed.value)));
  }
  const id = Number(form.get("id"));
  const user = Number.isSafeInteger(id) ? await findAccess(id) : null;
  if (!user) return { error: "Accès introuvable." };
  if (intent === "invite") return withLink(await newAccessLink(c.actor, user));
  if (intent === "kind") return switchKind(c.actor, user);
  if (intent === "verify") {
    if (user.role === "admin") return { error: "Rien à vérifier pour l'équipe." };
    const done = await confirmIdentity(user.officeId ?? user.id, c.actor);
    return done
      ? { ok: `Bureau de ${user.name} confirmé : envoi au client et commande ouverts.` }
      : { error: "Ce bureau était déjà confirmé." };
  }
  if (intent === "toggle") return toggleAccess(c.actor, c.user?.id, user);
  return { error: "Action inconnue." };
}

const InvitationForm = lazy(() => import("../components/form/InvitationForm"));

export default function Users() {
  const {
    users: accounts, architects, me, classes, purge, accountTarget, showTiers,
    query, filter, options, target, total, pendingRequests,
  } = useLoaderData<typeof loader>();

  const preview = useListPreview(accounts.items, 4, accounts.total, accountTarget);
  const attention = options.find((option) => option.key === "attention")?.count ?? 0;

  const users = preview.items;
  const [adding, setAdding] = useState(!total);
  const result = useActionData<typeof action>();
  const { ask, dialog } = useConfirmation();
  const submit = useSubmit();
  // Le menu se ferme avant la confirmation. Garder la cible sans dépendre du bouton.
  const changeAccess =
    (id: number, intent: "verify" | "invite" | "kind" | "toggle", question?: Question) => async () => {
      if (!question || (await ask(question))) {
        await submit({ id: String(id), intent }, { method: "post" });
      }
    };

  // Le mot recopié ne reste pas dans le champ après l'envoi.
  const purgeForm = useRef<HTMLFormElement>(null);
  const resetForm = useRef<HTMLFormElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (search.current) search.current.value = query;
  }, [query]);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!result) return;
    purgeForm.current?.reset();
    resetForm.current?.reset();
    feedback.current?.focus({ preventScroll: true });
    feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);
  return (
    <main className="workspace admin-panel">
      <Collapsible className="access-create" open={adding} onOpenChange={setAdding}>
        <header className="list-header"><h1>Accès</h1></header>
        <CollapsibleTrigger className={buttonVariants({ variant: adding ? "secondary" : "default" })}>
          {adding ? <><X aria-hidden="true" /> Fermer le formulaire</> : <><UserPlus aria-hidden="true" /> Ajouter une personne</>}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Suspense fallback={<p role="status">Chargement…</p>}>
            <InvitationForm key={total} count={total} />
          </Suspense>
        </CollapsibleContent>
      </Collapsible>
      <div ref={feedback} tabIndex={-1}>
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
                <p>Envoyez ce lien à la personne invitée. Il est valable une seule fois pendant 7 jours.</p>
                <CopyLink link={result.link} />
              </>
            )}
          </div>
        )}
      </div>
      {pendingRequests > 0 && (
        <p className="notice">
          <Link to="/app/parrainage#ref-req-title">
            {pendingRequests === 1 ? "1 demande d’accès en attente" : `${pendingRequests} demandes d’accès en attente`}
          </Link>
        </p>
      )}
      {total > 0 && (
        <Form method="get" role="search" aria-label="Accès" className="access-search">
          <Input name="q" type="search" placeholder="Nom, e-mail ou bureau" aria-label="Nom, e-mail ou bureau"
            ref={search} defaultValue={query} maxLength={250} />
          <NativeSelect name="etat" aria-label="État de l’accès" key={filter} defaultValue={filter}>
            {options.map(({ key, label, count }) => (
              <option key={key} value={key}>{label} ({count})</option>
            ))}
          </NativeSelect>
          <Button variant="secondary" type="submit"><Search aria-hidden="true" /> Rechercher</Button>
          {(query || filter !== "tous") && <Link to="/app/utilisateurs">Réinitialiser</Link>}
          {attention > 0 && filter !== "attention" && (
            <Link to="?etat=attention" className="access-attention">{attention} à traiter</Link>
          )}
        </Form>
      )}
      <span className="visually-hidden" role="status">
        {accounts.total} accès {query && `pour « ${query} »`}
      </span>
      <div className="list-card access-directory">
        {users.length > 0 ? (
          <ul className="record-list access-people" id="comptes" tabIndex={-1}>
            {users.map((u) => (
              <li
                key={u.id}
                id={`compte-${u.id}`}
                aria-current={u.id === target || undefined}
                className={u.active ? undefined : "is-off"}
              >
                <div className="person-identity">
                  <span className="person-mark" aria-hidden="true">{initials(u.name)}</span>
                  <div>
                    <span className="user-name">
                      {u.role === "architect" ? <Link to={`/app/activite/${u.id}`}>{u.name}</Link> : u.name}
                      {u.id === me && <span className="muted"> · vous</span>}
                    </span>
                    <small>
                      {/* Des coupures naturelles sans ajouter d’espace à l’adresse copiée. */}
                      {u.email.split(/(?=@)|(?<=[._+-])/).map((part, i) => (
                        <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>
                      ))}
                    </small>
                    {u.profession && <small>{u.profession}</small>}
                    {u.officeOf && <small>Bureau de {u.officeOf}</small>}
                  </div>
                </div>
                <div>
                  {u.role === "admin" ? (
                    "Administrateur"
                  ) : u.house ? (
                    "Compte Mikado Studio"
                  ) : (
                    "Architecte"
                  )}
                </div>
                <div className="access-state">
                  <UserState user={u} />
                  {u.active && u.toVerify && <StatusBadge tone="warning">Bureau à vérifier</StatusBadge>}
                  {u.active && u.welcomeFailed && <StatusBadge tone="critical">E-mail du lien non parti</StatusBadge>}
                </div>
                <div>
                  {(u.active || u.id !== me) && (
                    <RowMenu label={`Actions pour ${u.name}`}>
                      {u.role !== "admin" && !u.house && (
                        <>
                          <DropdownMenuItem asChild><Link to={`/app/cabinet?compte=${u.id}`}>Fiche bureau</Link></DropdownMenuItem>
                          <DropdownMenuItem asChild><Link to={`/app/pratique?compte=${u.id}`}>
                            {u.practiceDone ? "Pratique" : "Pratique (pas remplie)"}
                          </Link></DropdownMenuItem>
                        </>
                      )}
                      {u.toVerify && u.active && (
                        <DropdownMenuItem
                          onSelect={changeAccess(u.id, "verify", {
                            title: `Confirmer que ${u.name} agit pour ce bureau ?`,
                            detail:
                              "Contactez le bureau via un numéro ou une adresse trouvés indépendamment de la demande.",
                            confirm: "Confirmer le bureau",
                          })}
                        >
                          Confirmer le bureau
                        </DropdownMenuItem>
                      )}
                      {u.active && (
                        <DropdownMenuItem onSelect={changeAccess(u.id, "invite")}>
                          Nouveau lien
                        </DropdownMenuItem>
                      )}
                      {u.role !== "admin" && u.active && (
                        <DropdownMenuItem
                          onSelect={changeAccess(
                            u.id,
                            "kind",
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
                                  confirm: "Passer en compte Mikado Studio",
                                },
                          )}
                        >
                          {u.house ? "Passer en architecte" : "Passer en compte Mikado Studio"}
                        </DropdownMenuItem>
                      )}
                      {u.id !== me && (
                        <DropdownMenuItem
                          variant={u.active ? "destructive" : "default"}
                          onSelect={changeAccess(
                            u.id,
                            "toggle",
                            u.active
                              ? {
                                  title: `Retirer l'accès de ${u.name} ?`,
                                  detail: "Ses devis sont conservés et l'accès peut être rouvert.",
                                  confirm: "Retirer l'accès",
                                  danger: true,
                                }
                              : undefined,
                          )}
                        >
                          {u.active ? "Retirer l'accès" : "Rouvrir l'accès"}
                        </DropdownMenuItem>
                      )}
                    </RowMenu>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-state">
            <h2>{total ? "Aucun accès ne correspond à ces critères" : "Aucun accès pour l'instant"}</h2>
            {total ? <Link to="/app/utilisateurs">Afficher tous les accès</Link> : <p>Ajoutez une première personne ci-dessus.</p>}
          </div>
        )}
        {preview.short || accounts.count === 1 ? preview.toggle : <PageLinks page={accounts} target="comptes" label="Accès" />}
      </div>
      <Classes classes={classes} architects={architects} showTiers={showTiers} />
      {purge && (
        <Disclosure title="Sauvegarde et suppression des données" className="class-card">
          <section className="list-card danger-card" aria-labelledby="purge-title">
            <h2 id="purge-title">Vider tous les devis</h2>
            <p className="muted">
              Supprime définitivement tous les devis, de tous les architectes, avec leurs versions, liens
              client, acceptations et mood boards. Les commandes déjà créées dans Shopify ne sont pas
              touchées. À faire une seule fois, avant le lancement.
            </p>
            <Form method="post" className="danger-form" ref={purgeForm}>
              <label>
                Recopiez {PURGE_WORD} pour confirmer
                <Input name="confirm" autoComplete="off" required />
              </label>
              <Button variant="destructive" name="intent" value="purge-quotes">
                Supprimer tous les devis
              </Button>
            </Form>
          </section>
          <section className="list-card danger-card" aria-labelledby="reset-title">
            <h2 id="reset-title">Repartir de zéro</h2>
            <p className="muted">
              Supprime définitivement tous les devis et tous les accès, sauf le compte de l'équipe Mikado Deco
              : architectes, comptes Mikado Studio, collègues, fiches bureau, invitations et demandes d'accès.
              Shopify n'est pas touché. Téléchargez d'abord la sauvegarde.
            </p>
            <p>
              <a className="button" href="/app/utilisateurs/sauvegarde" download>
                Télécharger la sauvegarde
              </a>
            </p>
            <Form method="post" className="danger-form" ref={resetForm}>
              <label>
                Recopiez {RESET_WORD} pour confirmer
                <Input name="confirm" autoComplete="off" required />
              </label>
              <Button variant="destructive" name="intent" value="reset">
                Tout effacer sauf l'équipe
              </Button>
            </Form>
          </section>
        </Disclosure>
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
  if (!user.active) return <StatusBadge tone="critical">Accès retiré</StatusBadge>;
  if (!user.ready) return <StatusBadge>Invité</StatusBadge>;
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
  showTiers,
}: {
  classes: ClassRow[];
  showTiers: boolean;
  architects: NumberedPage<{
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
      <Disclosure className="class-card" title="Statuts et remises" aside={classes.length}>
        <p className="muted">
          Le palier le plus avantageux s’applique entre votre choix et le chiffre des {WINDOW_MONTHS} derniers mois
          (marchandise au prix pro HTVA, hors livraison).
        </p>
        <ul className="record-list class-settings">
          {classes.map((k) => (
            <li key={k.id}>
              <div><span className="record-caption">Statut</span>
                <Input
                  form={`class-${k.id}`}
                  name="name"
                  defaultValue={k.name}
                  required
                  maxLength={60}
                  aria-label={`Nom du statut ${k.name}`}
                />
              </div>
              <div><span className="record-caption">Remise (%)</span>
                <Input
                  form={`class-${k.id}`}
                  name="discount"
                  defaultValue={String(k.discountPercent).replace(".", ",")}
                  inputMode="decimal"
                  required
                  aria-label={`Remise en pour cent pour ${k.name}`}
                />
              </div>
              <div><span className="record-caption">{THRESHOLD_LABEL}</span>
                <Input
                  form={`class-${k.id}`}
                  name="threshold"
                  defaultValue={euros(k.thresholdCentsExclVat)}
                  inputMode="numeric"
                  aria-label={`Palier en euros HTVA pour ${k.name}`}
                />
              </div>
              <div className="row-actions">
                <Form method="post" id={`class-${k.id}`}>
                  <input type="hidden" name="id" value={k.id} />
                  <Button variant="secondary" name="intent" value="class-update" aria-label={`Enregistrer le statut ${k.name}`}>
                    Enregistrer
                  </Button>
                  <Button variant="destructive"
                    name="intent"
                    value="class-delete"
                    aria-label={`Supprimer le statut ${k.name}`}
                    onClick={guardClick({
                      title: `Supprimer le statut ${k.name} ?`,
                      detail: "Ses architectes suivront leur chiffre.",
                      confirm: "Supprimer",
                      danger: true,
                    })}
                  >
                    Supprimer
                  </Button>
                </Form>
              </div>
            </li>
          ))}
          <li className="class-new" key={`new-${classes.length}`}>
            <div><span className="record-caption">Nouveau statut</span>
              <Input
                form="class-new"
                name="name"
                required
                maxLength={60}
                placeholder={
                  classes.length ? "Nouveau statut" : "Ex. Bronze"
                }
                aria-label="Nom du nouveau statut"
              />
            </div>
            <div><span className="record-caption">Remise (%)</span>
              <Input
                form="class-new"
                name="discount"
                inputMode="decimal"
                required
                placeholder="Ex. 5"
                aria-label="Remise du nouveau statut, en pour cent"
              />
            </div>
            <div><span className="record-caption">{THRESHOLD_LABEL}</span>
              <Input
                form="class-new"
                name="threshold"
                inputMode="numeric"
                placeholder="0 = dès l'inscription"
                aria-label="Palier du nouveau statut, en euros HTVA"
              />
            </div>
            <div className="row-actions">
              <Form method="post" id="class-new">
                <Button
                  name="intent"
                  value="class-create"
                >
                  Ajouter
                </Button>
              </Form>
            </div>
          </li>
        </ul>
      </Disclosure>
      {classes.length > 0 && architects.items.length > 0 && (
        <Disclosure
          className="class-card"
          title="Statut des architectes"
          aside={architects.total}
          defaultOpen={showTiers}
        >
          <ul className="record-list tier-members" id="statuts" tabIndex={-1}>
            {architects.items.map((u) => (
              <li key={u.id}>
                <div><Link to={`/app/activite/${u.id}`}>{u.name}</Link></div>
                <div className="class-volume"><span className="record-caption">{VOLUME_LABEL}</span>{money(u.volume)} HTVA</div>
                <div><span className="record-caption">Statut choisi</span>
                  <Form method="post" className="class-pick">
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
                    <Button variant="secondary" aria-label={`Enregistrer le statut de ${u.name}`}>Enregistrer</Button>
                  </Form>
                </div>
                <div><span className="record-caption">Remise actuelle</span>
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
                </div>
              </li>
            ))}
          </ul>
          <PageLinks page={architects} target="statuts" label="Statut des architectes" />
        </Disclosure>
      )}
    </>
  );
}
