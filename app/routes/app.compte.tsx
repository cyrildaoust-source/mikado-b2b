import { useState } from "react";
import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { changePassword } from "../services/auth.server";
import { isStandalone } from "../services/mode.server";
import { PasswordField } from "../components/PasswordField";
import db from "../db.server";
import { context } from "../services/context.server";
import { architectStatus } from "../services/classes.server";
import { percent } from "../domain/dashboard";
import { money } from "../domain/format";
import { Swatch } from "../components/dashboard/Dashboard";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { pageTitle } from "../domain/brand";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";
import { SALES_TERMS_URL } from "../domain/legal";

// Mon compte (Cyril, 09/12/2026) : les réglages du compte, rien d'autre. Le
// profil (accès, mot de passe, statut) ici, le bureau dans l'onglet voisin. Le parrainage a sa propre entrée
// dans le menu, le journal « Ce qui se passe » est sur l'accueil.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Mon compte")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (c.embedded || !c.user) throw redirect("/app");
  const url = new URL(request.url);
  // Anciennes adresses : l'onglet Parrainage et le journal filtré.
  if (url.searchParams.get("onglet") === "parrainage")
    throw redirect("/app/parrainage");
  if (url.searchParams.has("qui") || url.searchParams.has("page"))
    throw redirect(`/app${url.search}#activite`);
  const architect = c.user.role !== "admin" ? c.user : null;
  const [user, tier] = await Promise.all([
    db.user.findUnique({
      where: { id: c.user.id },
      select: { createdAt: true },
    }),
    architect ? architectStatus(c.shop, architect.id) : null,
  ]);
  return {
    name: c.user.name,
    email: c.user.email,
    since: user?.createdAt.toISOString() ?? null,
    admin: !architect,
    demo: c.demo,
    tier,
    // Numéro de TVA de Mikado Deco, s'il est réglé (ancien pied de page).
    vat: process.env.SELLER_VAT || "",
    // Mot de passe changé : la page le dit une fois, au retour.
    changed: url.searchParams.get("mot-de-passe") === "change",
  };
}

/** Changement de mot de passe (Cyril, 09/12/2026). */
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  if (c.embedded || !c.user || !isStandalone()) throw redirect("/app");
  if (c.demo)
    return { error: "Démonstration : le mot de passe ne se change pas ici." };
  const form = await request.formData();
  const current = String(form.get("current") || "").slice(0, 250);
  const next = String(form.get("password") || "").slice(0, 250);
  if (next !== String(form.get("confirm") || "").slice(0, 250))
    return { error: "Les deux nouveaux mots de passe ne sont pas identiques." };
  try {
    return await changePassword(request, c.user.id, current, next);
  } catch (e) {
    if (e instanceof Response) throw e;
    return {
      error: e instanceof Error ? e.message : "Le mot de passe n'a pas changé.",
    };
  }
}

function PasswordBlock({ email, changed }: { email: string; changed: boolean }) {
  const { t } = useT();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state === "submitting";
  const [open, setOpen] = useState(Boolean(result?.error));
  return (
    <section className="account-block" aria-labelledby="password-title">
      <h2 id="password-title">{t("Mot de passe")}</h2>
      {changed && !open && (
        <p role="status" className="success">
          {t("Mot de passe changé. Vos autres appareils sont déconnectés.")}
        </p>
      )}
      {open ? (
        <Form method="post" className="account-password-form">
          {/* Pour le gestionnaire de mots de passe du navigateur. */}
          <input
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
              autoComplete="current-password"
              required
              autoFocus
            />
          </label>
          <label>
            {t("Nouveau mot de passe (10 caractères au moins)")}
            <PasswordField
              name="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          <label>
            {t("Confirmer le nouveau mot de passe")}
            <PasswordField
              name="confirm"
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          {result?.error && (
            <p role="alert" className="error">
              {result.error}
            </p>
          )}
          <p className="muted">
            {t("Vos autres appareils seront déconnectés. Celui-ci reste connecté.")}
          </p>
          <div className="account-password-actions">
            <button className="primary" disabled={busy}>
              {t("Enregistrer le mot de passe")}
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              {t("Annuler")}
            </button>
          </div>
        </Form>
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          {t("Changer le mot de passe")}
        </button>
      )}
    </section>
  );
}

export default function Account() {
  const { t, tx } = useT();
  const d = useLoaderData<typeof loader>();
  const current = d.tier?.current ?? null;
  const next = d.tier?.next ?? null;
  return (
    <main className="workspace account-page">
      <AccountHero
        name={d.name}
        admin={d.admin}
        since={d.demo ? null : d.since}
      />

      {!d.admin && <AccountTabs current="profil" />}

      <div className="account-profile">
        <section className="account-block">
          <h2>{t("Votre accès")}</h2>
          <p>
            {t("Adresse de connexion")}
            <br />
            <strong>{d.email}</strong>
          </p>
        </section>

        {/* Réglage de la langue (Cyril, 13/12/2026) : ici plutôt que dans le menu. */}
        <section className="account-block" aria-labelledby="lang-title">
          <h2 id="lang-title">{t("Langue")}</h2>
          <p>{t("Langue de l'outil et des e-mails que vous recevez de Mikado Pro.")}</p>
          <LangSwitch full />
          <p className="muted">
            {t("Vos devis et leur page client se règlent à part, dans la langue de chaque client.")}
          </p>
        </section>

        <PasswordBlock email={d.email} changed={d.changed} />

        {d.tier && (
          <section className="account-block">
            <h2>{t("Votre statut")}</h2>
            <div className="account-class-now">
              {current && <Swatch name={current.name} small />}
              <strong>{current ? current.name : t("Pas encore de statut")}</strong>
              {current && <span>{tx("{v1} de remise", { v1: percent(current.discount) })}</span>}
            </div>
            {next ? (
              <p>
                {tx("Statut {name} ({v1}) dans {v2} de marchandise au prix pro HTVA.", { name: next.name, v1: percent(next.discount), v2: money(d.tier.remaining) })}
              </p>
            ) : (
              <p>{t("Vous êtes à la remise la plus haute.")}</p>
            )}
          </section>
        )}

        {/* L'outil n'a plus de pied de page (Cyril, 14/12/2026 : « sur un
            logiciel pro, pas besoin des conditions et de la langue en bas de
            toutes les pages ») : tout est ici, avec la langue plus haut. */}
        <section className="account-block">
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
        </section>

        {!d.demo && (
          <Form method="post" action="/deconnexion" className="account-logout">
            <button>{t("Se déconnecter")}</button>
            {/* Constat 45 : tablette perdue, session oubliée ailleurs. */}
            <button className="text-button" name="intent" value="all">
              {t("Déconnecter tous les appareils")}
            </button>
          </Form>
        )}
      </div>
    </main>
  );
}
