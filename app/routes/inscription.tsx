import {
  useLoaderData,
  type ActionFunctionArgs,
} from "react-router";
import {
  handleSignup,
  signupDiscount,
  signupGuard,
} from "../services/signup.server";
import { pageTitle } from "../domain/brand";
import { SignupPage } from "../components/signup/SignupPage";

// Inscription directe (Cyril, 03/12/2026) : sans parrain, même contrôle de la
// TVA que le lien de parrainage.

export const meta = () => [{ title: pageTitle("Créer mon accès") }];

export async function loader() {
  signupGuard();
  return { discount: await signupDiscount() };
}

export async function action({ request }: ActionFunctionArgs) {
  signupGuard();
  return handleSignup(request, null);
}

export default function Signup() {
  const { discount } = useLoaderData<typeof loader>();
  return <SignupPage discount={discount} />;
}
