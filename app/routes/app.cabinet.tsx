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
import { useEffect, useRef, useState } from "react";
import db from "../db.server";
import { context, type Context } from "../services/context.server";
import { createInvite } from "../services/auth.server";
import { appUrl, mikadoAlertEmail, sendMail } from "../services/mail.server";
import { placesEnabled } from "../services/places.server";
import {
  FirmRefused,
  addMember,
  ensureFirmId,
  firmMembers,
  firmMissing,
  getFirm,
  moveMember,
  openMemberRequests,
  requestMember,
  saveFirm,
  saveLogo,
  setOwner,
} from "../services/firm.server";
import { AddressFields } from "../components/firm/AddressFields";
import { FirmPreview } from "../components/firm/FirmPreview";
import { normalizeVat as normalizeVatClient, type Address } from "../domain/address";
import {
  LEGAL_FORMS,
  VAT_REGIMES,
  displayName,
  formatIban,
  legalLines,
  normalizeIban,
  vatMention,
} from "../domain/firm-legal";

/** Libellé d'un champ facultatif. */
function Optional({ children }: { children: string }) {
  return (
    <>
      {children} <span className="firm-optional">facultatif</span>
    </>
  );
}

export const meta = () => [{ title: "Mon cabinet · Mikado Deco Pro" }];

/**
 * Compte dont on lit le cabinet : l'architecte connecté, ou pour Mikado Deco
 * l'architecte choisi dans « Accès » (?compte=).
 */
async function target(request: Request, c: Context) {
  if (c.embedded || !c.user) throw redirect("/app");
  const admin = c.user.role === "admin";
  const id = admin
    ? Number(new URL(request.url).searchParams.get("compte"))
    : c.user.id;
  if (admin && (!Number.isInteger(id) || id <= 0))
    throw redirect("/app/utilisateurs");
  const u = await db.user.findUnique({
    where: { id },
    select: { id: true, name: true, role: true, firmOwner: true },
  });
  if (!u || u.role !== "architect")
    throw new Response("Architecte introuvable", { status: 404 });
  const firmId = (await ensureFirmId(u.id))!;
  // Le titulaire a pu changer depuis la lecture.
  const owner = admin
    ? false
    : (await db.user.findUnique({ where: { id }, select: { firmOwner: true } }))
        ?.firmOwner ?? false;
  return {
    id: u.id,
    name: u.name,
    own: !admin,
    admin,
    owner,
    canEdit: admin || owner,
    firmId,
  };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const t = await target(request, c);
  const [firm, members, requests] = await Promise.all([
    getFirm(t.firmId),
    firmMembers(t.firmId),
    openMemberRequests(t.firmId),
  ]);
  const architects = t.admin
    ? await db.user.findMany({
        where: { role: "architect", house: false, active: true, NOT: { firmId: t.firmId } },
        orderBy: { name: "asc" },
        select: { id: true, name: true, firm: { select: { name: true } } },
      })
    : [];
  return {
    firm,
    missing: firmMissing(firm),
    who: t,
    members: members.map(({ lastLoginAt, ...m }) => ({
      ...m,
      lastLoginAt: lastLoginAt?.toISOString() ?? null,
    })),
    requests: requests.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      createdAt: r.createdAt.toISOString(),
    })),
    architects: architects.map((a) => ({
      id: a.id,
      label: a.firm?.name ? `${a.name} · ${a.firm.name}` : a.name,
    })),
    search: placesEnabled(),
  };
}

