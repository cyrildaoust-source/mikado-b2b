import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { Logo } from "../components/Logo";
import { isStandalone } from "../services/mode.server";
import db from "../db.server";
import { practicePending } from "../services/practice.server";
import {
  acceptInvite,
  assertSameOrigin,
  findInvite,
  passwordProblem,
  requestNewInvite,
  startSession,
} from "../services/auth.server";
import { MIKADO_CONTACT } from "../domain/seller";
import { pageTitle } from "../domain/brand";
import { PasswordField } from "../components/PasswordField";
import { Champ, useVerification } from "../components/form/Champ";
import { EMAIL_MESSAGE, EMAIL_PATTERN } from "../domain/form-messages";
import { publicMessage } from "../services/errors.server";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Invitation")) },
];

export async function loader({ params }: LoaderFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  const invite = await findInvite(String(params.token));
  return invite
    ? { valid: true as const, name: invite.user.name, email: invite.user.email }
    : { valid: false as const };
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (!isStandalone()) throw redirect("/app");
  assertSameOrigin(request);
  const form = await request.formData();
  if (form.get("intent") === "reask") {
    await requestNewInvite(request, String(form.get("email") || ""));
    return { asked: true as const };
  }
  const password = String(form.get("password") || ""),
    confirm = String(form.get("confirm") || "");
  // Erreurs posées sous le champ concerné (Cyril, 13/12/2026).
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  if (password !== confirm)
    return {
      error: "Retapez le même mot de passe que dans le premier champ.",
      field: "confirm",
    };
  try {
    const userId = await acceptInvite(String(params.token), password);
    // Premier accès d'un architecte : le questionnaire de pratique d'abord,
    // qu'il peut remettre à plus tard (Cyril, 13/12/2026).
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, house: true },
    });
    const next =
      user && (await practicePending(user)) ? "/app/pratique?bienvenue=1" : "/app";
    return startSession(request, userId, next);
  } catch (e) {
    if (e instanceof Response) throw e;
    return { error: publicMessage(e, "invitation") };
  }
}

export default function Invitation() {
  const { t, tx } = useT();
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const refused = result && "error" in result ? result : null;
  const fieldError =
    refused && "field" in refused && refused.field
      ? { error: refused.error, field: refused.field }
      : null;
  const check = useVerification(fieldError);
  const reask = useVerification();
  return (
    <main className="auth-page">
      <LangSwitch className="lang-corner" />
      <div className="auth-card">
        <p className="auth-brand">
          <Logo />
        </p>
        {data.valid ? (
          <Form method="post" {...check.props}>
            <h1>{tx("Bienvenue {name}", { name: data.name })}</h1>
            <p className="muted">
              {tx("Choisissez votre mot de passe pour {email}. Les deux champs sont obligatoires.", { email: data.email })}
            </p>
            <Champ
              label={t("Mot de passe")}
              requis
              erreur={check.erreurs.password}
              aide={t("10 caractères au moins. Une phrase courte se retient mieux, par exemple « Salon bleu 2027 ».")}
            >
              <PasswordField
                name="password"
                autoComplete="new-password"
                minLength={10}
                required
                data-requis={t("Choisissez un mot de passe de 10 caractères au moins.")}
                data-format={t("Ajoutez des caractères : 10 au moins.")}
              />
            </Champ>
            <Champ
              label={t("Confirmer le mot de passe")}
              requis
              erreur={check.erreurs.confirm}
              aide={t("Le même mot de passe, une seconde fois.")}
            >
              <PasswordField
                name="confirm"
                autoComplete="new-password"
                minLength={10}
                required
                data-requis={t("Retapez votre mot de passe pour le confirmer.")}
                data-format={t("Retapez le même mot de passe que dans le premier champ.")}
              />
            </Champ>
            {refused && !fieldError && (
              <p role="alert" className="error">
                {refused.error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? t("Ouverture…") : t("Ouvrir mon accès")}
            </button>
            <p className="auth-terms">
              {tx("En ouvrant votre accès, vous acceptez les {lien}, dont le suivi de votre utilisation de l'outil par Mikado Deco.", { lien: <a href="/conditions" target="_blank" rel="noreferrer">
                {t("conditions d'utilisation")}
              </a> })}
            </p>
          </Form>
        ) : (
          <>
            <h1>{t("Lien expiré")}</h1>
            <p className="muted">
              {t("Ce lien a déjà servi ou n'est plus valable.")}
            </p>
            {result && "asked" in result ? (
              <p role="status" className="success">
                {tx("Demande transmise. Si cette adresse attend une invitation, la personne qui gère votre bureau, ou Mikado Deco, est prévenue et pourra vous en renvoyer une. Vous pouvez aussi écrire à {lien}.", { lien: <a href={`mailto:${MIKADO_CONTACT.email}`}>{MIKADO_CONTACT.email}</a> })}
              </p>
            ) : (
              <Form method="post" {...reask.props}>
                <input type="hidden" name="intent" value="reask" />
                <Champ
                  label={t("Votre adresse e-mail professionnelle")}
                  requis
                  erreur={reask.erreurs.email}
                  aide={t("L'adresse à laquelle l'invitation vous était destinée, par exemple nom@cabinet.be.")}
                >
                  <input
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    pattern={EMAIL_PATTERN}
                    data-requis={t("Indiquez votre adresse e-mail, comme nom@cabinet.be.")}
                    data-format={EMAIL_MESSAGE}
                  />
                </Champ>
                <button className="primary" disabled={busy}>
                  {t("Demander une nouvelle invitation")}
                </button>
              </Form>
            )}
            <p className="muted">
              {tx("Vous avez déjà choisi votre mot de passe ? {lien} ou utilisez {lien1}.", { lien: <a href="/connexion">{t("Connectez-vous")}</a>, lien1: <a href="/mot-de-passe-oublie">{t("Mot de passe oublié")}</a> })}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
