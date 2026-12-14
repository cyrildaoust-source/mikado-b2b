import type { LoaderFunctionArgs } from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { backupPro } from "../services/purge.server";
import { audit } from "../services/audit-log.server";

/**
 * Les PDF figés sont des octets : sans ce remplacement, JSON.stringify les
 * écrit chiffre par chiffre ({"0":37,"1":80,…}), huit fois plus lourd et
 * illisible à la restauration (audit du 12/12/2026). Ils partent en base64.
 */
function bytesAsBase64(_key: string, value: unknown) {
  if (value instanceof Uint8Array)
    return { base64: Buffer.from(value).toString("base64") };
  // Un Buffer passe d'abord par son toJSON : { type: "Buffer", data: [...] }.
  // SAFETY: JSON.stringify passe ici chaque valeur de la sauvegarde.
  const v = value as { type?: unknown; data?: unknown } | null;
  if (v && v.type === "Buffer" && Array.isArray(v.data))
    // SAFETY: un Buffer sérialisé en JSON a data, tableau d'octets.
    return { base64: Buffer.from(v.data as number[]).toString("base64") };
  return value;
}

/** Sauvegarde JSON de l'outil pro, à télécharger avant de repartir de zéro. */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const data = await backupPro(c.shop);
  const day = data.at.slice(0, 10);
  await audit({ kind: "backup.download", shop: c.shop, actor: c.actor, detail: { quotes: data.quotes.length } });
  return new Response(JSON.stringify(data, bytesAsBase64, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sauvegarde-outil-pro-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
