import { Disclosure } from "../components/Disclosure";
import { useEffect, useState } from "react";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  useLocation,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { changePassword } from "../services/auth.server";
import { PasswordField } from "../components/PasswordField";
import { context } from "../services/context.server";
import { architectStatus } from "../services/classes.server";
import { percent } from "../domain/dashboard";
import { Swatch } from "../components/dashboard/Swatch";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { pageTitle } from "../domain/brand";
import { LANGS, LANG_NAMES, langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { getMarginAlert, saveMarginAlert } from "../services/firm.server";
import { officeTeam } from "../services/office.server";
import { Optional } from "../components/Optional";
import { useToast } from "../components/ui/Toast";
import { publicError } from "../services/errors.server";
import { SALES_TERMS_URL } from "../domain/legal";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { NativeSelect } from "~/components/ui/native-select";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Mon compte")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
  const url = new URL(request.url);
  if (url.searchParams.get("onglet") === "parrainage")
    throw redirect("/app/parrainage");
  if (url.searchParams.has("qui") || url.searchParams.has("page"))
    throw redirect(`/app${url.search}#activite`);
  const architect = c.user.role !== "admin" ? c.user : null;
  const [tier, marginAlert, team] = await Promise.all([
    architect ? architectStatus(c.shop, architect.id) : null,
    // Réglage de l'éditeur de devis, venu de Mon bureau (audit du 15/12/2026) ;
    // privé, Mikado Deco ne le lit pas.
    architect ? getMarginAlert(architect.id) : null,
    architect ? officeTeam(architect.id) : null,
  ]);
  return {
    name: c.user.name,
    email: c.user.email,
    admin: !architect,
    demo: c.demo,
    tier,
    marginAlert,
    // Le seuil vaut pour tout le bureau : la personne qui l'a créé le règle.
    marginEditable: Boolean(team?.isOwner),
    // Numéro de TVA de Mikado Deco, s'il est réglé (ancien pied de page).
    vat: process.env.SELLER_VAT || "",
    // Mot de passe changé : la page le dit une fois, au retour.
    changed: url.searchParams.get("mot-de-passe") === "change",
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw redirect("/app");
  const form = await request.formData();
  if (form.get("intent") === "margin-alert") {
    if (c.user.role === "admin") return { marginError: "Ce réglage appartient au bureau." };
    if (!(await officeTeam(c.user.id)).isOwner)
      return { marginError: "Seule la personne qui a créé le bureau règle ce seuil." };
    try {
      const v = await saveMarginAlert(c.user.id, form.get("marginAlert"));
      return v === null
        ? { ok: "Alerte de marge retirée." }
        : { ok: "Alerte sous {v} % de marge enregistrée.", vars: { v } };
    } catch (e) {
      const r = publicError(e, "compte-marge", "Seuil refusé.");
      return { marginError: r.error, marginVars: r.vars };
    }
  }
  if (c.demo)
    return { error: "Démonstration : le mot de passe ne se change pas ici." };
  const current = String(form.get("current") || "").slice(0, 250);
  const next = String(form.get("password") || "").slice(0, 250);
  if (next !== String(form.get("confirm") || "").slice(0, 250))
    return { error: "Les deux nouveaux mots de passe ne sont pas identiques." };
  try {
    return await changePassword(request, c.user.id, current, next);
  } catch (e) {
    if (e instanceof Response) throw e;
    return {
      ...publicError(e, "compte-mot-de-passe", "Le mot de passe n'a pas changé."),
    };
  }
}

function PasswordBlock({ email, changed }: { email: string; changed: boolean }) {
  const { t } = useT();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state === "submitting";
  const error = result && "error" in result && result.error ? t(result.error) : "";
  const [open, setOpen] = useState(Boolean(error));
  return (
    <section className="account-block" aria-labelledby="password-title">
      <h2 id="password-title" className="visually-hidden">{t("Mot de passe")}</h2>
      {changed && !open && (
        <p role="status" className="success">
          {t("Mot de passe changé. Autres appareils déconnectés.")}
        </p>
      )}
      {open ? (
        <Form method="post" className="account-password-form">
          {/* Pour le gestionnaire de mots de passe du navigateur. */}
          <Input
            type="email"
            name="username"
            autoComplete="username"
            value={email}
            readOnly
            style={{ display: "none" }}
          />
          <label>
            {t("Mot de passe actuel")}
            <PasswordField
              name="current"
              aria-label={t("Mot de passe actuel")}
              autoComplete="current-password"
              required
              autoFocus
            />
          </label>
          <label>
            {t("Nouveau mot de passe (10 caractères min.)")}
            <PasswordField
              name="password"
              aria-label={t("Nouveau mot de passe (10 caractères min.)")}
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          <label>
            {t("Confirmer le nouveau mot de passe")}
            <PasswordField
              name="confirm"
              aria-label={t("Confirmer le nouveau mot de passe")}
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <p className="muted">
            {t("Vos autres appareils seront déconnectés.")}
          </p>
          <div className="account-password-actions">
            <Button disabled={busy}>
              {t("Enregistrer le mot de passe")}
            </Button>
            <Button variant="secondary" type="button" onClick={() => setOpen(false)}>
              {t("Annuler")}
            </Button>
          </div>
        </Form>
      ) : (
        <Button variant="secondary" type="button" onClick={() => setOpen(true)}>
          {t("Changer le mot de passe")}
        </Button>
      )}
    </section>
  );
}

/** Langue de l'outil et des e-mails : un seul réglage, ici (audit du 15/12/2026). */
function LangSelect() {
  const { lang, t } = useT();
  const { pathname, search } = useLocation();
  return (
    <Form method="post" action="/langue" reloadDocument className="account-lang-form">
      <input type="hidden" name="next" value={pathname + search} />
      <label>
        {t("Langue de l’outil et de vos e-mails")}
        <NativeSelect
          name="lang"
          defaultValue={lang}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
        >
          {LANGS.map((l) => (
            <option key={l} value={l} lang={l}>
              {LANG_NAMES[l]}
            </option>
          ))}
        </NativeSelect>
      </label>
    </Form>
  );
}

/** Seuil d'alerte de marge : enregistré en quittant le champ, avec un message. */
function MarginAlert({ value, editable }: { value: number | null; editable: boolean }) {
  const { t } = useT();
  const fetcher = useFetcher<typeof action>();
  const toast = useToast();
  const data = fetcher.data;
  useEffect(() => {
    if (data && "ok" in data && data.ok) toast(t(data.ok, "vars" in data ? data.vars : undefined));
  }, [data, toast, t]);
  const error = data && "marginError" in data && data.marginError ? t(data.marginError, "marginVars" in data ? data.marginVars : undefined) : "";
  return (
    <Disclosure className="account-block account-margin" id="margin-title"
      title={t("Alerte de marge")} aside={value === null ? null : `${value} %`} defaultOpen={Boolean(error)}>
      <p className="muted">{t("Privé. Alerte quand votre marge passe sous ce seuil.")}</p>
      {editable ? (
        <fetcher.Form method="post" className="account-margin-form">
          <input type="hidden" name="intent" value="margin-alert" />
          <label>
            <Optional>{t("Alerter sous cette marge (%)")}</Optional>
            <Input
              name="marginAlert"
              inputMode="numeric"
              defaultValue={value ?? ""}
              placeholder={t("Ex. 15")}
              size={4}
              aria-invalid={error ? true : undefined}
              onBlur={(e) => {
                if (e.currentTarget.value.trim() !== String(value ?? ""))
                  e.currentTarget.form?.requestSubmit();
              }}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </fetcher.Form>
      ) : (
        <p>{value === null ? t("Aucun seuil.") : t("Alerte sous {marginAlert} %.", { marginAlert: value })}</p>
      )}
    </Disclosure>
  );
}

export default function Account() {
  const { t, tx, money, lang } = useT();
  const d = useLoaderData<typeof loader>();
  const current = d.tier?.current ?? null;
  const next = d.tier?.next ?? null;
  return (
    <main className="workspace account-page">
      <AccountHero title="Mon compte" />

      {d.admin ? (
        <Button asChild variant="secondary" className="mb-6">
          <Link to="/mark">{t("Identité visuelle")}</Link>
        </Button>
      ) : <AccountTabs current="profil" />}

      <div className="account-profile">
        <section className="account-block">
          <h2>{t("Votre accès")}</h2>
          <p>
            <strong>{d.name}</strong>
            <br />
            {d.email}
          </p>
        </section>

        {!d.admin && <Disclosure className="account-block" id="account-language" title={t("Langue")} aside={LANG_NAMES[lang]}>
          <LangSelect />
        </Disclosure>}

        <PasswordBlock email={d.email} changed={d.changed} />

        {d.tier && (
          <Disclosure className="account-block" title={t("Votre statut")} aside={current?.name}>
            <div className="account-class-now">
              {current && <Swatch name={current.name} small />}
              <strong>{current ? current.name : t("Pas encore de statut")}</strong>
              {current && <span>{tx("{v1} de remise", { v1: percent(current.discountPercent) })}</span>}
            </div>
            {next ? (
              <p>
                {tx("Statut {name} ({v1}) dans {v2} HTVA.", { name: next.name, v1: percent(next.discountPercent), v2: money(d.tier.remaining) })}
              </p>
            ) : (
              <p>{t("Vous êtes à la remise la plus haute.")}</p>
            )}
          </Disclosure>
        )}

        {!d.admin && <MarginAlert value={d.marginAlert} editable={d.marginEditable} />}
        {/* L'outil n'a plus de pied de page (Cyril, 14/12/2026 : « sur un
            logiciel pro, pas besoin des conditions et de la langue en bas de
            toutes les pages ») : tout est ici, avec la langue plus haut. */}
        <Disclosure className="account-block" id="account-legal" title={t("Contact et conditions")}>
          <h2>Mikado Deco</h2>
          <p>
            {t("Rue du Doyenné 75, 1180 Uccle")}
            {d.vat ? (
              <>
                <br />
                {t("TVA")} {d.vat}
              </>
            ) : null}
            <br />
            <a href="mailto:shop@mikadodeco.be">{t("shop@mikadodeco.be")}</a>
            <br />
            <a href="https://www.mikadodeco.be" target="_blank" rel="noreferrer">
              {t("mikadodeco.be")}
            </a>
          </p>
          <ul className="account-legal-links">
            <li>
              <a href="/conditions">{t("Conditions d'utilisation")}</a>
            </li>
            <li>
              <a href="/mentions-legales">{t("Mentions légales")}</a>
            </li>
            <li>
              <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
                {t("Conditions de vente")}
              </a>
            </li>
          </ul>
        </Disclosure>

        {!d.demo && (
          <Form method="post" action="/deconnexion" className="account-logout">
            <Button variant="secondary">{t("Se déconnecter")}</Button>
            <Button variant="link" name="intent" value="all">
              {t("Déconnecter tous les appareils")}
            </Button>
          </Form>
        )}
      </div>
    </main>
  );
}