const text = (form: FormData, k: string) => String(form.get(k) ?? "");

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  const t = await target(request, c);
  const form = await request.formData();
  const intent = text(form, "intent");
  const editIntents = ["save", "logo", "logo-remove"];
  if (editIntents.includes(intent) && !t.canEdit)
    return { error: "Seul le titulaire du cabinet modifie la fiche." };
  try {
    if (intent === "logo") {
      const file = form.get("logo");
      if (!(file instanceof File) || !file.size)
        return { error: "Choisissez un fichier." };
      await saveLogo(t.firmId, file);
      return { ok: "Logo enregistré." };
    }
    if (intent === "logo-remove") {
      await saveLogo(t.firmId, null);
      return { ok: "Logo retiré." };
    }
    if (intent === "member-request") {
      if (!t.owner) return { error: "Seul le titulaire ajoute un architecte." };
      const r = await requestMember(t.firmId, t.id, {
        name: form.get("name"),
        email: form.get("email"),
      });
      const firm = await getFirm(t.firmId);
      await sendMail({
        to: [mikadoAlertEmail()],
        subject: `Cabinet : ${t.name} demande un accès pour ${r.name}`,
        text: [
          `${t.name} (${firm.name || "cabinet sans nom"}) demande un accès pour un architecte de son cabinet.`,
          `${r.name} · ${r.email}`,
          `\nCréez l'accès ou écartez la demande dans Accès : ${appUrl()}/app/utilisateurs`,
        ].join("\n"),
        idempotencyKey: `firm-member-request-${r.id}`,
      });
      return {
        ok: `Demande envoyée pour ${r.name}. Mikado Deco crée son accès et vous prévient.`,
      };
    }
    if (intent.startsWith("member-") && !t.admin)
      return { error: "Action réservée à Mikado Deco." };
    if (intent === "member-add") {
      const u = await addMember(t.firmId, {
        name: form.get("name"),
        email: form.get("email"),
      });
      const link = new URL(
        `/invitation/${await createInvite(u.id)}`,
        new URL(request.url).origin,
      ).toString();
      return { ok: `Accès créé pour ${u.name}, dans ce cabinet.`, link };
    }
    if (intent === "member-owner") {
      await setOwner(t.firmId, Number(form.get("user")));
      return { ok: "Titulaire changé." };
    }
    if (intent === "member-out") {
      await moveMember(Number(form.get("user")), "new");
      return { ok: "Architecte sorti du cabinet : il a maintenant son propre cabinet." };
    }
    if (intent === "member-attach") {
      await moveMember(Number(form.get("user")), t.firmId);
      return { ok: "Architecte rattaché au cabinet." };
    }
    await saveFirm(t.firmId, {
      kind: form.get("kind") ?? "company",
      name: form.get("name") ?? "",
      street: form.get("street") ?? "",
      box: form.get("box") ?? "",
      postalCode: form.get("postalCode") ?? "",
      city: form.get("city") ?? "",
      country: form.get("country") ?? "BE",
      placeId: form.get("placeId") ?? "",
      vat: form.get("vat") ?? "",
      tradeName: form.get("tradeName") ?? "",
      legalForm: form.get("legalForm") ?? "",
      vatRegime: form.get("vatRegime") ?? "liable",
      rpm: form.get("rpm") ?? "",
      iban: form.get("iban") ?? "",
      bic: form.get("bic") ?? "",
      orderNumber: form.get("orderNumber") ?? "",
      contactFirstName: form.get("contactFirstName") ?? "",
      contactLastName: form.get("contactLastName") ?? "",
      phone: form.get("phone") ?? "",
      email: form.get("email") ?? "",
      website: form.get("website") ?? "",
    });
    return { ok: "Fiche enregistrée." };
  } catch (e) {
    if (e instanceof FirmRefused) return { error: e.message };
    if (e instanceof Error && "issues" in e)
      return { error: "Vérifiez les champs, l'e-mail notamment." };
    throw e;
  }
}

