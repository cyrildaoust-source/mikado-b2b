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
import { useT } from "../../i18n/react";
import { LangSwitch } from "../LangSwitch";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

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
          {tx("{host} voit votre nom, votre bureau, l’étape de votre accès et sa commission. Pas vos devis, vos clients ni vos prix.", { host })}
        </li>
        <li>
          {tx("Sans parrain : {lien}. Une question : {lien1}.", { lien: <a href="/inscription">{t("Inscrivez-vous ici")}</a>, lien1: <a href={`mailto:${MIKADO_CONTACT.email}`}>{MIKADO_CONTACT.email}</a> })}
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
  const { t: tt } = useT();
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
          <p className="auth-brand">{APP_NAME}</p>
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
                {t("La suite arrive par e-mail. Voyez aussi les indésirables.")}
              </p>
              <p>
                {tx("Déjà un accès, ou rien reçu ? {lien}", { lien: <a href="/mot-de-passe-oublie">{t("Mot de passe oublié")}</a> })}
              </p>
            </div>
          ) : (
            <Form method="post" className="ref-form" {...check.props}>
              <h2 id="ref-form-title">{t("Créer mon accès")}</h2>
              <p className="muted">
                {t("Gratuit, sans engagement.")}
              </p>
              {/* Consignes avant la saisie (Cyril, 13/12/2026). */}
              <p className="muted form-consigne">
                {t("Tout est obligatoire, sauf le site web.")}
              </p>
              <div className="name-pair">
                <Champ label={t("Prénom")} requis erreur={errors.firstName}>
                  <Input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={70}
                    defaultValue={kept.firstName}
                    data-requis={t("Indiquez votre prénom.")}
                  />
                </Champ>
                <Champ label={t("Nom")} requis erreur={errors.lastName}>
                  <Input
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
                aide={t("Le nom de vos devis. Sans bureau : votre prénom et votre nom.")}
              >
                <Input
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
                requis
                erreur={errors.vat}
                aide={
                  <>
                    {tx("{VAT_EXAMPLE}.", { VAT_EXAMPLE })}
                  </>
                }
              >
                <Input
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
                  {t("Numéro nouveau : accès ouvert tout de suite. Vous pourrez envoyer vos devis après la confirmation de Mikado Pro.")}
                </li>
                <li>
                  {t("Bureau déjà inscrit : demandez une invitation depuis « Mon bureau ».")}
                </li>
              </ul>
              <Champ
                label={t("Adresse e-mail professionnelle")}
                requis
                erreur={errors.email}
                aide={t("{EMAIL_EXAMPLE}.", { EMAIL_EXAMPLE })}
              >
                <Input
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
              <Champ
                label={t("Téléphone")}
                requis
                erreur={errors.phone}
                aide={t("{PHONE_EXAMPLE}.", { PHONE_EXAMPLE })}
              >
                <Input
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
              <Champ
                label={t("Site web ou Instagram")}
                facultatif
                erreur={errors.web}
                aide={t("Exemple : www.votrebureau.be ou @votrebureau")}
              >
                <Input
                  name="web"
                  autoComplete="url"
                  maxLength={250}
                  defaultValue={kept.web}
                />
              </Champ>
              <label className="ref-trap" aria-hidden="true">
                {t("Site web")}
                <Input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              <div className="champ-case" data-erreur={errors.terms ? "" : undefined}>
                <label className="signup-terms">
                  <Input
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
              <Button variant="primary" className="signup-submit" disabled={busy}>
                {busy ? t("Vérification…") : t("Créer mon accès")}
              </Button>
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
