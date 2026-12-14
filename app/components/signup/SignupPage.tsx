import { Form, useActionData, useNavigation } from "react-router";
import { Logo } from "../Logo";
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
import { useT } from "../../i18n/react";
import { LangSwitch } from "../LangSwitch";

type Discount = { from: number | null; max: number } | null;

const pct = (n: number) => `${String(n).replace(".", ",")} %`;

/** Trois lignes, pas de prose (Cyril, 03/12/2026). */
function perks(discount: Discount) {
  // Le taux de départ seulement, pas de plafond affiché (Cyril, 03/12/2026).
  const price =
    discount?.from != null
      ? ["{rate} de remise dès l'inscription", pct(discount.from)]
      : ["Vos prix pro partout dans l'outil", ""];
  return [
    ["Plus de 50 marques de design, avec photos, finitions et 3D", ""],
    price,
    ["Des devis à votre nom, acceptés en ligne par votre client", ""],
  ] as const;
}

/**
 * Constat 42 : avant de créer l'accès, ce que le lien de parrainage implique.
 * Les faits viennent du calcul (taux, durée, base) et de ce que la page du
 * parrain affiche réellement (agrégats, jamais les devis).
 */
function ReferralNotice({ host }: { host: string }) {
  const { t, tx } = useT();
  return (
    <aside className="ref-notice" aria-labelledby="ref-notice-title">
      <h2 id="ref-notice-title">{t("Ce que ce lien implique")}</h2>
      <ul>
        <li>
          {tx("{host} reçoit de Mikado Pro {REFERRAL_RATE} % de la marchandise HTVA que Mikado Deco vous facture au prix pro, hors livraison et prestations, pendant {REFERRAL_MONTHS} mois à partir de la création de votre accès. Cette commission ne change pas vos prix.", { host, REFERRAL_RATE, REFERRAL_MONTHS })}
        </li>
        <li>
          {tx("{host} voit votre nom, celui de votre bureau, l'étape de votre accès, les dates de la période et le montant de sa commission, à venir ou acquise. Ni vos devis, ni vos clients, ni vos prix.", { host })}
        </li>
        <li>
          {tx("Vous préférez un accès sans parrain ? {lien}. Une question ou une contestation : écrivez à {lien1}.", { lien: <a href="/inscription">{t("Inscrivez-vous ici")}</a>, lien1: <a href={`mailto:${MIKADO_CONTACT.email}`}>{MIKADO_CONTACT.email}</a> })}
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
  const { t, tx } = useT();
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
      <LangSwitch className="lang-corner" />
      <div className="ref-landing-inner">
        <section className="ref-landing-intro">
          <p className="auth-brand">
          <Logo />
        </p>
          {inviter && (
            <p className="ref-landing-from">
              {tx("{el}{host} vous invite{v1}", { el: <span className="ref-avatar" aria-hidden="true">
                {inviter.host.slice(0, 1).toUpperCase()}
              </span>, host: inviter.host, v1: inviter.firm ? ` · ${inviter.firm}` : "" })}
            </p>
          )}
          <h1>
            {inviter
              ? t("Rejoignez {host} sur {APP_NAME}", { host: inviter.host, APP_NAME })
              : t("{APP_NAME}, l'outil des architectes", { APP_NAME })}
          </h1>
          <p className="ref-landing-lead">
            {t(SIGNUP_LEAD)}
          </p>
          <ul className="signup-perks">
            {perks(discount).map(([p, rate]) => (
              <li key={p}>{t(p, { rate })}</li>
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
              <h2 id="ref-form-title">{t("Demande reçue")}</h2>
              <p>
                {t("La suite arrive par e-mail à l'adresse indiquée : le lien pour choisir votre mot de passe, ou la réponse de Mikado Pro si votre bureau a déjà un accès. Pensez aux indésirables.")}
              </p>
              <p>
                {tx("Vous avez déjà un accès, ou rien n'arrive dans quelques minutes ? {lien}, avec la même adresse.", { lien: <a href="/mot-de-passe-oublie">{t("Mot de passe oublié")}</a> })}
              </p>
            </div>
          ) : (
            <Form method="post" className="ref-form" {...check.props}>
              <h2 id="ref-form-title">{t("Créer mon accès")}</h2>
              <p className="muted">
                {t("Gratuit, sans engagement. Avec votre numéro d'entreprise, deux issues possibles.")}
              </p>
              {/* Consignes avant la saisie (Cyril, 13/12/2026). */}
              <p className="muted form-consigne">
                {t("Tous les champs sont obligatoires, sauf le site web. Votre adresse de livraison n'est pas demandée ici : elle se donne au moment d'une commande.")}
              </p>
              <div className="name-pair">
                <Champ label={t("Prénom")} requis erreur={errors.firstName}>
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={70}
                    defaultValue={kept.firstName}
                    data-requis={t("Indiquez votre prénom.")}
                  />
                </Champ>
                <Champ label={t("Nom")} requis erreur={errors.lastName}>
                  <input
                    name="lastName"
                    autoComplete="family-name"
                    required
                    maxLength={70}
                    defaultValue={kept.lastName}
                    data-requis={t("Indiquez votre nom.")}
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
                label={t("Bureau")}
                requis
                erreur={errors.firm}
                aide={t("Le nom qui figure sur vos devis. Indépendant sans nom de bureau ? Indiquez votre prénom et votre nom.")}
              >
                <input
                  name="firm"
                  autoComplete="organization"
                  required
                  minLength={2}
                  maxLength={150}
                  defaultValue={kept.firm}
                  data-requis={t("Indiquez le nom de votre bureau, ou votre prénom et votre nom.")}
                  data-format={t("Indiquez le nom de votre bureau en deux lettres au moins.")}
                />
              </Champ>
              <Champ
                label={t("Numéro de TVA")}
                requis
                erreur={errors.vat}
                aide={
                  <>
                    {tx("{VAT_EXAMPLE}. Il sert à vérifier votre bureau et à vous facturer au prix pro.", { VAT_EXAMPLE })}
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
                  {t("Numéro nouveau chez nous, avec ou sans TVA active : accès ouvert tout de suite, lien par e-mail. Mikado Pro confirme ensuite le bureau ; d'ici là, vous préparez vos devis sans les envoyer.")}
                </li>
                <li>
                  {t("Votre bureau a déjà un accès : demandez à la personne qui l'a créé de vous inviter depuis « Mon bureau ».")}
                </li>
              </ul>
              <Champ
                label={t("Adresse e-mail professionnelle")}
                requis
                erreur={errors.email}
                aide={t("{EMAIL_EXAMPLE}. Le lien pour choisir votre mot de passe arrive à cette adresse.", { EMAIL_EXAMPLE })}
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
                  data-requis={t("Indiquez votre adresse e-mail professionnelle, comme nom@cabinet.be.")}
                  data-format={EMAIL_MESSAGE}
                />
              </Champ>
              <Champ
                label={t("Téléphone")}
                requis
                erreur={errors.phone}
                aide={t("{PHONE_EXAMPLE}. Pour vous joindre au sujet de votre accès et de vos commandes.", { PHONE_EXAMPLE })}
              >
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={40}
                  defaultValue={kept.phone}
                  data-chiffres="8"
                  data-requis={t("Indiquez votre numéro de téléphone, comme 0470 12 34 56.")}
                  data-format={PHONE_MESSAGE}
                />
              </Champ>
              <Champ
                label={t("Site web ou Instagram")}
                facultatif
                erreur={errors.web}
                aide={t("Exemple : www.votrebureau.be ou @votrebureau. Pour découvrir votre travail.")}
              >
                <input
                  name="web"
                  autoComplete="url"
                  maxLength={250}
                  defaultValue={kept.web}
                />
              </Champ>
              <label className="ref-trap" aria-hidden="true">
                {t("Site web")}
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
                    data-requis={t("Cochez cette case pour accepter les conditions d'utilisation.")}
                  />
                  <span>
                    {tx("J'ai lu et j'accepte les {lien} de Mikado Pro, y compris le suivi de l'utilisation.", { lien: <a href="/conditions" target="_blank" rel="noreferrer">
                      {t("conditions d'utilisation")}
                    </a> })}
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
                  {tx("{length} champs à corriger, signalés en rouge. Vos autres réponses sont gardées.", { length: Object.keys(errors).length })}
                </p>
              )}
              {general && (
                <p role="alert" className="error" ref={refusal}>
                  {t(general)}
                </p>
              )}
              <button className="primary signup-submit" disabled={busy}>
                {busy ? t("Vérification…") : t("Créer mon accès")}
              </button>
              <p className="auth-signup">
                {tx("Déjà un accès ? {lien}", { lien: <a href="/connexion">{t("Se connecter")}</a> })}
              </p>
              <p className="auth-terms">
                <a href="/conditions">{t("Conditions d'utilisation")}</a> ·{" "}
                <a href="/mentions-legales">{t("Mentions légales")}</a>
              </p>
            </Form>
          )}
        </section>
      </div>
    </main>
  );
}
