import { redirect } from "react-router";
import { ZodError } from "zod";
import { isStandalone } from "./mode.server";
import { isDemo } from "./context.server";
import { assertSameOrigin, clientIp } from "./auth.server";
import { createReferralRequest, ReferralRefused } from "./referral.server";
import { listClasses } from "./classes.server";
import { PracticeError, readProfession } from "../domain/practice";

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

/**
 * Constat 64 : la même réponse, quelle que soit l'issue (accès ouvert, e-mail
 * non parti, vérification par Mikado Deco, adresse déjà connue). La suite
 * arrive par e-mail à l'adresse indiquée.
 */
export type SignupResult = { done: "received" } | { error: string };

export async function handleSignup(
  request: Request,
  referrer: { id: number; name: string } | null,
): Promise<SignupResult> {
  assertSameOrigin(request);
  const form = Object.fromEntries(await request.formData());
  // Champ piège : invisible pour une personne, rempli par un robot.
  if (form.website) return { done: "received" };
  // Profession et téléphone exigés à l'inscription (Cyril, 13/12/2026).
  try {
    readProfession(form.profession, form.professionOther);
  } catch (e) {
    if (e instanceof PracticeError) return { error: e.message };
    throw e;
  }
  if (String(form.phone ?? "").replace(/\D/g, "").length < 8)
    return { error: "Indiquez votre numéro de téléphone." };
  if (form.terms !== "on")
    return { error: "Acceptez les conditions d'utilisation pour créer votre accès." };
  try {
    await createReferralRequest(referrer, form, clientIp(request));
    return { done: "received" };
  } catch (e) {
    if (e instanceof ZodError) return { error: e.issues[0]?.message || "Vérifiez le formulaire." };
    if (e instanceof ReferralRefused || e instanceof PracticeError)
      return { error: e.message };
    throw e;
  }
}
