import type { ActionFunctionArgs } from "react-router";
import { decodeJson, listOf, objectOf } from "../domain/json-tree";

/**
 * Rapports de la politique de scripts en observation (constat 98). Seuls la
 * directive, l'origine bloquée et le chemin de la page sont journalisés,
 * jamais la requête ni l'adresse IP.
 */
/** Une valeur journalisée tient sur une ligne : pas de fausse ligne injectée. */
const oneLine = (v: string, max: number) => v.replace(/[\r\n\t]/g, " ").slice(0, max);

export async function action({ request }: ActionFunctionArgs) {
  // Corps annoncé trop gros : refusé sans le lire.
  if (Number(request.headers.get("content-length") || 0) > 8000)
    return new Response(null, { status: 413 });
  const text = (await request.text()).slice(0, 8000);
  // Rapport illisible : ignoré.
  const parsed = decodeJson(text);
  const body = objectOf(parsed);
  if (!body && !listOf(parsed)) return new Response(null, { status: 204 });
  const r = objectOf(body?.["csp-report"]) ?? {};
  const blocked = oneLine(String(r["blocked-uri"] ?? "").split("?")[0], 200);
  const page = (() => {
    try {
      return new URL(String(r["document-uri"] ?? "")).pathname.replace(/\/[A-Za-z0-9_-]{20,}/g, "/…");
    } catch {
      return "";
    }
  })();
  const directive = oneLine(String(r["violated-directive"] ?? r["effective-directive"] ?? "?"), 100);
  console.warn(`[csp] ${directive} ${blocked} sur ${oneLine(page, 200)}`);
  return new Response(null, { status: 204 });
}
export const loader = () => new Response(null, { status: 405 });
