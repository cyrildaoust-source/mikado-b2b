import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { isStandalone } from "../services/mode.server";
import {
  assertSameOrigin,
  completePasswordReset,
  findPasswordReset,
  startSession,
} from "../services/auth.server";
import { pageTitle, APP_NAME } from "../domain/brand";
import { PasswordField } from "../components/PasswordField";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Nouveau mot de passe")) },
];

// Le jeton est dans l'adresse : aucune page suivante ne doit le recevoir.
export const headers = () => ({ "Referrer-Policy": "no-referrer" });

export async function loader({ params }: LoaderFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  const reset = await findPasswordReset(String(params.token));
  return reset
    ? { valid: true as const, email: reset.user.email }
    : { valid: false as const };
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  assertSameOrigin(request);
  const form = await request.formData(),
    password = String(form.get("password") || ""),
    confirm = String(form.get("confirm") || "");
  if (password !== confirm)
    return { error: "Les deux mots de passe ne sont pas identiques." };
  try {
    const userId = await completePasswordReset(String(params.token), password);
    return startSession(request, userId, "/app");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Lien invalide." };
  }
}

export default function NouveauMotDePasse() {
  const { t, tx } = useT();
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  return (
    <main className="auth-page">
      <LangSwitch className="lang-corner" />
      <div className="auth-card">
        <p className="auth-brand">{APP_NAME}</p>
        {data.valid ? (
          <Form method="post">
            <h1>{t("Nouveau mot de passe")}</h1>
            <p className="muted">{tx("Pour l'accès {email}.", { email: data.email })}</p>
            <input
              type="email"
              name="username"
              autoComplete="username"
              value={data.email}
              readOnly
              style={{ display: "none" }}
            />
            <label>
              {t("Nouveau mot de passe (10 caractères au moins)")}
              <PasswordField
                name="password"
                aria-label={t("Nouveau mot de passe (10 caractères au moins)")}
                autoComplete="new-password"
                minLength={10}
                required
                autoFocus
              />
            </label>
            <label>
              {t("Confirmer le mot de passe")}
              <PasswordField
                name="confirm"
                aria-label={t("Confirmer le mot de passe")}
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
            <button className="primary" disabled={busy}>
              {busy ? t("Enregistrement…") : t("Enregistrer et me connecter")}
            </button>
          </Form>
        ) : (
          <>
            <h1>{t("Lien expiré")}</h1>
            <p className="muted">
              {t("Ce lien a déjà servi ou a dépassé une heure. Demandez-en un nouveau, il arrive en quelques secondes.")}
            </p>
            <a className="button primary" href="/mot-de-passe-oublie">
              {t("Recevoir un nouveau lien")}
            </a>
            <p className="auth-signup">
              <a href="/connexion">{t("Retour à la connexion")}</a>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
