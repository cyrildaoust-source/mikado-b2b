import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { Logo } from "../components/Logo";
import {
  assertSameOrigin,
  completePasswordReset,
  findPasswordReset,
  passwordProblem,
  startSession,
} from "../services/auth.server";
import { pageTitle } from "../domain/brand";
import { ChoosePassword } from "../components/signup/ChoosePassword";
import { useVerification } from "../components/form/Champ";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";
import { publicError } from "../services/errors.server";
import { Button } from "~/components/ui/button";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Nouveau mot de passe")) },
];

// Le jeton est dans l'adresse : aucune page suivante ne doit le recevoir.
export const headers = () => ({ "Referrer-Policy": "no-referrer" });

export async function loader({ params }: LoaderFunctionArgs) {
  const reset = await findPasswordReset(String(params.token));
  return reset
    ? { valid: true as const, email: reset.user.email }
    : { valid: false as const };
}

export async function action({ request, params }: ActionFunctionArgs) {
  assertSameOrigin(request);
  const password = String((await request.formData()).get("password") || "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  try {
    const userId = await completePasswordReset(String(params.token), password);
    return startSession(request, userId, "/app");
  } catch (e) {
    return publicError(e, "nouveau-mot-de-passe", "Lien invalide.");
  }
}

export default function NouveauMotDePasse() {
  const { t, tx } = useT();
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const fieldError = result && "field" in result && result.field ? result : null;
  const check = useVerification(fieldError?.field, fieldError?.error);
  return (
    <main className="auth-page">
      <LangSwitch className="lang-corner" />
      <div className="auth-card">
        <p className="auth-brand">
          <Logo />
        </p>
        {data.valid ? (
          <Form method="post" {...check.props}>
            <h1>{t("Nouveau mot de passe")}</h1>
            <p className="muted">{tx("Pour l'accès {email}.", { email: data.email })}</p>
            <ChoosePassword email={data.email} erreur={check.erreurs.password} autoFocus />
            {result?.error && !fieldError && (
              <p role="alert" className="error">
                {t(result.error)}
              </p>
            )}
            <Button disabled={busy}>
              {busy ? t("Enregistrement…") : t("Enregistrer et me connecter")}
            </Button>
          </Form>
        ) : (
          <>
            <h1>{t("Lien expiré")}</h1>
            <p className="muted">
              {t("Lien utilisé ou expiré. Demandez-en un nouveau.")}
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
