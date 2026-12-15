import { Logo } from "../components/Logo";
import {
  Form,
  redirect,
  useActionData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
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
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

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
        <p className="auth-brand"><Logo /></p>
        {result?.sent ? (
          <>
            <h1>{t("Vérifiez vos e-mails")}</h1>
            <p className="muted" role="status">
              {tx("Si {gras} a un accès, un lien valable une heure vient de partir.", { gras: <strong>{result.email}</strong> })}
            </p>
            <p className="muted">
              {t("Rien reçu ? Voyez les indésirables ou vérifiez l’adresse.")}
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
              {t("L’e-mail de votre accès.")}
            </p>
            <label>
              {t("E-mail")}
              <Input
                name="email"
                type="email"
                autoComplete="username"
                required
                autoFocus
              />
            </label>
            <Button disabled={busy}>
              {busy ? t("Envoi…") : t("Recevoir le lien")}
            </Button>
            <p className="auth-signup">
              <a href="/connexion">{t("Retour à la connexion")}</a>
            </p>
          </Form>
        )}
      </div>
    </main>
  );
}
