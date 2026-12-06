import type { ActionFunctionArgs } from "react-router";

/**
 * Rapports de la politique de scripts en observation (constat 98). Seuls la
 * directive, l'origine bloquée et le chemin de la page sont journalisés,
 * jamais la requête ni l'adresse IP.
 */
export async function action({ request }: ActionFunctionArgs) {
  const text = (await request.text()).slice(0, 8000);
  try {
    const r = (JSON.parse(text) as { "csp-report"?: Record<string, string> })["csp-report"] ?? {};
    const blocked = String(r["blocked-uri"] ?? "").split("?")[0].slice(0, 200);
    const page = (() => {
      try {
        return new URL(String(r["document-uri"] ?? "")).pathname.replace(/\/[A-Za-z0-9_-]{20,}/g, "/…");
      } catch {
        return "";
      }
    })();
    console.warn(`[csp] ${r["violated-directive"] ?? r["effective-directive"] ?? "?"} ${blocked} sur ${page}`);
  } catch {
    /* rapport illisible : ignoré */
  }
  return new Response(null, { status: 204 });
}
export const loader = () => new Response(null, { status: 405 });
