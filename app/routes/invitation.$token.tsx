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
import db from "../db.server";
import { practicePending } from "../services/practice.server";
import {
  acceptInvite,
  assertSameOrigin,
  findInvite,
  requestNewInvite,
  startSession,
} from "../services/auth.server";
import { MIKADO_CONTACT } from "../domain/seller";
import { pageTitle, APP_NAME } from "../domain/brand";
import { PasswordField } from "../components/PasswordField";
import { publicMessage } from "../services/errors.server";

export const meta = () => [{ title: pageTitle("Invitation") }];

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
  if (password !== confirm)
    return { error: "Les deux mots de passe ne sont pas identiques." };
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
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="auth-brand">{APP_NAME}</p>
        {data.valid ? (
          <Form method="post">
            <h1>Bienvenue {data.name}</h1>
            <p className="muted">
              Choisissez votre mot de passe pour {data.email}.
            </p>
            <label>
              Mot de passe (10 caractères au moins)
              <PasswordField
                name="password"
                autoComplete="new-password"
                minLength={10}
                required
              />
            </label>
            <label>
              Confirmer le mot de passe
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
            <button className="primary" disabled={busy}>
              {busy ? "Ouverture…" : "Ouvrir mon accès"}
            </button>
            <p className="auth-terms">
              En ouvrant votre accès, vous acceptez les{" "}
              <a href="/conditions" target="_blank" rel="noreferrer">
                conditions d'utilisation
              </a>
              , dont le suivi de votre utilisation de l'outil par Mikado Deco.
            </p>
          </Form>
        ) : (
          <>
            <h1>Lien expiré</h1>
            <p className="muted">
              Ce lien a déjà servi ou n'est plus valable.
            </p>
            {result && "asked" in result ? (
              <p role="status" className="success">
                Demande transmise. Si cette adresse attend une invitation, la
                personne qui gère votre bureau, ou Mikado Deco, est prévenue et
                pourra vous en renvoyer une. Vous pouvez aussi écrire à{" "}
                <a href={`mailto:${MIKADO_CONTACT.email}`}>{MIKADO_CONTACT.email}</a>.
              </p>
            ) : (
              <Form method="post">
                <input type="hidden" name="intent" value="reask" />
                <label>
                  Votre adresse e-mail
                  <input name="email" type="email" autoComplete="email" required />
                </label>
                <button className="primary" disabled={busy}>
                  Demander une nouvelle invitation
                </button>
              </Form>
            )}
            <p className="muted">
              Vous avez déjà choisi votre mot de passe ?{" "}
              <a href="/connexion">Connectez-vous</a> ou utilisez{" "}
              <a href="/mot-de-passe-oublie">Mot de passe oublié</a>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
