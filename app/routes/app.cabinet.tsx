import { errorFields } from "../domain/fields";
import { isOneOf } from "../domain/one-of";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  useNavigation,
  useSearchParams,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { useEffect, useRef, useState } from "react";
import db from "../db.server";
import { context, type Context } from "../services/context.server";
import { publicError, publicMessage } from "../services/errors.server";
import {
  firmMissing,
  firmMissingFields,
  getFirm,
  quoteReturn,
  lockedFields,
  saveFirm,
  saveLogo,
  saveTermsPdf,
  storedFirmIssue,
  FirmIssueError,
} from "../services/firm.server";
import { pageTitle } from "../domain/brand";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { useToast } from "../components/ui/Toast";
import { RequestDialog } from "../components/requests/RequestDialog";
import { OfficeTeamCard } from "../components/account/OfficeTeam";
import {
  inviteColleague,
  officeTeam,
  reinviteColleague,
  setColleagueCommit,
  transferQuotes,
  removeColleague,
} from "../services/office.server";
import { Optional } from "../components/Optional";
import { INDIVIDUAL, LEGAL_FORMS, formatIban } from "../domain/firm-legal";
import { FirmAddress } from "../components/account/FirmAddress";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import type { Vars } from "../i18n/core";
import { settledOutcome, type Pending } from "../lib/fetcher-outcome";
import { tabKeyTarget } from "../lib/tabs";

/** Mention « facultatif » à côté d'un libellé. */

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Mon bureau")) },
];

/**
 * Compte dont on lit la fiche : l'architecte connecté, ou pour Mikado Deco
 * l'architecte choisi dans « Accès » (?compte=).
 */
