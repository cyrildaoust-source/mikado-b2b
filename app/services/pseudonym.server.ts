import { createHmac } from "node:crypto";

/**
 * Pseudonyme stable d'une adresse e-mail ou IP (audit, constat 65) : les
 * compteurs anti-abus comparent des empreintes, jamais la valeur en clair.
 * Clé : SESSION_SECRET (outil autonome) ou SHOPIFY_API_SECRET.
 */
export function pseudonym(kind: string, value: string) {
  const key = process.env.SESSION_SECRET || process.env.SHOPIFY_API_SECRET || "";
  // Sans secret, les empreintes se retrouveraient par dictionnaire : refus en
  // production, clé de test ailleurs.
  if (!key && process.env.NODE_ENV === "production")
    throw Error("Clé de pseudonyme absente (SESSION_SECRET).");
  return digest(kind, value, key || "mikado-pro");
}

function digest(kind: string, value: string, key: string) {
  return `${kind}:${createHmac("sha256", key).update(`${kind}:${value.trim().toLowerCase()}`).digest("hex").slice(0, 32)}`;
}
