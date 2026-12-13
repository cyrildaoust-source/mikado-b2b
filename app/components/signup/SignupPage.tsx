import { Form, useActionData, useNavigation } from "react-router";
import { APP_NAME } from "../../domain/brand";
import type { SignupResult } from "../../services/signup.server";
import { Optional } from "../Optional";
import { secouer } from "../../lib/mouvement";
import { SIGNUP_LEAD } from "../../domain/link-preview";
import { useEffect, useRef } from "react";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../../domain/referral";
import { MIKADO_CONTACT } from "../../domain/seller";
import { ProfessionChoice } from "../practice/ProfessionChoice";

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
 * Constat 42 : avant de créer l'accès, ce que le lien de parrainage implique.
 * Les faits viennent du calcul (taux, durée, base) et de ce que la page du
 * parrain affiche réellement (agrégats, jamais les devis).
 */
function ReferralNotice({ host }: { host: string }) {
  return (
    <aside className="ref-notice" aria-labelledby="ref-notice-title">
      <h2 id="ref-notice-title">Ce que ce lien implique</h2>
      <ul>
        <li>
          {host} reçoit de Mikado Pro {REFERRAL_RATE} % de la marchandise HTVA
          que Mikado Deco vous facture au prix pro, hors livraison et
          prestations, pendant {REFERRAL_MONTHS} mois à partir de la création de
          votre accès. Cette commission ne change pas vos prix.
        </li>
        <li>
          {host} voit votre nom, celui de votre bureau, l'étape de votre accès,
          les dates de la période et le montant de sa commission, à venir ou
          acquise. Ni vos devis, ni vos clients, ni vos prix.
        </li>
        <li>
          Vous préférez un accès sans parrain ?{" "}
          <a href="/inscription">Inscrivez-vous ici</a>. Une question ou une
          contestation : écrivez à{" "}
          <a href={`mailto:${MIKADO_CONTACT.email}`}>{MIKADO_CONTACT.email}</a>.
        </li>
      </ul>
    </aside>
  );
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
  // Refus : le message se secoue brièvement, à chaque essai.
  const refusal = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (result && "error" in result) secouer(refusal.current);
  }, [result]);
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
            {SIGNUP_LEAD}
          </p>
          <ul className="signup-perks">
            {perks(discount).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          {inviter && <ReferralNotice host={inviter.host} />}
        </section>
        <section className="ref-landing-card" aria-labelledby="ref-form-title">
          {result && "done" in result ? (
            <div className="ref-done" role="status">
              <span className="ref-done-mark" aria-hidden="true">
                ✓
              </span>
              {/* Constat 64 : même écran pour toutes les issues ; la suite part par e-mail. */}
              <h2 id="ref-form-title">Demande reçue</h2>
              <p>
                La suite arrive par e-mail à l'adresse indiquée : le lien pour
                choisir votre mot de passe, ou la réponse de Mikado Pro si votre
                bureau a déjà un accès. Pensez aux indésirables.
              </p>
              <p>
                Vous avez déjà un accès, ou rien n'arrive dans quelques minutes
                ? <a href="/mot-de-passe-oublie">Mot de passe oublié</a>, avec
                la même adresse.
              </p>
            </div>
          ) : (
            <Form method="post" className="ref-form">
              <h2 id="ref-form-title">Créer mon accès</h2>
              <p className="muted">
                Gratuit, sans engagement. Avec votre numéro d'entreprise, deux
                issues possibles.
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
              <ProfessionChoice />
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
                  aria-describedby="signup-outcomes"
                />
              </label>
              {/* Constat 01 : ce qui se passe après l'envoi, dit avant. */}
              <ul id="signup-outcomes" className="muted signup-outcomes">
                <li>
                  Numéro nouveau chez nous, avec ou sans TVA active : accès
                  ouvert tout de suite, lien par e-mail. Mikado Pro confirme
                  ensuite le bureau ; d'ici là, vous préparez vos devis sans les
                  envoyer.
                </li>
                <li>
                  Votre bureau a déjà un accès : demandez à la personne qui l'a
                  créé de vous inviter depuis « Mon bureau ».
                </li>
              </ul>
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
                Téléphone
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={40}
                />
              </label>
              <label>
                <Optional>Site web ou Instagram</Optional>
                <input
                  name="web"
                  autoComplete="url"
                  maxLength={250}
                  placeholder="www.votrebureau.be ou @votrebureau"
                />
              </label>
              <label className="ref-trap" aria-hidden="true">
                Site web
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              <label className="signup-terms">
                <input type="checkbox" name="terms" required />
                <span>
                  J'ai lu et j'accepte les{" "}
                  <a href="/conditions" target="_blank" rel="noreferrer">
                    conditions d'utilisation
                  </a>{" "}
                  de Mikado Pro, y compris le suivi de l'utilisation.
                </span>
              </label>
              {result && "error" in result && (
                <p role="alert" className="error" ref={refusal}>
                  {result.error}
                </p>
              )}
              <button className="primary signup-submit" disabled={busy}>
                {busy ? "Vérification…" : "Créer mon accès"}
              </button>
              <p className="auth-signup">
                Déjà un accès ? <a href="/connexion">Se connecter</a>
              </p>
              <p className="auth-terms">
                <a href="/conditions">Conditions d'utilisation</a> ·{" "}
                <a href="/mentions-legales">Mentions légales</a>
              </p>
            </Form>
          )}
        </section>
      </div>
    </main>
  );
}
