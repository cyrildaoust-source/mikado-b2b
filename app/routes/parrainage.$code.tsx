import {
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { Logo } from "../components/Logo";
import { findReferrer } from "../services/referral.server";
import {
  handleSignup,
  signupDiscount,
  signupGuard,
} from "../services/signup.server";
import { firstName } from "../domain/dashboard";
import { pageTitle, APP_NAME } from "../domain/brand";
import { signupPreview } from "../domain/link-preview";
import { SignupPage } from "../components/signup/SignupPage";
import { useT } from "../i18n/react";
import { LangSwitch } from "../components/LangSwitch";

// Lien de parrainage : le même formulaire que /inscription, avec l'architecte
// qui invite en tête ; le compte ouvert lui est relié.

export const meta = ({
  data: d,
}: {
  data?: { valid: boolean; first?: string; origin?: string };
}) => [
  { title: pageTitle("Invitation") },
  { name: "robots", content: "noindex, nofollow" },
  ...signupPreview(
    d?.valid && d.first ? `Rejoignez ${d.first} sur ${APP_NAME}` : `${APP_NAME}, l'outil des architectes`,
    d?.origin,
  ),
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  signupGuard();
  const referrer = await findReferrer(String(params.code));
  const origin = new URL(request.url).origin;
  if (!referrer) return { valid: false as const, origin };
  return {
    valid: true as const,
    origin,
    name: referrer.name,
    first: firstName(referrer.name) || referrer.name,
    firm: referrer.firm,
    discount: await signupDiscount(),
  };
}

export async function action({ request, params }: ActionFunctionArgs) {
  signupGuard();
  const referrer = await findReferrer(String(params.code));
  if (!referrer) return { error: "Ce lien n'est plus valable." };
  return handleSignup(request, referrer);
}

export default function ReferralLanding() {
  const { t, tx } = useT();
  const data = useLoaderData<typeof loader>();
  if (!data.valid)
    return (
      <main className="auth-page">
        <LangSwitch className="lang-corner" />
        <div className="auth-card">
          <p className="auth-brand">
          <Logo />
        </p>
          {/* Un code inconnu ou retiré n'est pas une invitation expirée (audit du 11/12/2026). */}
          <h1>{t("Lien de parrainage inconnu")}</h1>
          <p className="muted">
            {tx("Ce lien ne correspond à aucun parrain actif. Vérifiez-le auprès de la personne qui vous l'a envoyé, ou {lien}.", { lien: <a href="/inscription">{t("créez votre accès sans parrain")}</a> })}
          </p>
        </div>
      </main>
    );
  // « Atelier Lune » invite : pas de prénom à extraire d'un nom de cabinet.
  const ownFirm = !!data.firm && data.firm === data.name;
  return (
    <SignupPage
      discount={data.discount}
      inviter={{
        host: ownFirm ? data.name : data.first,
        firm: data.firm && !ownFirm ? data.firm : null,
      }}
    />
  );
}
