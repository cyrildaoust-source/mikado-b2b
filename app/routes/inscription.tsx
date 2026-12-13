import {
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "react-router";
import {
  handleSignup,
  signupDiscount,
  signupGuard,
} from "../services/signup.server";
import { pageTitle, APP_NAME } from "../domain/brand";
import { signupPreview } from "../domain/link-preview";
import { SignupPage } from "../components/signup/SignupPage";

// Inscription directe (Cyril, 03/12/2026) : sans parrain, même contrôle de la
// TVA que le lien de parrainage.

export const meta = ({ data: d }: { data?: { origin?: string } }) => [
  { title: pageTitle("Créer mon accès") },
  { name: "robots", content: "noindex, nofollow" },
  ...signupPreview(`${APP_NAME}, l'outil des architectes`, d?.origin),
];

export async function loader({ request }: LoaderFunctionArgs) {
  signupGuard();
  return { discount: await signupDiscount(), origin: new URL(request.url).origin };
}

export async function action({ request }: ActionFunctionArgs) {
  signupGuard();
  return handleSignup(request, null);
}

export default function Signup() {
  const { discount } = useLoaderData<typeof loader>();
  return <SignupPage discount={discount} />;
}
