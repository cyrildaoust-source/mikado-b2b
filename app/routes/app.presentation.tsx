import { redirect, type ActionFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { safeNext } from "../services/auth.server";
import { PRESENTATION_COOKIE } from "../domain/pro";

/**
 * Mode présentation retiré de l'interface sur décision de Cyril du 07/12/2026 ;
 * route et lecture du cookie gardées pour le jour où il reviendrait (audit, constat 34).
 *
 * Constat 13 : entrer en mode présentation, ou en sortir sur une action
 * explicite (case cochée). Un cookie de l'appareil, gardé 30 jours.
 */
export async function action({ request }: ActionFunctionArgs) {
  await context(request);
  const form = await request.formData();
  // Mode retiré de l'interface (Cyril, 07/12/2026) : on ne l'active plus,
  // toute demande efface le cookie.
  const on = false as boolean;
  const next = safeNext(String(form.get("next") || "/app/catalogue"));
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return redirect(on ? "/app/catalogue" : next, {
    headers: {
      "Set-Cookie": on
        ? `${PRESENTATION_COOKIE}=1; Path=/; Max-Age=2592000; SameSite=Lax; HttpOnly${secure}`
        : `${PRESENTATION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly${secure}`,
    },
  });
}
export function loader() {
  return redirect("/app");
}
