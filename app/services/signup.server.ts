import { redirect } from "react-router";
import { ZodError } from "zod";
import { isStandalone } from "./mode.server";
import { isDemo } from "./context.server";
import { assertSameOrigin, clientIp } from "./auth.server";
import { createReferralRequest, ReferralRefused } from "./referral.server";
import { listClasses } from "./classes.server";

// Inscription publique, directe (/inscription) ou par le lien d'un parrain
// (/parrainage/:code) : même formulaire, même contrôle de la TVA.

export function signupGuard() {
  if (!isStandalone() && !isDemo()) throw redirect("/app");
}

/** Remises de la grille en vigueur : celle de départ et la plus haute. */
export async function signupDiscount() {
  const classes = await listClasses();
  if (!classes.length) return null;
  const rates = classes.map((c) => c.discount);
  const start = classes.filter((c) => c.threshold === 0).map((c) => c.discount);
  return { from: start.length ? Math.max(...start) : null, max: Math.max(...rates) };
}

export type SignupResult = { done: "opened" | "opened-unsent" | "pending" } | { error: string };

export async function handleSignup(
  request: Request,
  referrer: { id: number; name: string } | null,
): Promise<SignupResult> {
  assertSameOrigin(request);
  const form = Object.fromEntries(await request.formData());
  // Champ piège : invisible pour une personne, rempli par un robot.
  if (form.website) return { done: "pending" };
  try {
    const { outcome } = await createReferralRequest(referrer, form, clientIp(request));
    return { done: outcome === "opened" || outcome === "opened-unsent" ? outcome : "pending" };
  } catch (e) {
    if (e instanceof ZodError) return { error: e.issues[0]?.message || "Vérifiez le formulaire." };
    if (e instanceof ReferralRefused) return { error: e.message };
    throw e;
  }
}