export default function Cabinet() {
  const { firm, missing, who, members, requests, architects, search } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const nav = useNavigation();
  const busy = nav.state !== "idle";
  // Le message est en haut de page : on y revient après chaque envoi.
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) feedback.current?.scrollIntoView({ block: "center" });
  }, [result]);

  // Fiche en cours de saisie, pour l'aperçu.
  const [kind, setKind] = useState(firm.kind);
  const [name, setName] = useState(firm.name);
  const [vat, setVat] = useState(firm.vat);
  const firmLegal = () => ({
    tradeName: firm.tradeName,
    legalForm: firm.legalForm,
    vatRegime: firm.vatRegime,
    rpm: firm.rpm,
    iban: firm.iban ? formatIban(firm.iban) : "",
    bic: firm.bic,
    orderNumber: firm.orderNumber,
  });
  const [legal, setLegal] = useState(firmLegal);
  const setL = (patch: Partial<ReturnType<typeof firmLegal>>) =>
    setLegal((l) => ({ ...l, ...patch }));
  // Personne de contact : à défaut, le nom du compte, à confirmer.
  const firmContact = () => {
    const [first, ...rest] = who.name.trim().split(/\s+/);
    const empty = !firm.contactFirstName && !firm.contactLastName;
    return {
      contactFirstName: empty ? first || "" : firm.contactFirstName,
      contactLastName: empty ? rest.join(" ") : firm.contactLastName,
      phone: firm.phone,
      email: firm.email,
      website: firm.website,
    };
  };
  const [contact, setContact] = useState(firmContact);
  const [address, setAddress] = useState<Address>({
    street: firm.street,
    box: firm.box,
    postalCode: firm.postalCode,
    city: firm.city,
    country: firm.country,
  });
  // Après l'enregistrement, la fiche relue remplace la saisie.
  useEffect(() => {
    setKind(firm.kind);
    setName(firm.name);
    setVat(firm.vat);
    setLegal(firmLegal());
    setContact(firmContact());
    setAddress({
      street: firm.street,
      box: firm.box,
      postalCode: firm.postalCode,
      city: firm.city,
      country: firm.country,
    });
  }, [firm.version]);

  const individual = kind === "individual";
  const owner = members.find((m) => m.firmOwner);
  const ro = !who.canEdit;
  const logoSrc = `/app/cabinet/logo?v=${firm.version}${who.own ? "" : `&compte=${who.id}`}`;
  const title = who.own
    ? "Mon cabinet"
    : firm.name || `Cabinet de ${who.name}`;

  return (
    <main className="workspace cabinet-page firm-page">
      {who.admin && (
        <Link className="back-link" to="/app/utilisateurs">
          ← Retour aux accès
        </Link>
      )}
      <header className="list-header">
        <div>
          <h1>{title}</h1>
          <p>
            {who.own ? "Vos" : "Ses"} propositions portent le nom, l'adresse et
            le logo du cabinet. Mikado Deco n'y apparaît pas.
          </p>
        </div>
      </header>
      {missing.length > 0 && (
        <p className="notice" role="status">
          À compléter pour partager une proposition : {missing.join(", ")}.
        </p>
      )}
      {firm.legacyParsed && who.canEdit && (
        <p className="notice" role="status">
          L'adresse a été reprise de l'ancienne fiche. Vérifiez-la, puis
          enregistrez.
        </p>
      )}
      {firm.legacyAddress && who.canEdit && (
        <p className="notice" role="status">
          Ancienne adresse à ressaisir : « {firm.legacyAddress.replace(/\n/g, ", ")} ».
        </p>
      )}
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
              <div className="invite-link">
                <input
                  readOnly
                  aria-label="Lien d'invitation"
                  value={result.link}
                  onFocus={(e) => e.target.select()}
                />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="firm-layout">
        <Form
          method="post"
          className="firm-main"
          key={firm.version}
          aria-label="Fiche du cabinet"
        >
          {ro && (
            <p className="firm-readonly">
              Seul le titulaire du cabinet
              {owner ? `, ${owner.name},` : ""} modifie cette fiche.
            </p>
          )}
          <fieldset className="list-card firm-card" disabled={ro}>
            <legend className="firm-card-title">Contact</legend>
            <div className="firm-fields">
              <label>
                Prénom
                <input
                  name="contactFirstName"
                  value={contact.contactFirstName}
                  onChange={(e) =>
                    setContact({ ...contact, contactFirstName: e.target.value })
                  }
                  maxLength={80}
                  autoComplete="given-name"
                />
              </label>
              <label>
                Nom
                <input
                  name="contactLastName"
                  value={contact.contactLastName}
                  onChange={(e) =>
                    setContact({ ...contact, contactLastName: e.target.value })
                  }
                  maxLength={80}
                  autoComplete="family-name"
                />
              </label>
              <label>
                Téléphone
                <input
                  name="phone"
                  type="tel"
                  value={contact.phone}
                  onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                  maxLength={40}
                  autoComplete="tel"
                  placeholder="+32 2 000 00 00"
                />
              </label>
              <label>
                E-mail
                <input
                  name="email"
                  type="email"
                  value={contact.email}
                  onChange={(e) => setContact({ ...contact, email: e.target.value })}
                  maxLength={250}
                  autoComplete="email"
                />
              </label>
              <label className="firm-wide">
                <Optional>Site web</Optional>
                <input
                  name="website"
                  value={contact.website}
                  onChange={(e) => setContact({ ...contact, website: e.target.value })}
                  maxLength={250}
                  autoComplete="url"
                  placeholder="www.votre-cabinet.be"
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="list-card firm-card" disabled={ro}>
            <legend className="firm-card-title">{individual ? "Indépendant" : "Société"}</legend>
            <div className="firm-kind" role="radiogroup" aria-label="Forme du cabinet">
              <label className={kind === "company" ? "is-on" : undefined}>
                <input
                  type="radio"
                  name="kind"
                  value="company"
                  checked={kind === "company"}
                  onChange={() => setKind("company")}
                />
                <strong>Société</strong>
                <small>SRL, SA, association d'architectes…</small>
              </label>
              <label className={individual ? "is-on" : undefined}>
                <input
                  type="radio"
                  name="kind"
                  value="individual"
                  checked={individual}
                  onChange={() => {
                    setKind("individual");
                    if (!name && who.name) setName(who.name);
                  }}
                />
                <strong>Indépendant</strong>
                <small>Personne physique, en nom propre</small>
              </label>
            </div>
            <div className="firm-fields">
              <label className={individual ? undefined : "firm-wide-2"}>
                {individual ? "Nom et prénom" : "Dénomination"}
                <input
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={150}
                  autoComplete={individual ? "name" : "organization"}
                  placeholder={individual ? "Anne Lemaire" : "Atelier Lemaire"}
                />
                {!individual && (
                  <small className="firm-help">Telle qu'inscrite à la Banque-Carrefour des Entreprises.</small>
                )}
              </label>
              {individual ? (
                <label>
                  <Optional>Nom commercial</Optional>
                  <input
                    name="tradeName"
                    value={legal.tradeName}
                    onChange={(e) => setL({ tradeName: e.target.value })}
                    maxLength={150}
                    placeholder="Studio Lemaire"
                  />
                </label>
              ) : (
                <label>
                  Forme juridique
                  <select
                    name="legalForm"
                    value={legal.legalForm}
                    onChange={(e) => setL({ legalForm: e.target.value })}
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
              )}
              {individual && <input type="hidden" name="legalForm" value="" />}
              <label>
                Numéro d'entreprise
                <input
                  name="vat"
                  value={vat}
                  onChange={(e) => setVat(e.target.value)}
                  maxLength={20}
                  placeholder="BE0123456789"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <small className="firm-help">
                  Numéro BCE, aussi numéro de TVA. Les chiffres de contrôle sont vérifiés.
                </small>
              </label>
              <label>
                Régime TVA
                <select
                  name="vatRegime"
                  value={legal.vatRegime}
                  onChange={(e) => setL({ vatRegime: e.target.value })}
                >
                  {VAT_REGIMES.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
                <small className="firm-help">
                  Imprimé « {vatMention(normalizeVatClient(vat) || "BE0123456789", legal.vatRegime)} ».
                </small>
              </label>
              {!individual ? (
                <label>
                  Tribunal de l'entreprise (RPM)
                  <input
                    name="rpm"
                    value={legal.rpm}
                    onChange={(e) => setL({ rpm: e.target.value })}
                    maxLength={60}
                    placeholder="Bruxelles"
                  />
                  <small className="firm-help">Celui du siège, comme sur vos factures : « RPM Bruxelles ».</small>
                </label>
              ) : (
                <input type="hidden" name="rpm" value="" />
              )}
              <label className={individual ? "firm-wide" : undefined}>
                <Optional>N° à l'Ordre des architectes</Optional>
                <input
                  name="orderNumber"
                  value={legal.orderNumber}
                  onChange={(e) => setL({ orderNumber: e.target.value })}
                  maxLength={30}
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="list-card firm-card" disabled={ro}>
            <legend className="firm-card-title">Adresse</legend>
            <AddressFields
              value={address}
              onChange={setAddress}
              initialPlaceId={firm.placeId}
              search={search && !ro}
            />
          </fieldset>

          <fieldset className="list-card firm-card" disabled={ro}>
            <legend className="firm-card-title">Paiement</legend>
            <div className="firm-fields">
              <label className="firm-wide-2">
                <Optional>IBAN</Optional>
                <input
                  name="iban"
                  value={legal.iban}
                  onChange={(e) => setL({ iban: e.target.value })}
                  maxLength={42}
                  placeholder="BE68 5390 0754 7034"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                />
                <small className="firm-help">
                  Imprimé en bas de vos propositions s'il est rempli, pour que le client sache où payer.
                </small>
              </label>
              <label>
                <Optional>BIC</Optional>
                <input
                  name="bic"
                  value={legal.bic}
                  onChange={(e) => setL({ bic: e.target.value })}
                  maxLength={11}
                  placeholder="GEBABEBB"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
              </label>
            </div>
          </fieldset>

          {!ro && (
            <div className="firm-save">
              <button className="primary" name="intent" value="save" disabled={busy}>
                {busy && nav.formData?.get("intent") === "save"
                  ? "Enregistrement…"
                  : "Enregistrer la fiche"}
              </button>
            </div>
          )}
        </Form>

        <aside className="firm-side">
          <section className="list-card firm-card" aria-labelledby="firm-preview">
            <h2 className="firm-card-title" id="firm-preview">
              {who.own ? "Sur vos propositions" : "Sur ses propositions"}
            </h2>
            <FirmPreview
              name={displayName({ kind, name, tradeName: legal.tradeName, legalForm: legal.legalForm })}
              address={address}
              legal={legalLines({
                kind,
                name,
                ...legal,
                vat: normalizeVatClient(vat),
                iban: normalizeIban(legal.iban),
              })}
              contact={contact}
              logo={firm.hasLogo ? logoSrc : null}
            />
          </section>

          <section className="list-card firm-card firm-logo" aria-labelledby="firm-logo">
            <h2 className="firm-card-title" id="firm-logo">
              Logo
            </h2>
            {who.canEdit ? (
              <>
                <Form method="post" encType="multipart/form-data" className="firm-logo-form">
                  <label className="firm-drop">
                    {firm.hasLogo ? (
                      <img src={logoSrc} alt={`Logo de ${firm.name || "ce cabinet"}`} />
                    ) : (
                      <span>Choisir un fichier</span>
                    )}
                    <small>PNG, JPEG ou WebP, 1 Mo au plus</small>
                    <input
                      type="file"
                      name="logo"
                      accept="image/png,image/jpeg,image/webp"
                      required
                      onChange={(e) => e.currentTarget.form?.requestSubmit()}
                    />
                  </label>
                  <input type="hidden" name="intent" value="logo" />
                  <noscript>
                    <button>Envoyer le logo</button>
                  </noscript>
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
              </>
            ) : (
              <div className="firm-drop is-static">
                {firm.hasLogo ? (
                  <img src={logoSrc} alt={`Logo de ${firm.name || "ce cabinet"}`} />
                ) : (
                  <span className="muted">Aucun logo</span>
                )}
              </div>
            )}
          </section>

          <section className="list-card firm-card" aria-labelledby="firm-members">
            <h2 className="firm-card-title" id="firm-members">
              Architectes du cabinet
            </h2>
            <ul className="firm-members">
              {members.map((m) => (
                <li key={m.id} className={m.active ? undefined : "is-off"}>
                  <span className="firm-avatar" aria-hidden="true">
                    {m.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="firm-member-name">
                    <strong>
                      {m.name}
                      {m.id === who.id && who.own ? " · vous" : ""}
                    </strong>
                    <small>
                      {m.email}
                      {!m.ready ? " · invitation envoyée" : ""}
                      {!m.active ? " · accès retiré" : ""}
                    </small>
                  </span>
                  {m.firmOwner && <span className="firm-badge">Titulaire</span>}
                  {who.admin && (
                    <Form method="post" className="firm-member-actions">
                      <input type="hidden" name="user" value={m.id} />
                      {!m.firmOwner && (
                        <button className="text-button" name="intent" value="member-owner">
                          Nommer titulaire
                        </button>
                      )}
                      {members.length > 1 && (
                        <button className="text-button" name="intent" value="member-out">
                          Sortir du cabinet
                        </button>
                      )}
                    </Form>
                  )}
                </li>
              ))}
            </ul>
            {requests.length > 0 && (
              <ul className="firm-members is-pending" aria-label="Demandes en cours">
                {requests.map((r) => (
                  <li key={r.id}>
                    <span className="firm-avatar" aria-hidden="true">
                      {r.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="firm-member-name">
                      <strong>{r.name}</strong>
                      <small>{r.email}</small>
                    </span>
                    <span className="firm-badge is-wait">
                      {who.admin ? (
                        <Link to="/app/utilisateurs">À traiter</Link>
                      ) : (
                        "Chez Mikado Deco"
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {(who.owner || who.admin) && (
              <Form method="post" className="firm-add" key={members.length + requests.length}>
                <p className="firm-help">
                  {who.admin
                    ? "Créez l'accès d'un architecte de ce cabinet. Il partagera la fiche, la classe et le chiffre."
                    : "Un collègue travaille avec vous ? Il partagera la fiche du cabinet et sa remise : le chiffre de vos devis s'additionne. Mikado Deco crée son accès."}
                </p>
                <div className="firm-fields">
                  <label>
                    Nom
                    <input name="name" required maxLength={150} autoComplete="off" />
                  </label>
                  <label>
                    E-mail
                    <input
                      name="email"
                      type="email"
                      required
                      maxLength={250}
                      autoComplete="off"
                    />
                  </label>
                </div>
                <button
                  name="intent"
                  value={who.admin ? "member-add" : "member-request"}
                  disabled={busy}
                >
                  {who.admin ? "Créer l'accès" : "Demander l'ajout"}
                </button>
              </Form>
            )}
            {who.admin && architects.length > 0 && (
              <Form method="post" className="firm-attach">
                <label>
                  Rattacher un architecte existant
                  <select name="user" required defaultValue="">
                    <option value="" disabled>
                      Choisir…
                    </option>
                    {architects.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
                <small className="firm-help">
                  Ses devis déjà faits restent dans le chiffre de son ancien cabinet.
                </small>
                <button name="intent" value="member-attach" disabled={busy}>
                  Rattacher
                </button>
              </Form>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
