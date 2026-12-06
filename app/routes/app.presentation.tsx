import { redirect, type ActionFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { safeNext } from "../services/auth.server";
import { PRESENTATION_COOKIE } from "../domain/pro";

/**
 * Constat 13 : entrer en mode présentation, ou en sortir sur une action
 * explicite (case cochée). Un cookie de l'appareil, gardé 30 jours.
 */
export async function action({ request }: ActionFunctionArgs) {
  await context(request);
  const form = await request.formData();
  const on = form.get("mode") === "on";
  const next = safeNext(String(form.get("next") || "/app/catalogue"));
  if (!on && form.get("confirm") !== "on") return redirect(next);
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
