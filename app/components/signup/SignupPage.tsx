import { Form, useActionData, useNavigation } from "react-router";
import { Logo } from "../Logo";
import { APP_NAME } from "../../domain/brand";
import type { SignupResult } from "../../services/signup.server";
import { Champ, useVerification } from "../form/Champ";
import {
  EMAIL_MESSAGE,
  EMAIL_PATTERN,
  PHONE_MESSAGE,
  VAT_EXAMPLE,
  VAT_MESSAGE,
} from "../../domain/form-messages";
import { secouer } from "../../lib/mouvement";
import { SIGNUP_LEAD } from "../../domain/link-preview";
import { useEffect, useRef } from "react";
import { REFERRAL_MONTHS, REFERRAL_RATE } from "../../domain/referral";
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
      : ["Vos prix pro", ""];
  return [
    ["Plus de 50 marques de design", ""],
    price,
    ["Des devis à votre nom, acceptés en ligne", ""],
  ] as const;
}

/**
 * Constat 21 : ce que le lien de parrainage implique, sous le bouton (audit du
 * 15/12/2026 : avant le formulaire, il le poussait hors de l'écran).
 */
function ReferralNotice({ host }: { host: string }) {
  const { t, tx } = useT();
  return (
    <aside className="ref-notice" aria-labelledby="ref-notice-title">
      <h2 id="ref-notice-title">{t("Ce que ce lien implique")}</h2>
      <ul>
        <li>
          {tx("{host} reçoit de Mikado Pro {REFERRAL_RATE} % de vos achats HTVA pendant {REFERRAL_MONTHS} mois. Vos prix ne changent pas.", { host, REFERRAL_RATE, REFERRAL_MONTHS })}
        </li>
        <li>
          {tx("{host} voit votre nom, votre bureau et sa commission, jamais vos devis, vos clients ni vos prix.", { host })}
        </li>
        <li>
          {tx("Sans parrain ? {lien}.", { lien: <a href="/inscription">{t("Inscrivez-vous ici")}</a> })}
        </li>
      </ul>
    </aside>
  );
}

/**
 * Page d'inscription : directe, ou avec l'architecte qui invite (host).
 * Le formulaire est le même ; seul l'en-tête change. Les champs utiles
 * d'abord, la présentation sous le bouton (audit du 15/12/2026).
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
        <header className="ref-landing-head">
          <p className="auth-brand">
            <Logo />
          </p>
          {inviter?.firm && (
            <p className="ref-landing-from">
              <span className="ref-avatar" aria-hidden="true">
                {inviter.host.slice(0, 1).toUpperCase()}
              </span>
              {inviter.firm}
            </p>
          )}
          <h1>
            {inviter
              ? t("Rejoignez {host} sur {APP_NAME}", { host: inviter.host, APP_NAME })
              : t("{APP_NAME}, l'outil des architectes", { APP_NAME })}
          </h1>
        </header>
        <section className="ref-landing-card" aria-labelledby="ref-form-title">
          {result && "done" in result ? (
            <div className="ref-done" role="status">
              <span className="ref-done-mark" aria-hidden="true">
                ✓
              </span>
              {/* Constat 64 : même écran pour toutes les issues ; la suite part par e-mail. */}
              <h2 id="ref-form-title">{t("Demande reçue")}</h2>
              <p>
                {t("La suite arrive par e-mail. Voyez aussi les indésirables.")}
              </p>
              <p>
                {tx("Déjà un accès, ou rien reçu ? {lien}", { lien: <a href="/mot-de-passe-oublie">{t("Mot de passe oublié")}</a> })}
              </p>
            </div>
          ) : (
            <Form method="post" className="ref-form" {...check.props}>
              <h2 id="ref-form-title">{t("Créer mon accès")}</h2>
              <p className="muted">{t("Gratuit, sans engagement.")}</p>
              {/* Seuls les champs facultatifs le disent (audit du 15/12/2026). */}
              <Champ label={t("Adresse e-mail professionnelle")} erreur={errors.email}>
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
                  data-requis={t("Adresse e-mail, ex. nom@cabinet.be.")}
                  data-format={EMAIL_MESSAGE}
                />
              </Champ>
              <div className="name-pair">
                <Champ label={t("Prénom")} erreur={errors.firstName}>
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={70}
                    defaultValue={kept.firstName}
                    data-requis={t("Indiquez votre prénom.")}
                  />
                </Champ>
                <Champ label={t("Nom")} erreur={errors.lastName}>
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
              <Champ
                label={t("Bureau")}
                erreur={errors.firm}
                aide={t("Le nom de vos devis, ou vos prénom et nom.")}
              >
                <input
                  name="firm"
                  autoComplete="organization"
                  required
                  minLength={2}
                  maxLength={150}
                  defaultValue={kept.firm}
                  data-requis={t("Nom du bureau, ou prénom et nom.")}
                  data-format={t("Deux lettres au moins.")}
                />
              </Champ>
              <Champ
                label={t("Numéro de TVA")}
                erreur={errors.vat}
                aide={tx("{VAT_EXAMPLE}.", { VAT_EXAMPLE })}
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
              {/* Constat 01 : ce qui se passe après l'envoi, replié sous la TVA. */}
              <details className="signup-more">
                <summary>{t("Et ensuite ?")}</summary>
                <ul className="signup-outcomes">
                  <li>
                    {t("Numéro nouveau : accès ouvert tout de suite. Vous pourrez envoyer vos devis après la confirmation de Mikado Pro.")}
                  </li>
                  <li>
                    {t("Bureau déjà inscrit : demandez une invitation depuis « Mon bureau ».")}
                  </li>
                </ul>
              </details>
              <ProfessionChoice
                initial={kept.profession}
                initialOther={kept.professionOther}
                errors={errors}
              />
              <Champ label={t("Téléphone")} erreur={errors.phone}>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={40}
                  defaultValue={kept.phone}
                  data-chiffres="8"
                  data-requis={t("Téléphone, ex. 0470 12 34 56.")}
                  data-format={PHONE_MESSAGE}
                />
              </Champ>
              <Champ label={t("Site web ou Instagram")} facultatif erreur={errors.web}>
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
                    data-requis={t("Cochez les conditions d’utilisation.")}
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
                  {tx("{length} champs à corriger, en rouge.", { length: Object.keys(errors).length })}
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
        <div className="ref-landing-intro">
          <p className="ref-landing-lead">{t(SIGNUP_LEAD)}</p>
          <ul className="signup-perks">
            {perks(discount).map(([p, rate]) => (
              <li key={p}>{t(p, { rate })}</li>
            ))}
          </ul>
          {inviter && <ReferralNotice host={inviter.host} />}
        </div>
      </div>
    </main>
  );
}
