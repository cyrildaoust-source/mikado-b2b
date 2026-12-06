import { Form, useActionData, useNavigation } from "react-router";
import { APP_NAME } from "../../domain/brand";
import type { SignupResult } from "../../services/signup.server";
import { Optional } from "../Optional";

type Discount = { from: number | null; max: number } | null;

const pct = (n: number) => `${String(n).replace(".", ",")} %`;

/** Trois lignes, pas de prose (Cyril, 03/12/2026). */
function perks(discount: Discount) {
  // Le taux de départ seulement, pas de plafond affiché (Cyril, 03/12/2026).
  const price =
    discount?.from != null
      ? `${pct(discount.from)} de remise dès l'inscription`
      : "Vos prix pro partout dans l'outil";
  return [
    "Plus de 50 marques de design, avec photos, finitions et 3D",
    price,
    "Des devis à votre nom, acceptés en ligne par votre client",
  ];
}

/**
 * Page d'inscription : directe, ou avec l'architecte qui invite (host).
 * Le formulaire est le même ; seul l'en-tête change.
 */
export function SignupPage({
  discount,
  inviter,
}: {
  discount: Discount;
  inviter?: { host: string; firm: string | null };
}) {
  const result = useActionData<SignupResult>();
  const busy = useNavigation().state !== "idle";
  return (
    <main className="ref-landing">
      <div className="ref-landing-inner">
        <section className="ref-landing-intro">
          <p className="auth-brand">{APP_NAME}</p>
          {inviter && (
            <p className="ref-landing-from">
              <span className="ref-avatar" aria-hidden="true">
                {inviter.host.slice(0, 1).toUpperCase()}
              </span>
              {inviter.host} vous invite
              {inviter.firm ? ` · ${inviter.firm}` : ""}
            </p>
          )}
          <h1>
            {inviter
              ? `Rejoignez ${inviter.host} sur ${APP_NAME}`
              : `${APP_NAME}, l'outil des architectes`}
          </h1>
          <p className="ref-landing-lead">
            Choisissez, chiffrez au prix pro, envoyez vos devis. Nous gérons
            la commande et la livraison.
          </p>
          <ul className="signup-perks">
            {perks(discount).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
        <section className="ref-landing-card" aria-labelledby="ref-form-title">
          {result && "done" in result ? (
            <div className="ref-done" role="status">
              <span className="ref-done-mark" aria-hidden="true">
                ✓
              </span>
              {result.done === "opened" ? (
                <>
                  <h2 id="ref-form-title">Votre accès est ouvert</h2>
                  <p>
                    Le lien pour choisir votre mot de passe vient de partir par
                    e-mail. Pensez aux indésirables.
                  </p>
                </>
              ) : result.done === "opened-unsent" ? (
                <>
                  <h2 id="ref-form-title">Votre compte est créé</h2>
                  <p>
                    L'e-mail avec le lien pour choisir votre mot de passe n'a
                    pas pu partir. Mikado Deco le voit dans sa liste des accès.
                  </p>
                  <p>
                    Vous pouvez aussi recevoir un nouveau lien vous-même :{" "}
                    <a href="/mot-de-passe-oublie">Mot de passe oublié</a>, avec
                    la même adresse.
                  </p>
                </>
              ) : (
                <>
                  <h2 id="ref-form-title">Demande reçue</h2>
                  <p>
                    Nous vérifions votre numéro et vous envoyons votre lien
                    d'accès par e-mail.
                  </p>
                </>
              )}
            </div>
          ) : (
            <Form method="post" className="ref-form">
              <h2 id="ref-form-title">Créer mon accès</h2>
              <p className="muted">
                Gratuit, sans engagement. Ouvert tout de suite avec votre numéro
                de TVA.
              </p>
              <div className="name-pair">
                <label>
                  Prénom
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={70}
                  />
                </label>
                <label>
                  Nom
                  <input
                    name="lastName"
                    autoComplete="family-name"
                    required
                    maxLength={70}
                  />
                </label>
              </div>
              <label>
                Bureau
                <input
                  name="firm"
                  autoComplete="organization"
                  required
                  maxLength={150}
                  aria-describedby="firm-hint"
                />
                <span className="muted field-hint" id="firm-hint">
                  Indépendant sans nom de bureau ? Indiquez votre prénom et
                  votre nom.
                </span>
              </label>
              <label>
                Numéro de TVA
                <input
                  name="vat"
                  required
                  maxLength={30}
                  placeholder="BE0123456749"
                />
              </label>
              <label>
                E-mail pro
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={250}
                />
              </label>
              <label>
                <Optional>Téléphone</Optional>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  maxLength={40}
                />
              </label>
              <label className="ref-trap" aria-hidden="true">
                Site web
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              {result && "error" in result && (
                <p role="alert" className="error">
                  {result.error}
                </p>
              )}
              <button className="primary signup-submit" disabled={busy}>
                {busy ? "Vérification…" : "Créer mon accès"}
              </button>
              <p className="muted signup-login">
                Déjà un accès ? <a href="/connexion">Se connecter</a>
              </p>
            </Form>
          )}
        </section>
      </div>
    </main>
  );
}
