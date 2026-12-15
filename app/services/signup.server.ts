import { rawText, type FormFields } from "../domain/form-value";
import { requestLang } from "../i18n/lang.server";
import { ZodError } from "zod";
import { assertSameOrigin, clientIp } from "./auth.server";
import { createReferralRequest, ReferralRefused } from "./referral.server";
import { listClasses } from "./classes.server";
import { PracticeError, readProfession } from "../domain/practice";
import { HONEYPOT_FIELD, PHONE_MESSAGE } from "../domain/form-messages";
import { publicError } from "./errors.server";

export function signupGuard() {
}

export async function signupDiscount() {
  const classes = await listClasses();
  if (!classes.length) return null;
  const rates = classes.map((c) => c.discountPercent);
  const start = classes.filter((c) => c.thresholdCentsExclVat === 0).map((c) => c.discountPercent);
  return { from: start.length ? Math.max(...start) : null, max: Math.max(...rates) };
}

export type SignupResult =
  | { done: "received" }
  | { error: string; field?: string; values?: Record<string, string> };

/** Champ de l'inscription à qui revient une erreur de contrôle. */
function fieldOf(path: readonly PropertyKey[], form: FormFields) {
  const k = String(path[0] ?? "");
  if (k === "name") return String(form.firstName ?? "").trim() ? "lastName" : "firstName";
  return ["firm", "email", "vat", "phone", "web"].includes(k) ? k : undefined;
}

/** Réponses renvoyées avec une erreur : rien n'est à retaper (sauf le piège). */
function kept(form: FormFields) {
  const out: Record<string, string> = {};
  for (const k of ["firstName", "lastName", "profession", "professionOther", "firm", "vat", "email", "phone", "web", "terms"]) {
    const v = rawText(form[k]);
    if (v !== null) out[k] = v.slice(0, 300);
  }
  return out;
}

export async function handleSignup(
  request: Request,
  referrer: { id: number; name: string } | null,
): Promise<SignupResult> {
  assertSameOrigin(request);
  const form = Object.fromEntries(await request.formData());
  if (form[HONEYPOT_FIELD]) return { done: "received" };
  const values = kept(form);
  try {
    readProfession(form.profession, form.professionOther);
  } catch (e) {
    if (e instanceof PracticeError) return { ...publicError(e, "inscription"), field: e.field, values };
    throw e;
  }
  if (String(form.phone ?? "").replace(/\D/g, "").length < 8)
    return { error: PHONE_MESSAGE, field: "phone", values };
  if (form.terms !== "on")
    return {
      error: "Cochez les conditions d’utilisation.",
      field: "terms",
      values,
    };
  try {
    await createReferralRequest(referrer, form, clientIp(request), await requestLang(request));
    return { done: "received" };
  } catch (e) {
    if (e instanceof ZodError) {
      const issue = e.issues[0];
      return {
        error: issue?.message || "Vérifiez le formulaire.",
        field: issue ? fieldOf(issue.path, form) : undefined,
        values,
      };
    }
    if (e instanceof PracticeError) return { ...publicError(e, "inscription"), field: e.field, values };
    if (e instanceof ReferralRefused) return { error: e.message, values };
    throw e;
  }
}
