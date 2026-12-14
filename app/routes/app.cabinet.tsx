import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { liste } from "../lib/liste";
import { useEffect, useRef, useState } from "react";
import db from "../db.server";
import { context, type Context } from "../services/context.server";
import {
  firmMissing,
  firmMissingFields,
  getFirm,
  quoteReturn,
  lockedFields,
  saveFirm,
  saveLogo,
  saveTermsPdf,
  getMarginAlert,
  saveMarginAlert,
  storedFirmIssue,
  FirmIssueError,
} from "../services/firm.server";
import { pageTitle } from "../domain/brand";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { OfficeTeamCard } from "../components/account/OfficeTeam";
import {
  inviteColleague,
  officeTeam,
  OfficeRefused,
  reinviteColleague,
  setColleagueCommit,
  transferQuotes,
  removeColleague,
} from "../services/office.server";
import { withFullName } from "../domain/person";
import { Optional } from "../components/Optional";
import { INDIVIDUAL, LEGAL_FORMS, formatIban } from "../domain/firm-legal";
import { FirmAddress } from "../components/account/FirmAddress";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { errorFields } from "../domain/fields";

/** Mention « facultatif » à côté d'un libellé. */

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Mon bureau")) },
];

/**
 * Compte dont on lit la fiche : l'architecte connecté, ou pour Mikado Deco
 * l'architecte choisi dans « Accès » (?compte=).
 */
