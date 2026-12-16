import { errorFields } from "../domain/fields";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../domain/form-messages";
import { isOneOf } from "../domain/one-of";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useBeforeUnload,
  useBlocker,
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
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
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
import { stickyBarBottom } from "../lib/barre";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Checkbox } from "~/components/ui/checkbox";
import { Choice } from "../components/form/Choice";
import { Champ } from "../components/form/Champ";
import { Accordion } from "../components/ui/accordion";
import { SettingsSection } from "../components/SettingsSection";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Mon bureau")) },
];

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
  const readOnly = t.own && !team.isOwner;
  const locked = t.own ? lockedFields(firm) : [];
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
    const back = t.own ? quoteReturn(String(form.get("retour") || "")) : null;
    if (back && !firmMissing(await getFirm(t.id)).length)
      return redirect(`${back}?pdf=1`);
    return { ok: "Fiche enregistrée.", saved: true };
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

const SECTIONS = [
  ["identite", "Identité"],
  ["paiement", "Paiement"],
  ["documents", "Documents"],
  ["equipe", "Équipe"],
] as const;
type Section = (typeof SECTIONS)[number][0];
const sectionOf = (field: string): Section =>
  field === "iban" || field === "bic" ? "paiement" : "identite";

// Le message fait partie du libellé. Le cadrer avec son champ dans la place
// laissée par le bandeau, la barre d'enregistrement et le clavier virtuel.
function showInvalidField(field: HTMLInputElement) {
  const viewport = window.visualViewport;
  const bar = field.form?.querySelector(".cabinet-savebar");
  const top = Math.max(stickyBarBottom(), viewport?.offsetTop ?? 0);
  const bottom = Math.min(
    viewport ? viewport.offsetTop + viewport.height : window.innerHeight,
    bar?.getBoundingClientRect().top ?? Infinity,
  );
  const group = (field.closest("label") ?? field).getBoundingClientRect();
  if (group.top >= top && group.bottom <= bottom) return;
  // S'il manque quelques pixels, garder en priorité la saisie et son message.
  const start = group.height > bottom - top ? field.getBoundingClientRect().top : group.top;
  const space = Math.max(0, bottom - top - (group.bottom - start));
  window.scrollBy({ top: start - top - space / 2, behavior: "instant" });
}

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
  const [correctingAddress, setCorrectingAddress] = useState(false);
  // Le refus qui nomme un champ s'affiche sous ce champ ; sinon, celui déjà
  // présent dans la fiche enregistrée.
  const issue =
    result && "field" in result && result.field
      ? { field: result.field, message: result.error, vars: "vars" in result ? result.vars : undefined }
      : result && "ok" in result
        ? null
        : stored;
  const addressIssue = !correctingAddress && issue && ["street", "postalCode", "city"].includes(issue.field) ? issue : null;
  const bankIssue = issue && (issue.field === "iban" || issue.field === "bic") ? issue : null;
  const [legalForm, setLegalForm] = useState(firm.legalForm);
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
  // Un changement de logo ou de PDF peut aussi faire avancer la version du bureau.
  // Garder les champs montés tant que cette fiche n'a pas été enregistrée.
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const dirty = draftVersion !== null;
  const markDirty = () => setDraftVersion((version) => version ?? firm.version);
  const [checkingCity, setCheckingCity] = useState(false);
  const [invalid, setInvalid] = useState("");
  const [asking, setAsking] = useState(false);
  // SAFETY: locked est la liste des champs verrouillés du loader.
  const isLocked = (k: "name" | "vat") => (locked as string[]).includes(k);
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const saving = navigation.formData?.get("intent") === "save";
  const removal = useRemoveWithUndo();
  const feedback = useRef<HTMLDivElement>(null);
  const leave = useBlocker(({ currentLocation, nextLocation }) =>
    who.own && dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useBeforeUnload((event) => {
    if (who.own && dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  useEffect(() => {
    if (leave.state === "blocked" && !dirty) leave.proceed();
  }, [leave, dirty]);
  // Onglet ouvert par l'adresse ou par une erreur : visible dans la rangée qui défile.
  useEffect(() => {
    const tab = document.querySelector<HTMLElement>('.cabinet-tabs [aria-selected="true"]');
    const row = tab?.parentElement;
    if (tab && row) row.scrollLeft = tab.offsetLeft - row.offsetLeft - 16;
  }, [section]);
  useEffect(() => {
    if (!invalid) return;
    // Le clavier peut réduire ou décaler la fenêtre après la prise de focus.
    const reframe = () => {
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && field.name === invalid) showInvalidField(field);
    };
    const viewport = window.visualViewport;
    (viewport ?? window).addEventListener("resize", reframe);
    viewport?.addEventListener("scroll", reframe);
    return () => {
      (viewport ?? window).removeEventListener("resize", reframe);
      viewport?.removeEventListener("scroll", reframe);
    };
  }, [invalid]);
  useEffect(() => {
    // L'action répond avant la fin du rechargement. Un champ désactivé
    // ne peut pas recevoir le focus de l'erreur.
    if (!result || saving) return;
    if ("ok" in result) {
      if ("saved" in result && result.saved) setDraftVersion(null);
      if (result.ok) toast(t(result.ok, "vars" in result ? result.vars : undefined));
      return;
    }
    // Refus sur un champ : on ouvre son onglet et on y va, le message est dessous.
    const name = "field" in result ? result.field : undefined;
    if (name) setSection(sectionOf(name));
    requestAnimationFrame(() => {
      const field = name
        ? document.querySelector<HTMLElement>(`.cabinet-form :is([data-field="${name}"], [name="${name}"])`)
        : null;
      if (field) {
        field.scrollIntoView({ block: "center" });
        field.focus({ preventScroll: true });
      } else feedback.current?.scrollIntoView({ block: "center" });
    });
  }, [result, saving, toast, t]);
  const suffix = who.own ? "" : `&compte=${who.id}`;
  const logoSrc = `/app/cabinet/logo?v=${firm.version}${suffix}`;
  const termsSrc = `/app/cabinet/conditions?v=${firm.version}${suffix}`;
  const owner = team.members.find((m) => m.owner)?.name ?? "";
  const pending = Boolean(back && missing.length > 0);
  const missingText = list(missing.map((m) => t(m)));
  return (
    <Tabs
      asChild
      className="block"
      value={section}
      onValueChange={(next) => {
        if (isOneOf(SECTIONS.map(([key]) => key), next)) setSection(next);
      }}
    >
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
      <TabsList className="cabinet-tabs w-full justify-start" aria-label={t("Mon bureau")}>
        {SECTIONS.map(([key, label]) => (
          <TabsTrigger key={key} value={key} className="flex-none px-3">
            {t(label)}
          </TabsTrigger>
        ))}
      </TabsList>
      <Form
        method="post"
        className="cabinet-form"
        key={draftVersion ?? firm.version}
        onChange={(event) => {
          markDirty();
          if (addressIssue && event.target instanceof Element && event.target.closest(".postal-address"))
            setCorrectingAddress(true);
        }}
        onSubmit={() => setCorrectingAddress(false)}
        onInvalid={(event) => {
          // La validation du navigateur précède l'action, même pour un champ masqué.
          const field = event.currentTarget.querySelector<HTMLInputElement>("input:invalid");
          if (!field) return;
          event.preventDefault();
          setSection(sectionOf(field.name));
          setInvalid(field.name);
          requestAnimationFrame(() => {
            showInvalidField(field);
            field.focus({ preventScroll: true });
          });
        }}
      >
        <input type="hidden" name="intent" value="save" />
        {back && <input type="hidden" name="retour" value={back.to} />}
        <fieldset
          className="unframed [&_[data-slot=input]]:border-0 [&_[data-slot=input]]:bg-muted [&_[data-slot=input]]:shadow-none [&_[data-slot=native-select]]:border-0 [&_[data-slot=native-select]]:bg-muted [&_[data-slot=native-select]]:shadow-none"
          disabled={readOnly || saving}
        >
          <TabsContent
            className="list-card cabinet-panel"
            value="identite"
            forceMount
            hidden={section !== "identite"}
          >
            <p className="muted cabinet-panel-lead">
              {t("Imprimé sur vos propositions. Mikado Deco n'y apparaît pas.")}
            </p>
            <Champ
              label="Forme juridique"
              className="[&_[data-slot=select-trigger]]:py-0 [&_[data-slot=select-value]]:line-clamp-none [&_[data-slot=select-value]]:whitespace-normal [&_[data-slot=select-value]]:leading-tight"
            >
              <Choice
                name="legalForm"
                options={LEGAL_FORMS}
                value={legalForm}
                onValueChange={(value) => {
                  setLegalForm(value);
                  markDirty();
                }}
                disabled={readOnly || saving}
                autoFocus={focus === "legalForm"}
              />
            </Champ>
            {individual ? (
              <label>
                <Optional>{t("Nom commercial")}</Optional>
                <Input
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
                <Input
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
              <Input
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
                <Checkbox name="vatActive" defaultChecked={firm.vatActive} />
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
                      <Button variant="link" type="button" onClick={() => setAsking(true)}>
                        {t("Demander une correction")}
                      </Button>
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
              <Input name="orderNumber" defaultValue={firm.orderNumber} autoCorrect="off" spellCheck={false} maxLength={30} />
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
              checkingCity={checkingCity}
              onPending={setCheckingCity}
              issue={addressIssue}
            />
            {firm.address && !firm.street && (
              <p className="muted">
                {tx("Ancienne adresse : « {v1} ». Reportez-la ci-dessus.", { v1: firm.address.replace(/\n/g, ", ") })}
              </p>
            )}
            <h2 className="cabinet-sub">{t("Coordonnées")}</h2>
            <div className="cabinet-row">
              <label>
                {t("Téléphone")}
                <Input name="phone" type="tel" autoComplete="tel" defaultValue={firm.phone} maxLength={40} />
              </label>
              <label>
                {t("E-mail")}
                <Input
                  name="email" type="email" autoComplete="email" defaultValue={firm.email} maxLength={250}
                  pattern={EMAIL_PATTERN}
                  onChange={() => setInvalid("")}
                  aria-invalid={invalid === "email" || undefined}
                  aria-describedby={invalid === "email" ? "cabinet-email-error" : undefined}
                />
                {invalid === "email" && (
                  <span id="cabinet-email-error" role="alert" className="error">{t(EMAIL_MESSAGE)}</span>
                )}
              </label>
            </div>
            <label>
              <Optional>{t("Site web")}</Optional>
              <Input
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
                <Input
                  name="salesTermsUrl"
                  type="url"
                  defaultValue={firm.salesTermsUrl}
                  maxLength={300}
                  onChange={() => setInvalid("")}
                  aria-invalid={invalid === "salesTermsUrl" || undefined}
                  aria-describedby={invalid === "salesTermsUrl" ? "cabinet-url-error" : undefined}
                />
                {invalid === "salesTermsUrl" && (
                  <span id="cabinet-url-error" role="alert" className="error">{t("Lien des conditions de vente : une adresse en https://.")}</span>
                )}
              </label>
            )}
          </TabsContent>
          <TabsContent
            className="list-card cabinet-panel"
            value="paiement"
            forceMount
            hidden={section !== "paiement"}
          >
            <h2>{t("Compte bancaire")}</h2>
            <p className="muted">{t("Requis pour l’acompte de vos clients.")}</p>
            <div className="cabinet-row">
              <label>
                {t("IBAN")}
                <Input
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
                <Input
                  name="bic"
                  defaultValue={firm.bic}
                  maxLength={11}
                  autoCapitalize="characters"
                  spellCheck={false}
                />
              </label>
            </div>
            {bankIssue && (
              <p role="alert" className="error">
                {t(bankIssue.message, bankIssue.vars)}
          </p>
        )}
          </TabsContent>
          {!readOnly && (dirty || pending) && (
            <div className="cabinet-savebar" role="region" aria-label={t("Enregistrer")}>
              <span>{dirty ? t("Modifications non enregistrées") : t("Fiche à compléter")}</span>
              <Button disabled={busy || checkingCity} aria-busy={saving || checkingCity || undefined}>
                {saving ? t("Enregistrement…") : checkingCity ? t("Vérification…") : t("Enregistrer")}
              </Button>
            </div>
          )}
        </fieldset>
      </Form>
      <TabsContent
        className="cabinet-docs"
        value="documents"
        forceMount
        hidden={section !== "documents"}
      >
        <Accordion type="multiple" defaultValue={["logo", "terms"]}>
          <SettingsSection value="logo" title={t("Logo")}>
            <div className="cabinet-logo p-0">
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
                    <Button variant="link"
                      type="button"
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
                    </Button>
                  )}
                </div>
              )}
              {!readOnly && (
                <p className="muted cabinet-logo-hint">{t("PNG, JPEG ou WebP, 1 Mo au plus.")}</p>
              )}
            </div>
          </SettingsSection>
          <SettingsSection value="terms" title={t("Conditions générales de vente")}>
            <div className="cabinet-logo cabinet-terms p-0">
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
                    <Button variant="link"
                      type="button"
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
                    </Button>
                  )}
                </div>
              )}
              {!readOnly && <p className="muted cabinet-logo-hint">{t("PDF, 3 Mo au plus.")}</p>}
            </div>
          </SettingsSection>
        </Accordion>
      </TabsContent>
      <TabsContent
        value="equipe"
        forceMount
        hidden={section !== "equipe"}
      >
        <OfficeTeamCard
          team={team}
          house={house}
          firm={firm.name}
          editable={who.own && team.isOwner}
          busy={busy}
        />
      </TabsContent>
      {leave.state === "blocked" && dirty && (
        <ConfirmDialog
          title={t("Quitter sans enregistrer ?")}
          confirmLabel={t("Abandonner les modifications")}
          danger
          onClose={leave.reset}
          onConfirm={leave.proceed}
        >
          {t("Les modifications en cours seront perdues.")}
        </ConfirmDialog>
      )}
      {asking && (
        <RequestDialog
          message={`${t("Correction du nom ou du numéro d'entreprise du bureau :")} `}
          onClose={() => setAsking(false)}
        />
      )}
    </main>
    </Tabs>
  );
}
