import { createHmac } from "node:crypto";

export function pseudonym(kind: string, value: string) {
  const key = process.env.SESSION_SECRET || process.env.SHOPIFY_API_SECRET || "";
  if (!key && process.env.NODE_ENV === "production")
    throw Error("Clé de pseudonyme absente (SESSION_SECRET).");
  return digest(kind, value, key || "mikado-pro");
}

function digest(kind: string, value: string, key: string) {
  return `${kind}:${createHmac("sha256", key).update(`${kind}:${value.trim().toLowerCase()}`).digest("hex").slice(0, 32)}`;
}
