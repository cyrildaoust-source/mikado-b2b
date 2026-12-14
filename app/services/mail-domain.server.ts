import { promises as dns } from "node:dns";

/**
 * Le domaine d'une adresse reçoit-il du courrier ? (test complet du
 * 14/12/2026 : vérifier que l'e-mail du client existe avant d'envoyer.)
 * Faux seulement quand le DNS répond que le domaine n'existe pas ou n'a ni MX
 * ni adresse ; une panne ou une lenteur du DNS ne bloque jamais l'envoi.
 */
export async function mailDomainExists(email: string, timeoutMs = 3000): Promise<boolean> {
  const domain = email.split("@")[1]?.trim().toLowerCase();
  if (!domain) return false;
  const missing = (e: unknown) =>
    // SAFETY: erreur DNS de Node : seul code, optionnel, est lu.
    ["ENOTFOUND", "ENODATA"].includes((e as { code?: string })?.code ?? "");
  const check = async () => {
    try {
      const mx = await dns.resolveMx(domain);
      if (mx.some((r) => r.exchange && r.exchange !== ".")) return true;
    } catch (e) {
      if (!missing(e)) return true;
    }
    // Sans MX, le courrier va à l'adresse du domaine (RFC 5321).
    try {
      return (await dns.resolve(domain)).length > 0;
    } catch (e) {
      return !missing(e);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((ok) => {
    timer = setTimeout(() => ok(true), timeoutMs);
  });
  try {
    return await Promise.race([check(), late]);
  } finally {
    clearTimeout(timer);
  }
}
