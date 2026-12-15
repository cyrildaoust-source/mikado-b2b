import { Logo } from "../components/Logo";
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
  currentUser,
  login,
  safeNext,
  TooManyAttempts,
} from "../services/auth.server";
import { pageTitle } from "../domain/brand";
import { PasswordField } from "../components/PasswordField";
import { secouer } from "../lib/mouvement";
import { useEffect, useRef } from "react";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Connexion")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  const next = safeNext(new URL(request.url).searchParams.get("suite") || "");
  if (await currentUser(request)) throw redirect(next);
  return { next };
}

export async function action({ request }: ActionFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  assertSameOrigin(request);
  const form = await request.formData(),
    email = String(form.get("email") || "").slice(0, 250),
    password = String(form.get("password") || "").slice(0, 200),
    next = String(form.get("next") || "");
  let response: Response | null;
  try {
    response = await login(request, email, password, next);
  } catch (e) {
    if (e instanceof TooManyAttempts) return { error: e.message };
    throw e;
  }
  if (response) return response;
  // Ralentit les essais répétés sans révéler si l'e-mail existe.
  await new Promise((r) => setTimeout(r, 800));
  return { error: "E-mail ou mot de passe incorrect." };
}

export default function Connexion() {
  const { next } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const { t } = useT();
  // Refus : les deux champs se secouent brièvement, à chaque essai.
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result?.error) secouer(fields.current);
  }, [result]);
  const invalid = result?.error ? true : undefined;
  return (
    <main className="auth-page">
      <LangSwitch className="lang-corner" />
      <Form method="post" className="auth-card">
        <p className="auth-brand"><Logo /></p>
        <h1>{t("Connexion")}</h1>
        <input type="hidden" name="next" value={next} />
        <div className="auth-fields" ref={fields}>
          <label>
            {t("E-mail")}
            <Input
              name="email"
              type="email"
              autoComplete="username"
              required
              aria-invalid={invalid}
            />
          </label>
          <label>
            {t("Mot de passe")}
            <PasswordField
              name="password"
              autoComplete="current-password"
              required
              aria-invalid={invalid}
            />
          </label>
        </div>
        <p className="auth-help">
          <a href="/mot-de-passe-oublie">{t("Mot de passe oublié ?")}</a>
        </p>
        {result?.error && (
          <p role="alert" className="error">
            {t(result.error)}
          </p>
        )}
        <Button disabled={busy}>
          {busy ? t("Connexion…") : t("Se connecter")}
        </Button>
        <p className="auth-signup">
          {t("Pas encore d'accès ?")} <a href="/inscription">{t("Créer mon accès")}</a>
        </p>
        <p className="auth-terms">
          <a href="/conditions">{t("Conditions d'utilisation")}</a> ·{" "}
          <a href="/mentions-legales">{t("Mentions légales")}</a> ·{" "}
          {t("Mikado Deco suit l'utilisation de l'outil.")}
        </p>
      </Form>
    </main>
  );
}
