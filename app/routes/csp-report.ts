import type { ActionFunctionArgs } from "react-router";

/**
 * Rapports de la politique de scripts en observation (constat 98). Seuls la
 * directive, l'origine bloquée et le chemin de la page sont journalisés,
 * jamais la requête ni l'adresse IP.
 */
/** Une valeur journalisée tient sur une ligne : pas de fausse ligne injectée. */
const oneLine = (v: unknown, max: number) => String(v ?? "").replace(/[\r\n\t]/g, " ").slice(0, max);

export async function action({ request }: ActionFunctionArgs) {
  // Corps annoncé trop gros : refusé sans le lire.
  if (Number(request.headers.get("content-length") || 0) > 8000)
    return new Response(null, { status: 413 });
  const text = (await request.text()).slice(0, 8000);
  try {
    // SAFETY: un rapport CSP est un objet de chaînes sous csp-report.
    const r = (JSON.parse(text) as { "csp-report"?: Record<string, string> })["csp-report"] ?? {};
    const blocked = oneLine(String(r["blocked-uri"] ?? "").split("?")[0], 200);
    const page = (() => {
      try {
        return new URL(String(r["document-uri"] ?? "")).pathname.replace(/\/[A-Za-z0-9_-]{20,}/g, "/…");
      } catch {
        return "";
      }
    })();
    const directive = oneLine(r["violated-directive"] ?? r["effective-directive"] ?? "?", 100);
    console.warn(`[csp] ${directive} ${blocked} sur ${oneLine(page, 200)}`);
  } catch {
    /* rapport illisible : ignoré */
  }
  return new Response(null, { status: 204 });
}
export const loader = () => new Response(null, { status: 405 });
