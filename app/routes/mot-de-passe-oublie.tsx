import {
  Form,
  redirect,
  useActionData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { Logo } from "../components/Logo";
import { isStandalone } from "../services/mode.server";
import {
  assertSameOrigin,
  currentUser,
  requestPasswordReset,
} from "../services/auth.server";
import { pageTitle } from "../domain/brand";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Mot de passe oublié")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  if (await currentUser(request)) throw redirect("/app");
  return null;
}

export async function action({ request }: ActionFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  assertSameOrigin(request);
  const email = String((await request.formData()).get("email") || "").slice(
    0,
    250,
  );
  await requestPasswordReset(request, email);
  // Même réponse que l'adresse ait un compte ou non.
  return { sent: true as const, email: email.trim() };
}

export default function MotDePasseOublie() {
  const { t, tx } = useT();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  return (
    <main className="auth-page">
      <LangSwitch className="lang-corner" />
      <div className="auth-card">
        <p className="auth-brand">
          <Logo />
        </p>
        {result?.sent ? (
          <>
            <h1>{t("Vérifiez vos e-mails")}</h1>
            <p className="muted" role="status">
              {tx("Si un accès pro existe pour {gras}, un e-mail vient de partir avec un lien pour choisir un nouveau mot de passe. Le lien vaut une heure.", { gras: <strong>{result.email}</strong> })}
            </p>
            <p className="muted">
              {t("Rien reçu après quelques minutes ? Regardez dans les indésirables, ou vérifiez l'adresse et recommencez.")}
            </p>
            <a className="button primary" href="/connexion">
              {t("Retour à la connexion")}
            </a>
            <p className="auth-signup">
              <a href="/mot-de-passe-oublie">{t("Essayer une autre adresse")}</a>
            </p>
          </>
        ) : (
          <Form method="post">
            <h1>{t("Mot de passe oublié")}</h1>
            <p className="muted">
              {t("Indiquez l'e-mail de votre accès. Nous vous envoyons un lien pour choisir un nouveau mot de passe.")}
            </p>
            <label>
              {t("E-mail")}
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                autoFocus
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? t("Envoi…") : t("Recevoir le lien")}
            </button>
            <p className="auth-signup">
              <a href="/connexion">{t("Retour à la connexion")}</a>
            </p>
          </Form>
        )}
      </div>
    </main>
  );
}
