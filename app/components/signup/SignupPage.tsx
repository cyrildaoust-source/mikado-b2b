import { Form, useActionData, useNavigation } from "react-router";
import { APP_NAME } from "../../domain/brand";
import type { SignupResult } from "../../services/signup.server";
import { Champ, useVerification } from "../form/Champ";
import {
  EMAIL_EXAMPLE,
  EMAIL_MESSAGE,
  EMAIL_PATTERN,
  PHONE_EXAMPLE,
  PHONE_MESSAGE,
  VAT_EXAMPLE,
  VAT_MESSAGE,
} from "../../domain/form-messages";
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
  const refused = result && "error" in result ? result : null;
  // Erreur d'un champ : sous ce champ. Sans champ (quota, lien) : près du bouton.
  const check = useVerification(refused?.field ? refused : null);
  const errors = check.erreurs;
  const general = refused && !refused.field ? refused.error : "";
  const kept = refused?.values ?? {};
  // Refus général : le message se secoue brièvement, à chaque essai.
  const refusal = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (general) secouer(refusal.current);
  }, [result, general]);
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
            <Form method="post" className="ref-form" {...check.props}>
              <h2 id="ref-form-title">Créer mon accès</h2>
              <p className="muted">
                Gratuit, sans engagement. Avec votre numéro d'entreprise, deux
                issues possibles.
              </p>
              {/* Consignes avant la saisie (Cyril, 13/12/2026). */}
              <p className="muted form-consigne">
                Tous les champs sont obligatoires, sauf le site web. Votre
                adresse de livraison n'est pas demandée ici : elle se donne au
                moment d'une commande.
              </p>
              <div className="name-pair">
                <Champ label="Prénom" requis erreur={errors.firstName}>
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={70}
                    defaultValue={kept.firstName}
                    data-requis="Indiquez votre prénom."
                  />
                </Champ>
                <Champ label="Nom" requis erreur={errors.lastName}>
                  <input
                    name="lastName"
                    autoComplete="family-name"
                    required
                    maxLength={70}
                    defaultValue={kept.lastName}
                    data-requis="Indiquez votre nom."
                  />
                </Champ>
              </div>
              <ProfessionChoice
                markRequired
                initial={kept.profession}
                initialOther={kept.professionOther}
                errors={errors}
              />
              <Champ
                label="Bureau"
                requis
                erreur={errors.firm}
                aide="Le nom qui figure sur vos devis. Indépendant sans nom de bureau ? Indiquez votre prénom et votre nom."
              >
                <input
                  name="firm"
                  autoComplete="organization"
                  required
                  minLength={2}
                  maxLength={150}
                  defaultValue={kept.firm}
                  data-requis="Indiquez le nom de votre bureau, ou votre prénom et votre nom."
                  data-format="Indiquez le nom de votre bureau en deux lettres au moins."
                />
              </Champ>
              <Champ
                label="Numéro de TVA"
                requis
                erreur={errors.vat}
                aide={
                  <>
                    {VAT_EXAMPLE}. Il sert à vérifier votre bureau et à vous
                    facturer au prix pro.
                  </>
                }
              >
                <input
                  name="vat"
                  required
                  maxLength={30}
                  autoComplete="off"
                  autoCapitalize="characters"
                  defaultValue={kept.vat}
                  data-requis={VAT_MESSAGE}
                />
              </Champ>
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
              <Champ
                label="Adresse e-mail professionnelle"
                requis
                erreur={errors.email}
                aide={`${EMAIL_EXAMPLE}. Le lien pour choisir votre mot de passe arrive à cette adresse.`}
              >
                <input
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={250}
                  pattern={EMAIL_PATTERN}
                  defaultValue={kept.email}
                  data-requis="Indiquez votre adresse e-mail professionnelle, comme nom@cabinet.be."
                  data-format={EMAIL_MESSAGE}
                />
              </Champ>
              <Champ
                label="Téléphone"
                requis
                erreur={errors.phone}
                aide={`${PHONE_EXAMPLE}. Pour vous joindre au sujet de votre accès et de vos commandes.`}
              >
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={40}
                  defaultValue={kept.phone}
                  data-chiffres="8"
                  data-requis="Indiquez votre numéro de téléphone, comme 0470 12 34 56."
                  data-format={PHONE_MESSAGE}
                />
              </Champ>
              <Champ
                label="Site web ou Instagram"
                facultatif
                erreur={errors.web}
                aide="Exemple : www.votrebureau.be ou @votrebureau. Pour découvrir votre travail."
              >
                <input
                  name="web"
                  autoComplete="url"
                  maxLength={250}
                  defaultValue={kept.web}
                />
              </Champ>
              <label className="ref-trap" aria-hidden="true">
                Site web
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              <div className="champ-case" data-erreur={errors.terms ? "" : undefined}>
                <label className="signup-terms">
                  <input
                    type="checkbox"
                    name="terms"
                    required
                    defaultChecked={kept.terms === "on"}
                    aria-invalid={errors.terms ? true : undefined}
                    aria-describedby={errors.terms ? "terms-erreur" : undefined}
                    data-requis="Cochez cette case pour accepter les conditions d'utilisation."
                  />
                  <span>
                    J'ai lu et j'accepte les{" "}
                    <a href="/conditions" target="_blank" rel="noreferrer">
                      conditions d'utilisation
                    </a>{" "}
                    de Mikado Pro, y compris le suivi de l'utilisation.
                  </span>
                </label>
                {errors.terms && (
                  <p className="champ-erreur" id="terms-erreur">
                    {errors.terms}
                  </p>
                )}
              </div>
              {Object.keys(errors).length > 1 && (
                <p className="champ-resume" role="alert">
                  {Object.keys(errors).length} champs à corriger, signalés en
                  rouge. Vos autres réponses sont gardées.
                </p>
              )}
              {general && (
                <p role="alert" className="error" ref={refusal}>
                  {general}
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