async function target(request: Request, c: Context) {
  if (c.embedded || !c.user) throw redirect("/app");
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
  // En-tête de Mon compte, le même que sur Activité et Parrainage.
  const account = await db.user.findUnique({
    where: { id: t.id },
    select: { createdAt: true, house: true },
  });
  const since = t.own ? account?.createdAt.toISOString() ?? null : null;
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
  // Constat 14 : seuil privé de l'architecte ; Mikado Deco ne le lit pas.
  const marginAlert = t.own ? await getMarginAlert(t.id) : null;
  return {
    firm,
    marginAlert,
    missing: firmMissing(firm),
    missingFields: firmMissingFields(firm),
    // Problème déjà présent dans la fiche (adresse sans numéro, IBAN faux) :
    // dit dès l'ouverture, pas seulement au refus (audit du 11/12/2026).
    issue: t.own && !readOnly ? storedFirmIssue(firm) : null,
    who: t,
    since: c.demo ? null : since,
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
      return r.mailed
        ? { ok: `${r.name} a reçu son invitation par e-mail.` }
        : { error: `Invitation créée, mais l'e-mail n'est pas parti. Réessayez avec « Renvoyer l’invitation ».` };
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
      return { ok: `${n} devis transféré${n > 1 ? "s" : ""}.` };
    }
    if (intent === "remove") {
      await removeColleague(t.id, Number(form.get("colleague")));
      return { ok: "Accès retiré. Ses devis restent dans le bureau." };
    }
    if (t.own && (await officeTeam(t.id)).isOwner === false)
      return { error: "Seule la personne qui a créé le bureau modifie sa fiche." };
    if (intent === "margin-alert") {
      if (!t.own) return { error: "Ce réglage appartient au bureau." };
      const v = await saveMarginAlert(t.id, form.get("marginAlert"));
      return { ok: v === null ? "Alerte de marge retirée." : `Alerte sous ${v} % de marge enregistrée.` };
    }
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
      return { ok: "Conditions de vente enregistrées. Elles seront jointes aux prochaines propositions signées." };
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
        salesTermsUrl: form.get("salesTermsUrl") ?? "",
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
    if (e instanceof FirmIssueError) return { error: e.message, field: e.field };
    const message =
      e instanceof OfficeRefused
        ? e.message
        : e instanceof Error && "issues" in e
          ? errorFields(Array.isArray(e.issues) ? e.issues[0] : undefined).message ||
            "Vérifiez les champs, l'e-mail notamment."
          : e instanceof Error
            ? e.message
            : "Vérifiez les champs, l'e-mail notamment.";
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

export default function Cabinet() {
  const { t, tx } = useT();
  const { firm, marginAlert, missing, missingFields, who, since, locked, team, house, readOnly, back, issue: stored } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  // Le refus qui nomme un champ s'affiche sous ce champ ; sinon, celui déjà
  // présent dans la fiche enregistrée.
  const issue =
    result && "field" in result && result.field
      ? { field: result.field, message: result.error }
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
  // SAFETY: locked est la liste des champs verrouillés du loader.
  const isLocked = (k: "name" | "vat") => (locked as string[]).includes(k);
  const busy = useNavigation().state !== "idle";
  // Le message est en haut de page : on y revient après chaque envoi.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!result) return;
    // Refus sur un champ : on va au champ, le message est dessous.
    const field = "field" in result && result.field
      ? document.querySelector<HTMLInputElement>(`.cabinet-form [name="${result.field}"]`)
      : null;
    if (field) {
      field.scrollIntoView({ block: "center" });
      field.focus({ preventScroll: true });
    } else feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);
  const logoSrc = `/app/cabinet/logo?v=${firm.version}${who.own ? "" : `&compte=${who.id}`}`;
  const termsSrc = `/app/cabinet/conditions?v=${firm.version}${who.own ? "" : `&compte=${who.id}`}`;
  return (
    <main className="workspace cabinet-page">
      {!who.own && (
        <Link className="back-link" to="/app/utilisateurs">
          {t("← Retour aux accès")}
        </Link>
      )}
      {who.own && <AccountHero name={who.name} admin={false} since={since} />}
      {who.own && <AccountTabs current="cabinet" />}
      {who.own ? (
        <p className="account-referral-lead cabinet-lead">
          {t("Ces informations figurent sur les propositions envoyées aux clients du bureau. Mikado Deco n'y apparaît pas.")}
        </p>
      ) : (
        <header className="list-header">
          <div>
            <h1>{t("Bureau de {name}", { name: who.name })}</h1>
            <p>
              {t("Ces informations figurent sur les propositions envoyées aux clients du bureau. Mikado Deco n'y apparaît pas.")}
            </p>
          </div>
        </header>
      )}
      {back && missing.length > 0 ? (
        <div className="firm-needed" role="status">
          <p>
            <strong>{tx("Le PDF de « {title} » attend votre fiche.", { title: back.title })}</strong>{" "}
            {readOnly
              ? t("Il manque {v1}. Demandez à {name} de compléter la fiche du bureau.", { v1: liste(missing), name: team.members.find((m) => m.owner)?.name ?? "" })
              : t("Il manque {v1}.{v2} Enregistrez, et vous revenez au devis pour préparer le PDF.", { v1: liste(missing), v2: issue ? ` À corriger aussi : ${ISSUE_LABEL.get(issue.field)}, voir sous le champ.` : "" })}
          </p>
          <Link to={back.to}>{t("Revenir au devis")}</Link>
        </div>
      ) : (
        missing.length > 0 && (
          <p className="notice" role="status">
            {tx("À compléter pour partager une proposition : {v1}.", { v1: liste(missing) })}
          </p>
        )
      )}
      <div ref={feedback}>
        {result && "error" in result && !("field" in result && result.field) && (
          <p role="alert" className="error">
            {result.error}
          </p>
        )}
        {result && "ok" in result && (
          <p role="status" className="success">
            {result.ok}
          </p>
        )}
      </div>
      {readOnly && (
        <p className="muted office-readonly">
          {tx("Fiche tenue par {name}. Une modification ? Demandez-lui.", { name: team.members.find((m) => m.owner)?.name ?? "" })}
        </p>
      )}
      <div className="cabinet-grid">
        <Form
          method="post"
          className="list-card cabinet-form"
          key={firm.version}
        >
          {back && <input type="hidden" name="retour" value={back.to} />}
          <fieldset className="unframed" disabled={readOnly}>
          <h2>{t("Identité")}</h2>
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
                aria-describedby={
                  isLocked("name") ? "identity-locked" : "own-name-hint"
                }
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
                aria-describedby={
                  isLocked("name") ? "identity-locked" : undefined
                }
              />
            </label>
          )}
          <label>
            {t("Numéro d'entreprise")}
            <input
              name="vat"
              defaultValue={firm.vat}
              autoFocus={focus === "vat"}
              maxLength={20}
              placeholder={t("BE0123456789")}
              readOnly={isLocked("vat")}
              aria-describedby={isLocked("vat") ? "identity-locked" : undefined}
            />
          </label>
          {!who.own && (
            <label className="check">
              <input
                type="checkbox"
                name="vatActive"
                defaultChecked={firm.vatActive}
              />
              {t("TVA active. Décoché pour un indépendant en franchise : le PDF dit « N° d'entreprise ».")}
            </label>
          )}
          {locked.length > 0 ? (
            <p className="cabinet-locked" id="identity-locked">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="3" y="7" width="10" height="7" rx="1.5" />
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
              </svg>
              <span>
                {tx("Fixé à l'inscription pour que vos devis restent à votre nom. Une correction ? Écrivez à {lien}.", { lien: <a href="mailto:shop@mikadodeco.be">{t("shop@mikadodeco.be")}</a> })}
              </span>
            </p>
          ) : (
            who.own && (
              <p className="muted cabinet-locked-hint">
                {tx("{v1} et le numéro d'entreprise ne se modifient plus une fois enregistrés.", { v1: individual ? t("Le nom commercial") : t("Le nom du bureau") })}
              </p>
            )
          )}
          <label>
            <Optional>{t("N° à l'Ordre des architectes")}</Optional>
            <input
              name="orderNumber"
              defaultValue={firm.orderNumber}
              maxLength={30}
            />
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
              {addressIssue.message}
            </p>
          )}
          {firm.address && !firm.street && (
            <p className="muted">
              {tx("Adresse enregistrée : « {v1} ». Reprenez-la dans les champs ci-dessus puis enregistrez.", { v1: firm.address.replace(/\n/g, ", ") })}
            </p>
          )}
          <h2 className="cabinet-sub">{t("Coordonnées")}</h2>
          <div className="cabinet-row">
            <label>
              {t("Téléphone")}
              <input
                name="phone"
                type="tel"
                defaultValue={firm.phone}
                maxLength={40}
              />
            </label>
            <label>
              {t("E-mail")}
              <input
                name="email"
                type="email"
                defaultValue={firm.email}
                maxLength={250}
              />
            </label>
          </div>
          <label>
            <Optional>{t("Site web")}</Optional>
            <input name="website" defaultValue={firm.website} maxLength={250} />
          </label>
          <label>
            <Optional>{t("Lien vers vos conditions de vente")}</Optional>
            <input
              name="salesTermsUrl"
              type="url"
              defaultValue={firm.salesTermsUrl}
              maxLength={300}
              placeholder={t("https://")}
            />
            <span className="muted">
              {t("Votre client les accepte en donnant son accord. Sans lien, il accepte les conditions indiquées dans votre proposition.")}
            </span>
          </label>
          <h2 className="cabinet-sub">{t("Compte bancaire")}</h2>
          <p className="muted">
            {t("Requis : votre client y verse l'acompte. À la contresignature, il reçoit l'IBAN, une communication structurée et un QR code de virement.")}
          </p>
          <div className="cabinet-row">
            <label>
              {t("IBAN")}
              <input
                name="iban"
                defaultValue={firm.iban ? formatIban(firm.iban) : ""}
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
              {bankIssue.message}
            </p>
          )}
          <p className="muted">
            {t("Imprimé en bas de vos propositions, pour que le client sache où payer.")}
          </p>
          <button
            className="primary"
            name="intent"
            value="save"
            disabled={busy}
          >
            {t("Enregistrer")}
          </button>
          </fieldset>
        </Form>
        <div className="list-card cabinet-logo">
          <h2>{t("Logo")}</h2>
          <div className="cabinet-logo-preview">
            {firm.hasLogo ? (
              <img src={logoSrc} alt={t("Logo de {v1}", { v1: firm.name || "ce bureau" })} />
            ) : (
              <span className="muted">{t("Aucun logo")}</span>
            )}
          </div>
          {!readOnly && (
            <div className="cabinet-logo-actions">
              {/* Un seul bouton : le choix du fichier l'envoie tout de suite
                  (Cyril, 04/12/2026 : plus de « Choose File » natif). */}
              <Form method="post" encType="multipart/form-data">
                <input type="hidden" name="intent" value="logo" />
                <label className={`button cabinet-logo-pick${busy ? " is-busy" : ""}`}>
                  {firm.hasLogo ? t("Remplacer le logo") : t("Choisir un logo")}
                  <input
                    className="visually-hidden"
                    type="file"
                    name="logo"
                    accept="image/png,image/jpeg,image/webp"
                    required
                    disabled={busy}
                    onChange={(e) => {
                      if (e.currentTarget.files?.length)
                        e.currentTarget.form?.requestSubmit();
                    }}
                  />
                </label>
              </Form>
              {firm.hasLogo && (
                <Form method="post">
                  <button
                    className="text-button"
                    name="intent"
                    value="logo-remove"
                    disabled={busy}
                  >
                    {t("Retirer le logo")}
                  </button>
                </Form>
              )}
            </div>
          )}
          {!readOnly && (
            <p className="muted cabinet-logo-hint">
              {t("PNG, JPEG ou WebP, 1 Mo au plus.")}
            </p>
          )}
        </div>
      </div>
      <div className="list-card cabinet-margin cabinet-terms">
        <h2>{t("Conditions générales de vente")}</h2>
        <p className="muted">
          {t("Votre PDF est joint à la fin de chaque proposition signée par vos clients.")}
        </p>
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
            <Form method="post" encType="multipart/form-data">
              <input type="hidden" name="intent" value="terms-pdf" />
              <label className={`button cabinet-logo-pick${busy ? " is-busy" : ""}`}>
                {firm.salesTermsPdfName ? t("Remplacer le PDF") : t("Choisir un PDF")}
                <input
                  className="visually-hidden"
                  type="file"
                  name="terms"
                  accept="application/pdf"
                  required
                  disabled={busy}
                  onChange={(e) => {
                    if (e.currentTarget.files?.length)
                      e.currentTarget.form?.requestSubmit();
                  }}
                />
              </label>
            </Form>
            {firm.salesTermsPdfName && (
              <Form method="post">
                <button
                  className="text-button"
                  name="intent"
                  value="terms-pdf-remove"
                  disabled={busy}
                >
                  {t("Retirer le PDF")}
                </button>
              </Form>
            )}
          </div>
        )}
        {!readOnly && (
          <p className="muted cabinet-logo-hint">{t("PDF, 3 Mo au plus.")}</p>
        )}
      </div>
      {who.own && (
        <div className="list-card cabinet-margin">
          <h2>{t("Alerte de marge")}</h2>
          <p className="muted">
            {t("Privé : visible dans vos devis seulement, jamais dans le PDF, chez le client ni en mode présentation. La marge compare votre prix au client et votre prix pro Mikado Pro, livraison comprise.")}
          </p>
          {readOnly ? (
            <p>{marginAlert === null ? t("Aucun seuil.") : t("Alerte sous {marginAlert} %.", { marginAlert })}</p>
          ) : (
            <Form method="post" className="cabinet-margin-form">
              <label>
                <Optional>{t("Alerter sous cette marge (%)")}</Optional>
                <input
                  name="marginAlert"
                  inputMode="numeric"
                  defaultValue={marginAlert ?? ""}
                  placeholder={t("Ex. 15")}
                  size={4}
                />
              </label>
              <button name="intent" value="margin-alert" disabled={busy}>
                {t("Enregistrer")}
              </button>
            </Form>
          )}
        </div>
      )}
      <OfficeTeamCard
        team={team}
        house={house}
        editable={who.own && team.isOwner}
        busy={busy}
      />
    </main>
  );
}