async function target(request: Request, c: Context) {
  if (!c.user) throw redirect("/app");
  if (c.user.role !== "admin")
    return { id: c.user.id, name: c.user.name, own: true };
  const id = Number(new URL(request.url).searchParams.get("compte"));
  if (!Number.isInteger(id) || id <= 0) throw redirect("/app/utilisateurs");
  const u = await db.user.findUnique({
    where: { id },
    select: { id: true, name: true, role: true },
  });
  if (!u || u.role === "admin")
    throw new Response("Architecte introuvable", { status: 404 });
  return { id: u.id, name: u.name, own: false };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const t = await target(request, c);
  const firm = await getFirm(t.id);
  const team = await officeTeam(t.id);
  const account = await db.user.findUnique({
    where: { id: t.id },
    select: { house: true },
  });
  // Compte Mikado Studio : toute l'équipe de la boutique voit déjà tous ses
  // devis (houseTeam), inviter un collègue ne sert à rien (Cyril, 07/12/2026).
  const house = Boolean(account?.house);
  // Figés pour l'architecte une fois remplis ; Mikado Deco garde la main.
  // Un collègue lit la fiche du bureau sans la modifier.
  const readOnly = t.own && !team.isOwner;
  const locked = t.own ? lockedFields(firm) : [];
  // Venu d'un devis dont le PDF attend la fiche : on y revient une fois remplie.
  const back = t.own ? quoteReturn(new URL(request.url).searchParams.get("retour")) : null;
  const quote = back
    ? await db.quote.findFirst({
        where: { id: Number(back.split("/").pop()), ownerId: t.id },
        select: { title: true },
      })
    : null;
  return {
    firm,
    missing: firmMissing(firm),
    missingFields: firmMissingFields(firm),
    // Problème déjà présent dans la fiche (adresse sans numéro, IBAN faux) :
    // dit dès l'ouverture, pas seulement au refus (audit du 11/12/2026).
    issue: t.own && !readOnly ? storedFirmIssue(firm) : null,
    who: t,
    locked,
    team,
    house,
    readOnly,
    back: quote ? { to: back!, title: quote.title } : null,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const t = await target(request, c);
  const form = await request.formData();
  const intent = String(form.get("intent"));
  try {
    // Équipe du bureau : la personne qui l'a créé invite et retire.
    if (intent === "invite") {
      if (!t.own) return { error: "Invitez depuis le compte de l'architecte." };
      const r = await inviteColleague(t.id, {
        firstName: form.get("firstName") ?? "",
        lastName: form.get("lastName") ?? "",
        email: form.get("email") ?? "",
      });
      const vars: Vars = { name: r.name };
      return r.mailed
        ? { ok: "{name} a reçu son invitation par e-mail.", vars }
        : { error: "Invitation créée, mais l'e-mail n'est pas parti. Réessayez avec « Renvoyer l’invitation »." };
    }
    if (intent === "reinvite") {
      const r = await reinviteColleague(t.id, Number(form.get("colleague")));
      return r.mailed
        ? { ok: "Nouvelle invitation envoyée, valable 7 jours. L'ancien lien ne fonctionne plus." }
        : { error: "L'e-mail n'est pas parti. Réessayez dans un instant ou écrivez à Mikado Pro." };
    }
    if (intent === "commit-on" || intent === "commit-off") {
      await setColleagueCommit(t.id, Number(form.get("colleague")), intent === "commit-on");
      return { ok: intent === "commit-on" ? "Ce collègue peut à nouveau engager le bureau." : "Ce collègue prépare ; il n'envoie plus, ne commande plus et ne contresigne plus." };
    }
    if (intent === "transfer") {
      const n = await transferQuotes(t.id, Number(form.get("colleague")), Number(form.get("to")));
      const vars: Vars = { n };
      return { ok: n > 1 ? "{n} devis transférés." : "{n} devis transféré.", vars };
    }
    if (intent === "remove") {
      await removeColleague(t.id, Number(form.get("colleague")));
      return { ok: "Accès retiré. Ses devis restent dans le bureau." };
    }
    if (t.own && (await officeTeam(t.id)).isOwner === false)
      return { error: "Seule la personne qui a créé le bureau modifie sa fiche." };
    if (intent === "logo") {
      const file = form.get("logo");
      if (!(file instanceof File) || !file.size)
        return { error: "Choisissez un fichier." };
      await saveLogo(t.id, file);
      return { ok: "Logo enregistré." };
    }
    if (intent === "logo-remove") {
      await saveLogo(t.id, null);
      return { ok: "Logo retiré." };
    }
    if (intent === "terms-pdf") {
      const file = form.get("terms");
      if (!(file instanceof File) || !file.size)
        return { error: "Choisissez un fichier." };
      await saveTermsPdf(t.id, file);
      return { ok: "Conditions de vente enregistrées." };
    }
    if (intent === "terms-pdf-remove") {
      await saveTermsPdf(t.id, null);
      return { ok: "Conditions de vente retirées." };
    }
    await saveFirm(
      t.id,
      {
        name: form.get("name") ?? "",
        street: form.get("street") ?? "",
        box: form.get("box") ?? "",
        postalCode: form.get("postalCode") ?? "",
        city: form.get("city") ?? "",
        country: form.get("country") ?? "BE",
        vat: form.get("vat") ?? "",
        legalForm: form.get("legalForm") ?? "",
        // Champ retiré de la fiche (Cyril, 05/12/2026) : on garde la valeur saisie avant.
        rpm: form.get("rpm") ?? (await getFirm(t.id)).rpm,
        iban: form.get("iban") ?? "",
        bic: form.get("bic") ?? "",
        orderNumber: form.get("orderNumber") ?? "",
        phone: form.get("phone") ?? "",
        email: form.get("email") ?? "",
        website: form.get("website") ?? "",
        // CGV : le PDF seul (audit du 15/12/2026). Un ancien lien reste
        // modifiable tant qu'il existe, sinon on garde la valeur enregistrée.
        salesTermsUrl: form.get("salesTermsUrl") ?? (await getFirm(t.id)).salesTermsUrl,
      },
      t.own
        ? { lockIdentity: true }
        : { vatActive: form.get("vatActive") === "on" },
    );
    // Fiche complète et venue d'un devis : retour au devis, PDF à préparer.
    const back = t.own ? quoteReturn(String(form.get("retour") || "")) : null;
    if (back && !firmMissing(await getFirm(t.id)).length)
      return redirect(`${back}?pdf=1`);
    return { ok: "Fiche enregistrée." };
  } catch (e) {
    if (e instanceof FirmIssueError) return { ...publicError(e, "cabinet"), field: e.field };
    const message =
      e instanceof Error && "issues" in e
        ? (errorFields(Array.isArray(e.issues) ? e.issues[0] : undefined).message ||
          "Vérifiez les champs, l'e-mail notamment.")
        : publicMessage(e, "cabinet", "Vérifiez les champs, l'e-mail notamment.");
    return { error: message };
  }
}

const ISSUE_LABEL: ReadonlyMap<string, string> = new Map(Object.entries({
  street: "l'adresse",
  postalCode: "le code postal",
  city: "la commune",
  iban: "l'IBAN",
  bic: "le BIC",
}));

// Onglets de Mon bureau (audit du 15/12/2026) : un seul formulaire pour
// Identité et Paiement, les sections cachées restent envoyées.
const SECTIONS = [
  ["identite", "Identité"],
  ["paiement", "Paiement"],
  ["documents", "Documents"],
  ["equipe", "Équipe"],
] as const;
type Section = (typeof SECTIONS)[number][0];
const sectionOf = (field: string): Section =>
  field === "iban" || field === "bic" ? "paiement" : "identite";

/**
 * Retirer un fichier du bureau (logo, CGV) part tout de suite ; « Annuler »
 * renvoie le fichier lu juste avant le retrait. Le message attend la réponse
 * du serveur : un refus s'affiche à sa place.
 */
function useRemoveWithUndo() {
  const fetcher = useFetcher<{ ok?: string; error?: string; vars?: Vars }>();
  const toast = useToast();
  const { t } = useT();
  const pending = useRef<Pending | null>(null);
  useEffect(() => {
    const out = settledOutcome(fetcher.state, fetcher.data, pending.current);
    if (!out) return;
    pending.current = null;
    if ("error" in out) toast(t(out.error, out.vars));
    else if (out.done) toast(out.done, out.undo);
  }, [fetcher.state, fetcher.data]);
  return {
    busy: fetcher.state !== "idle",
    remove: async (o: {
      src: string;
      intent: string;
      field: string;
      fileName: string;
      done: string;
    }) => {
      const blob = await fetch(o.src).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
      pending.current = {
        done: o.done,
        undo: blob
          ? () => {
              const fd = new FormData();
              fd.append("intent", o.intent);
              fd.append(o.field, new File([blob], o.fileName, { type: blob.type }));
              // Le fichier revient sans message ; un refus s'affiche.
              pending.current = { done: "" };
              fetcher.submit(fd, { method: "post", encType: "multipart/form-data" });
            }
          : undefined,
      };
      fetcher.submit({ intent: `${o.intent}-remove` }, { method: "post" });
    },
  };
}

/** Choix d'un fichier envoyé dès qu'il est choisi (Cyril, 04/12/2026). */
function FilePick({
  intent,
  field,
  accept,
  label,
  busy,
}: {
  intent: string;
  field: string;
  accept: string;
  label: string;
  busy: boolean;
}) {
  return (
    <Form method="post" encType="multipart/form-data">
      <input type="hidden" name="intent" value={intent} />
      <label className={`button cabinet-logo-pick${busy ? " is-busy" : ""}`}>
        {label}
        <input
          className="visually-hidden"
          type="file"
          name={field}
          accept={accept}
          required
          disabled={busy}
          onChange={(e) => {
            if (e.currentTarget.files?.length) e.currentTarget.form?.requestSubmit();
          }}
        />
      </label>
    </Form>
  );
}

export default function Cabinet() {
  const { t, tx, list } = useT();
  const { firm, missing, missingFields, who, locked, team, house, readOnly, back, issue: stored } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const toast = useToast();
  // Le refus qui nomme un champ s'affiche sous ce champ ; sinon, celui déjà
  // présent dans la fiche enregistrée.
  const issue =
    result && "field" in result && result.field
      ? { field: result.field, message: result.error, vars: "vars" in result ? result.vars : undefined }
      : result && "ok" in result
        ? null
        : stored;
  const addressIssue = issue && ["street", "postalCode", "city"].includes(issue.field) ? issue : null;
  const bankIssue = issue && (issue.field === "iban" || issue.field === "bic") ? issue : null;
  const [legalForm, setLegalForm] = useState(firm.legalForm);
  // Un indépendant signe de son nom : le nom commercial est facultatif.
  const individual = legalForm === INDIVIDUAL;
  // Venu d'un devis : le curseur va droit au premier champ qui manque.
  // SAFETY: missingFields est la liste des champs manquants du loader.
  const focus = back && !readOnly ? ((missingFields as string[])[0] ?? (addressIssue ? "street" : undefined)) : undefined;
  const [params] = useSearchParams();
  const [section, setSection] = useState<Section>(() => {
    const asked = params.get("section");
    if (isOneOf(SECTIONS.map(([k]) => k), asked)) return asked;
    return focus ? sectionOf(focus) : "identite";
  });
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  // SAFETY: locked est la liste des champs verrouillés du loader.
  const isLocked = (k: "name" | "vat") => (locked as string[]).includes(k);
  const busy = useNavigation().state !== "idle";
  const removal = useRemoveWithUndo();
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => setDirty(false), [firm.version]);
  // Onglet ouvert par l'adresse ou par une erreur : visible dans la rangée qui défile.
  useEffect(() => {
    const tab = document.getElementById(`cabinet-tab-${section}`);
    const row = tab?.parentElement;
    if (tab && row) row.scrollLeft = tab.offsetLeft - row.offsetLeft - 16;
  }, [section]);
  useEffect(() => {
    if (!result) return;
    if ("ok" in result) {
      if (result.ok) toast(t(result.ok, "vars" in result ? result.vars : undefined));
      return;
    }
    // Refus sur un champ : on ouvre son onglet et on y va, le message est dessous.
    const name = "field" in result ? result.field : undefined;
    if (name) setSection(sectionOf(name));
    requestAnimationFrame(() => {
      const field = name
        ? document.querySelector<HTMLInputElement>(`.cabinet-form [name="${name}"]`)
        : null;
      if (field) {
        field.scrollIntoView({ block: "center" });
        field.focus({ preventScroll: true });
      } else feedback.current?.scrollIntoView({ block: "center" });
    });
  }, [result, toast, t]);
  const suffix = who.own ? "" : `&compte=${who.id}`;
  const logoSrc = `/app/cabinet/logo?v=${firm.version}${suffix}`;
  const termsSrc = `/app/cabinet/conditions?v=${firm.version}${suffix}`;
  const owner = team.members.find((m) => m.owner)?.name ?? "";
  const pending = Boolean(back && missing.length > 0);
  const missingText = list(missing.map((m) => t(m)));
  return (
    <main className="workspace cabinet-page">
      {!who.own && (
        <Link className="back-link" to="/app/utilisateurs">
          {t("← Retour aux accès")}
        </Link>
      )}
      {who.own ? (
        <>
          <AccountHero title="Mon bureau" />
          <AccountTabs current="cabinet" />
        </>
      ) : (
        <header className="list-header">
          <div>
            <h1>{t("Bureau de {name}", { name: who.name })}</h1>
          </div>
        </header>
      )}
      {pending ? (
        <div className="firm-needed" role="status">
          <p>
            <strong>{tx("Le PDF de « {title} » attend votre fiche.", { title: back!.title })}</strong>{" "}
            {readOnly
              ? t("Il manque {v1}. Demandez à {name} de compléter.", { v1: missingText, name: owner })
              : t("Il manque {v1}.{v2} Enregistrez pour revenir au devis.", {
                  v1: missingText,
                  v2: issue
                    ? ` ${t("À corriger aussi : {v1}, voir sous le champ.", { v1: t(ISSUE_LABEL.get(issue.field) ?? issue.field) })}`
                    : "",
                })}
          </p>
          <Link to={back!.to}>{t("Revenir au devis")}</Link>
        </div>
      ) : (
        missing.length > 0 && (
          <p className="notice" role="status">
            {tx("À compléter pour partager une proposition : {v1}.", { v1: missingText })}
          </p>
        )
      )}
      <div ref={feedback}>
        {result && "error" in result && result.error && !("field" in result && result.field) && (
          <p role="alert" className="error">
            {t(result.error, "vars" in result ? result.vars : undefined)}
          </p>
        )}
      </div>
      {readOnly && (
        <p className="muted office-readonly">
          {tx("Modifiable par {name}.", { name: owner })}
        </p>
      )}
      <div className="cabinet-tabs" role="tablist" aria-label={t("Mon bureau")}>
        {SECTIONS.map(([key, label], i) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`cabinet-tab-${key}`}
            aria-selected={section === key}
            aria-controls={`cabinet-${key}`}
            tabIndex={section === key ? 0 : -1}
            onClick={() => setSection(key)}
            onKeyDown={(e) => {
              const to = tabKeyTarget(e.key, i, SECTIONS.length);
              if (to === null) return;
              e.preventDefault();
              const next = SECTIONS[to][0];
              setSection(next);
              document.getElementById(`cabinet-tab-${next}`)?.focus();
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <Form
        method="post"
        className="cabinet-form"
        key={firm.version}
        onChange={() => setDirty(true)}
      >
        {back && <input type="hidden" name="retour" value={back.to} />}
        <fieldset className="unframed" disabled={readOnly}>
          <div
            className="list-card cabinet-panel"
            id="cabinet-identite"
            role="tabpanel"
            aria-labelledby="cabinet-tab-identite"
            hidden={section !== "identite"}
          >
            <p className="muted cabinet-panel-lead">
              {t("Imprimé sur vos propositions. Mikado Deco n'y apparaît pas.")}
            </p>
            <label>
              {t("Forme juridique")}
              <select
                name="legalForm"
                value={legalForm}
                onChange={(e) => setLegalForm(e.target.value)}
                autoFocus={focus === "legalForm"}
              >
                <option value="" disabled>
                  {t("Choisir…")}
                </option>
                {LEGAL_FORMS.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {individual ? (
              <label>
                <Optional>{t("Nom commercial")}</Optional>
                <input
                  name="name"
                  defaultValue={firm.name}
                  autoFocus={focus === "name"}
                  maxLength={150}
                  readOnly={isLocked("name")}
                  aria-describedby={isLocked("name") ? "identity-locked" : "own-name-hint"}
                />
                {!isLocked("name") && (
                  <span className="muted field-hint" id="own-name-hint">
                    {tx("Sans nom commercial, vos propositions sont à votre nom{v1}.", { v1: firm.person ? ` : ${firm.person}` : "" })}
                  </span>
                )}
              </label>
            ) : (
              <label>
                {t("Nom du bureau")}
                <input
                  name="name"
                  defaultValue={firm.name}
                  autoFocus={focus === "name"}
                  maxLength={150}
                  readOnly={isLocked("name")}
                  aria-describedby={isLocked("name") ? "identity-locked" : undefined}
                />
              </label>
            )}
            <label>
              {t("Numéro d'entreprise")}
              <input
                name="vat"
                defaultValue={firm.vat}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                autoFocus={focus === "vat"}
                maxLength={20}
                placeholder={t("BE0123456789")}
                readOnly={isLocked("vat")}
                aria-describedby={isLocked("vat") ? "identity-locked" : undefined}
              />
            </label>
            {!who.own && (
              <label className="check">
                <input type="checkbox" name="vatActive" defaultChecked={firm.vatActive} />
                {t("TVA active. Décochez en franchise : le PDF dira « N° d’entreprise ».")}
              </label>
            )}
            {locked.length > 0 ? (
              <p className="cabinet-locked" id="identity-locked">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <rect x="3" y="7" width="10" height="7" rx="1.5" />
                  <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
                </svg>
                <span>
                  {tx("Fixé à l’inscription. {lien}", {
                    lien: (
                      <button type="button" className="text-button" onClick={() => setAsking(true)}>
                        {t("Demander une correction")}
                      </button>
                    ),
                  })}
                </span>
              </p>
            ) : (
              who.own && (
                <p className="muted cabinet-locked-hint">
                  {tx("{v1} et numéro d'entreprise : définitifs une fois enregistrés.", { v1: individual ? t("Le nom commercial") : t("Le nom du bureau") })}
                </p>
              )
            )}
            <label>
              <Optional>{t("N° à l'Ordre des architectes")}</Optional>
              <input name="orderNumber" defaultValue={firm.orderNumber} autoCorrect="off" spellCheck={false} maxLength={30} />
            </label>
            <h2 className="cabinet-sub">{t("Adresse du siège")}</h2>
            <FirmAddress
              initial={{
                street: firm.street,
                box: firm.box,
                postalCode: firm.postalCode,
                city: firm.city,
                country: firm.country,
              }}
              autoFocus={focus === "street"}
            />
            {addressIssue && (
              <p role="alert" className="error firm-field-issue">
                {t(addressIssue.message, addressIssue.vars)}
              </p>
            )}
            {firm.address && !firm.street && (
              <p className="muted">
                {tx("Ancienne adresse : « {v1} ». Reportez-la ci-dessus.", { v1: firm.address.replace(/\n/g, ", ") })}
              </p>
            )}
            <h2 className="cabinet-sub">{t("Coordonnées")}</h2>
            <div className="cabinet-row">
              <label>
                {t("Téléphone")}
                <input name="phone" type="tel" autoComplete="tel" defaultValue={firm.phone} maxLength={40} />
              </label>
              <label>
                {t("E-mail")}
                <input name="email" type="email" autoComplete="email" defaultValue={firm.email} maxLength={250} />
              </label>
            </div>
            <label>
              <Optional>{t("Site web")}</Optional>
              <input
                name="website"
                defaultValue={firm.website}
                maxLength={250}
                inputMode="url"
                autoComplete="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </label>
            {/* Ancien lien vers les CGV : visible tant qu'il existe, pour le retirer. */}
            {firm.salesTermsUrl && (
              <label>
                <Optional>{t("Lien vers vos conditions de vente")}</Optional>
                <input
                  name="salesTermsUrl"
                  type="url"
                  defaultValue={firm.salesTermsUrl}
                  maxLength={300}
                />
              </label>
            )}
          </div>
          <div
            className="list-card cabinet-panel"
            id="cabinet-paiement"
            role="tabpanel"
            aria-labelledby="cabinet-tab-paiement"
            hidden={section !== "paiement"}
          >
            <h2>{t("Compte bancaire")}</h2>
            <p className="muted">{t("Requis pour l’acompte de vos clients.")}</p>
            <div className="cabinet-row">
              <label>
                {t("IBAN")}
                <input
                  name="iban"
                  defaultValue={firm.iban ? formatIban(firm.iban) : ""}
                  autoFocus={focus === "iban"}
                  maxLength={42}
                  placeholder={t("BE00 0000 0000 0000")}
                  autoCapitalize="characters"
                  spellCheck={false}
                />
              </label>
              <label>
                <Optional>{t("BIC")}</Optional>
                <input
                  name="bic"
                  defaultValue={firm.bic}
                  maxLength={11}
                  autoCapitalize="characters"
                  spellCheck={false}
                />
              </label>
            </div>
            {bankIssue && (
              <p role="alert" className="error firm-field-issue">
                {t(bankIssue.message, bankIssue.vars)}
              </p>
            )}
          </div>
          {!readOnly && (dirty || pending) && (
            <div className="cabinet-savebar" role="region" aria-label={t("Enregistrer")}>
              <span>{dirty ? t("Modifications non enregistrées") : t("Fiche à compléter")}</span>
              <button className="primary" name="intent" value="save" disabled={busy}>
                {t("Enregistrer")}
              </button>
            </div>
          )}
        </fieldset>
      </Form>
      <div
        className="cabinet-docs"
        id="cabinet-documents"
        role="tabpanel"
        aria-labelledby="cabinet-tab-documents"
        hidden={section !== "documents"}
      >
        <div className="list-card cabinet-logo">
          <h2>{t("Logo")}</h2>
          <div className="cabinet-logo-preview">
            {firm.hasLogo ? (
              <img src={logoSrc} alt={firm.name ? t("Logo de {v1}", { v1: firm.name }) : t("Logo du bureau")} />
            ) : (
              <span className="muted">{t("Aucun logo")}</span>
            )}
          </div>
          {!readOnly && (
            <div className="cabinet-logo-actions">
              <FilePick
                intent="logo"
                field="logo"
                accept="image/png,image/jpeg,image/webp"
                label={firm.hasLogo ? t("Remplacer le logo") : t("Choisir un logo")}
                busy={busy || removal.busy}
              />
              {firm.hasLogo && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy || removal.busy}
                  onClick={() =>
                    removal.remove({
                      src: logoSrc,
                      intent: "logo",
                      field: "logo",
                      fileName: "logo",
                      done: t("Logo retiré."),
                    })
                  }
                >
                  {t("Retirer le logo")}
                </button>
              )}
            </div>
          )}
          {!readOnly && (
            <p className="muted cabinet-logo-hint">{t("PNG, JPEG ou WebP, 1 Mo au plus.")}</p>
          )}
        </div>
        <div className="list-card cabinet-logo cabinet-terms">
          <h2>{t("Conditions générales de vente")}</h2>
          <p className="muted">{t("Joint à chaque proposition signée.")}</p>
          <p>
            {firm.salesTermsPdfName ? (
              <a href={termsSrc} target="_blank" rel="noreferrer">
                {firm.salesTermsPdfName}
              </a>
            ) : (
              <span className="muted">{t("Aucun PDF.")}</span>
            )}
          </p>
          {!readOnly && (
            <div className="cabinet-logo-actions">
              <FilePick
                intent="terms-pdf"
                field="terms"
                accept="application/pdf"
                label={firm.salesTermsPdfName ? t("Remplacer le PDF") : t("Choisir un PDF")}
                busy={busy || removal.busy}
              />
              {firm.salesTermsPdfName && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy || removal.busy}
                  onClick={() =>
                    removal.remove({
                      src: termsSrc,
                      intent: "terms-pdf",
                      field: "terms",
                      fileName: firm.salesTermsPdfName || "conditions-de-vente.pdf",
                      done: t("Conditions de vente retirées."),
                    })
                  }
                >
                  {t("Retirer le PDF")}
                </button>
              )}
            </div>
          )}
          {!readOnly && <p className="muted cabinet-logo-hint">{t("PDF, 3 Mo au plus.")}</p>}
        </div>
      </div>
      <div
        id="cabinet-equipe"
        role="tabpanel"
        aria-labelledby="cabinet-tab-equipe"
        hidden={section !== "equipe"}
      >
        <OfficeTeamCard
          team={team}
          house={house}
          firm={firm.name}
          editable={who.own && team.isOwner}
          busy={busy}
        />
      </div>
      {asking && (
        <RequestDialog
          message={`${t("Correction du nom ou du numéro d'entreprise du bureau :")} `}
          onClose={() => setAsking(false)}
        />
      )}
    </main>
  );
}
