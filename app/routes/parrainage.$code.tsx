import {
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import { findReferrer } from "../services/referral.server";
import {
  handleSignup,
  signupDiscount,
  signupGuard,
} from "../services/signup.server";
import { firstName } from "../domain/dashboard";
import { pageTitle, APP_NAME } from "../domain/brand";
import { SignupPage } from "../components/signup/SignupPage";

// Lien de parrainage : le même formulaire que /inscription, avec l'architecte
// qui invite en tête ; le compte ouvert lui est relié.

export const meta = () => [
  { title: pageTitle("Invitation") },
  { name: "robots", content: "noindex, nofollow" },
];

export async function loader({ params }: LoaderFunctionArgs) {
  signupGuard();
  const referrer = await findReferrer(String(params.code));
  if (!referrer) return { valid: false as const };
  return {
    valid: true as const,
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
  const data = useLoaderData<typeof loader>();
  if (!data.valid)
    return (
      <main className="auth-page">
        <div className="auth-card">
          <p className="auth-brand">{APP_NAME}</p>
          {/* Un code inconnu ou retiré n'est pas une invitation expirée (audit du 11/12/2026). */}
          <h1>Lien de parrainage inconnu</h1>
          <p className="muted">
            Ce lien ne correspond à aucun parrain actif. Vérifiez-le auprès de la
            personne qui vous l'a envoyé, ou{" "}
            <a href="/inscription">créez votre accès sans parrain</a>.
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
