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

/** Mention « facultatif » à côté d'un libellé. */

export const meta = () => [{ title: pageTitle("Mon bureau") }];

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
          ? ((e as { issues?: { message?: string }[] }).issues?.[0]?.message ??
            "Vérifiez les champs, l'e-mail notamment.")
          : e instanceof Error
            ? e.message
            : "Vérifiez les champs, l'e-mail notamment.";
    return { error: message };
  }
}

const ISSUE_LABEL: Record<string, string> = {
  street: "l'adresse",
  postalCode: "le code postal",
  city: "la commune",
  iban: "l'IBAN",
  bic: "le BIC",
};

export default function Cabinet() {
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
  const focus = back && !readOnly ? ((missingFields as string[])[0] ?? (addressIssue ? "street" : undefined)) : undefined;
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
  return (
    <main className="workspace cabinet-page">
      {!who.own && (
        <Link className="back-link" to="/app/utilisateurs">
          ← Retour aux accès
        </Link>
      )}
      {who.own && <AccountHero name={who.name} admin={false} since={since} />}
      {who.own && <AccountTabs current="cabinet" />}
      {who.own ? (
        <p className="account-referral-lead cabinet-lead">
          Ces informations figurent sur les propositions envoyées aux clients
          du bureau. Mikado Deco n'y apparaît pas.
        </p>
      ) : (
        <header className="list-header">
          <div>
            <h1>{`Bureau de ${who.name}`}</h1>
            <p>
              Ces informations figurent sur les propositions envoyées aux
              clients du bureau. Mikado Deco n'y apparaît pas.
            </p>
          </div>
        </header>
      )}
      {back && missing.length > 0 ? (
        <div className="firm-needed" role="status">
          <p>
            <strong>Le PDF de « {back.title} » attend votre fiche.</strong>{" "}
            {readOnly
              ? `Il manque ${liste(missing)}. Demandez à ${team.members.find((m) => m.owner)?.name} de compléter la fiche du bureau.`
              : `Il manque ${liste(missing)}.${issue ? ` À corriger aussi : ${ISSUE_LABEL[issue.field]}, voir sous le champ.` : ""} Enregistrez, et vous revenez au devis pour préparer le PDF.`}
          </p>
          <Link to={back.to}>Revenir au devis</Link>
        </div>
      ) : (
        missing.length > 0 && (
          <p className="notice" role="status">
            À compléter pour partager une proposition : {liste(missing)}.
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
          Fiche tenue par {team.members.find((m) => m.owner)?.name}. Une
          modification ? Demandez-lui.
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
          <h2>Identité</h2>
          <label>
            Forme juridique
            <select
              name="legalForm"
              value={legalForm}
              onChange={(e) => setLegalForm(e.target.value)}
              autoFocus={focus === "legalForm"}
            >
              <option value="" disabled>
                Choisir…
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
              <Optional>Nom commercial</Optional>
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
                  Sans nom commercial, vos propositions sont à votre nom
                  {firm.person ? ` : ${firm.person}` : ""}.
                </span>
              )}
            </label>
          ) : (
            <label>
              Nom du bureau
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
            Numéro d'entreprise
            <input
              name="vat"
              defaultValue={firm.vat}
              autoFocus={focus === "vat"}
              maxLength={20}
              placeholder="BE0123456789"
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
              TVA active. Décoché pour un indépendant en franchise : le PDF dit
              « N° d'entreprise ».
            </label>
          )}
          {locked.length > 0 ? (
            <p className="cabinet-locked" id="identity-locked">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="3" y="7" width="10" height="7" rx="1.5" />
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
              </svg>
              <span>
                Fixé à l'inscription pour que vos devis restent à votre nom. Une
                correction ? Écrivez à{" "}
                <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>.
              </span>
            </p>
          ) : (
            who.own && (
              <p className="muted cabinet-locked-hint">
                {individual ? "Le nom commercial" : "Le nom du bureau"} et le
                numéro d'entreprise ne se modifient plus une fois enregistrés.
              </p>
            )
          )}
          <label>
            <Optional>N° à l'Ordre des architectes</Optional>
            <input
              name="orderNumber"
              defaultValue={firm.orderNumber}
              maxLength={30}
            />
          </label>
          <h2 className="cabinet-sub">Adresse du siège</h2>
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
              Adresse enregistrée : « {firm.address.replace(/\n/g, ", ")} ».
              Reprenez-la dans les champs ci-dessus puis enregistrez.
            </p>
          )}
          <h2 className="cabinet-sub">Coordonnées</h2>
          <div className="cabinet-row">
            <label>
              Téléphone
              <input
                name="phone"
                type="tel"
                defaultValue={firm.phone}
                maxLength={40}
              />
            </label>
            <label>
              E-mail
              <input
                name="email"
                type="email"
                defaultValue={firm.email}
                maxLength={250}
              />
            </label>
          </div>
          <label>
            <Optional>Site web</Optional>
            <input name="website" defaultValue={firm.website} maxLength={250} />
          </label>
          <label>
            <Optional>Lien vers vos conditions de vente</Optional>
            <input
              name="salesTermsUrl"
              type="url"
              defaultValue={firm.salesTermsUrl}
              maxLength={300}
              placeholder="https://"
            />
            <span className="muted">
              Votre client les accepte en donnant son accord. Sans lien, il
              accepte les conditions indiquées dans votre proposition.
            </span>
          </label>
          <h2 className="cabinet-sub">Compte bancaire</h2>
          <div className="cabinet-row">
            <label>
              <Optional>IBAN</Optional>
              <input
                name="iban"
                defaultValue={firm.iban ? formatIban(firm.iban) : ""}
                maxLength={42}
                placeholder="BE00 0000 0000 0000"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </label>
            <label>
              <Optional>BIC</Optional>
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
            Imprimé en bas de vos propositions s'il est rempli, pour que le
            client sache où payer.
          </p>
          <button
            className="primary"
            name="intent"
            value="save"
            disabled={busy}
          >
            Enregistrer
          </button>
          </fieldset>
        </Form>
        <div className="list-card cabinet-logo">
          <h2>Logo</h2>
          <div className="cabinet-logo-preview">
            {firm.hasLogo ? (
              <img src={logoSrc} alt={`Logo de ${firm.name || "ce bureau"}`} />
            ) : (
              <span className="muted">Aucun logo</span>
            )}
          </div>
          {!readOnly && (
            <div className="cabinet-logo-actions">
              {/* Un seul bouton : le choix du fichier l'envoie tout de suite
                  (Cyril, 04/12/2026 : plus de « Choose File » natif). */}
              <Form method="post" encType="multipart/form-data">
                <input type="hidden" name="intent" value="logo" />
                <label className={`button cabinet-logo-pick${busy ? " is-busy" : ""}`}>
                  {firm.hasLogo ? "Remplacer le logo" : "Choisir un logo"}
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
                    Retirer le logo
                  </button>
                </Form>
              )}
            </div>
          )}
          {!readOnly && (
            <p className="muted cabinet-logo-hint">
              PNG, JPEG ou WebP, 1 Mo au plus.
            </p>
          )}
        </div>
      </div>
      {who.own && (
        <div className="list-card cabinet-margin">
          <h2>Alerte de marge</h2>
          <p className="muted">
            Privé : visible dans vos devis seulement, jamais dans le PDF, chez le
            client ni en mode présentation. La marge compare votre prix au client
            et votre prix pro Mikado Pro, livraison comprise.
          </p>
          {readOnly ? (
            <p>{marginAlert === null ? "Aucun seuil." : `Alerte sous ${marginAlert} %.`}</p>
          ) : (
            <Form method="post" className="cabinet-margin-form">
              <label>
                <Optional>Alerter sous cette marge (%)</Optional>
                <input
                  name="marginAlert"
                  inputMode="numeric"
                  defaultValue={marginAlert ?? ""}
                  placeholder="Ex. 15"
                  size={4}
                />
              </label>
              <button name="intent" value="margin-alert" disabled={busy}>
                Enregistrer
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
