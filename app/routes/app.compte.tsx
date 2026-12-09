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
import { money } from "../domain/quote";
import { Swatch } from "../components/dashboard/Dashboard";
import { AccountTabs } from "../components/account/AccountTabs";
import { AccountHero } from "../components/account/AccountHero";
import { pageTitle } from "../domain/brand";

// Mon compte (Cyril, 09/12/2026) : les réglages du compte, rien d'autre. Le
// profil (accès, mot de passe, statut) ici, le bureau dans l'onglet voisin. Le parrainage a sa propre entrée
// dans le menu, le journal « Ce qui se passe » est sur l'accueil.

export const meta = () => [{ title: pageTitle("Mon compte") }];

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
  const result = useActionData<typeof action>();
  const busy = useNavigation().state === "submitting";
  const [open, setOpen] = useState(Boolean(result?.error));
  return (
    <section className="account-block account-password" aria-labelledby="password-title">
      <h2 id="password-title">Mot de passe</h2>
      {changed && !open && (
        <p role="status" className="success">
          Mot de passe changé. Vos autres appareils sont déconnectés.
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
            Mot de passe actuel
            <PasswordField
              name="current"
              autoComplete="current-password"
              required
              autoFocus
            />
          </label>
          <label>
            Nouveau mot de passe (10 caractères au moins)
            <PasswordField
              name="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          <label>
            Confirmer le nouveau mot de passe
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
            Vos autres appareils seront déconnectés. Celui-ci reste connecté.
          </p>
          <div className="account-password-actions">
            <button className="primary" disabled={busy}>
              Enregistrer le mot de passe
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              Annuler
            </button>
          </div>
        </Form>
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          Changer le mot de passe
        </button>
      )}
    </section>
  );
}

export default function Account() {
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
          <h2>Votre accès</h2>
          <p>
            Adresse de connexion
            <br />
            <strong>{d.email}</strong>
          </p>
        </section>

        <PasswordBlock email={d.email} changed={d.changed} />

        {d.tier && (
          <section className="account-block account-class">
            <h2>Votre statut</h2>
            <div className="account-class-now">
              {current && <Swatch name={current.name} small />}
              <strong>{current ? current.name : "Pas encore de statut"}</strong>
              {current && <span>{percent(current.discount)} de remise</span>}
            </div>
            {next ? (
              <p>
                Statut {next.name} ({percent(next.discount)}) dans{" "}
                {money(d.tier.remaining)} de marchandise au prix pro HTVA.
              </p>
            ) : (
              <p>Vous êtes à la remise la plus haute.</p>
            )}
          </section>
        )}

        <section className="account-block">
          <h2>Mikado Deco</h2>
          <p>
            Rue du Doyenné 75, 1180 Uccle
            <br />
            <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>
            <br />
            <a
              href="https://www.mikadodeco.be"
              target="_blank"
              rel="noreferrer"
            >
              mikadodeco.be
            </a>
          </p>
          <a href="/conditions">Conditions d'utilisation</a>
        </section>

        {!d.demo && (
          <Form method="post" action="/deconnexion" className="account-logout">
            <button>Se déconnecter</button>
            {/* Constat 45 : tablette perdue, session oubliée ailleurs. */}
            <button className="text-button" name="intent" value="all">
              Déconnecter tous les appareils
            </button>
          </Form>
        )}
      </div>
    </main>
  );
}
