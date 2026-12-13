import { redirect, type ActionFunctionArgs } from "react-router";
import { isLang } from "../i18n/core";
import { langCookie } from "../i18n/lang.server";

/**
 * Sélecteur de langue (13/12/2026) : la langue part dans un cookie, et dans le
 * compte si un bureau est connecté, pour la retrouver sur un autre appareil.
 * Retour à la page d'où vient le choix, sur ce site seulement.
 */
export async function action({ request }: ActionFunctionArgs) {
  const origin = request.headers.get("origin");
  if (origin && origin !== "null" && new URL(origin).host !== new URL(request.url).host)
    throw new Response("Origine refusée", { status: 403 });
  const form = await request.formData();
  const lang = String(form.get("lang") ?? "");
  const next = String(form.get("next") ?? "/");
  const back = /^\/(?!\/)[^\s\\]*$/.test(next) ? next : "/";
  if (!isLang(lang)) return redirect(back);
  const { isStandalone } = await import("../services/mode.server");
  if (isStandalone()) {
    const { currentUser } = await import("../services/auth.server");
    const user = await currentUser(request).catch(() => null);
    if (user) {
      const { default: db } = await import("../db.server");
      await db.user.update({ where: { id: user.id }, data: { locale: lang } }).catch(() => null);
    }
  }
  return redirect(back, { headers: { "Set-Cookie": await langCookie(lang) } });
}

export const loader = () => redirect("/");
