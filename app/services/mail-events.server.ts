import { z } from "zod";
import { Resend } from "resend";
import db from "../db.server";
import { alertOnce } from "./outbox.server";

/**
 * Événements de remise du fournisseur d'e-mails (constat 91). Resend signe
 * chaque appel à la manière de Svix : en-têtes svix-id, svix-timestamp et
 * svix-signature, HMAC-SHA256 de « id.horodatage.corps » avec le secret
 * RESEND_WEBHOOK_SECRET (« whsec_… »). Sans secret, tout est refusé. Un
 * événement rejoué ne change rien : chaque état ne s'écrit qu'une fois.
 */
// Le SDK vérifie le corps brut localement, sans requête ni clé d'envoi.
const verifier = new Resend("local-verification-only").webhooks;

export function verifyResendSignature(
  headers: Headers,
  body: string,
  secret = process.env.RESEND_WEBHOOK_SECRET || "",
) {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signature = headers.get("svix-signature");
  if (!secret.startsWith("whsec_") || secret.length <= 6 || !id || !timestamp || !/^\d+$/.test(timestamp) || !signature) return false;
  try {
    verifier.verify({ payload: body, headers: { id, timestamp, signature }, webhookSecret: secret });
    return true;
  } catch {
    return false;
  }
}

const maybeText = z.string().optional().catch(undefined);
/** Événement Resend : seuls ces champs sont lus, un champ d'une autre forme compte comme absent. */
export const mailEventSchema = z
  .object({
    type: maybeText,
    created_at: maybeText,
    data: z.object({ email_id: maybeText }).optional().catch(undefined),
  })
  .catch({});
export type MailEvent = z.infer<typeof mailEventSchema>;

/** Applique un événement vérifié. Rend ce qui a changé, pour le journal. */
export async function applyMailEvent(event: MailEvent) {
  const providerId = event.data?.email_id ?? "";
  if (!providerId) return "ignored";
  const at = event.created_at && !Number.isNaN(Date.parse(event.created_at))
    ? new Date(event.created_at)
    : new Date();
  if (event.type === "email.delivered") {
    const a = await db.mailOutbox.updateMany({ where: { providerId, deliveredAt: null }, data: { deliveredAt: at } });
    const b = await db.decisionReminder.updateMany({ where: { providerId, deliveredAt: null }, data: { deliveredAt: at } });
    return a.count + b.count ? "delivered" : "unchanged";
  }
  if (event.type === "email.bounced" || event.type === "email.complained") {
    const a = await db.mailOutbox.updateMany({ where: { providerId, bouncedAt: null }, data: { bouncedAt: at } });
    const b = await db.decisionReminder.updateMany({ where: { providerId, bouncedAt: null }, data: { bouncedAt: at } });
    if (a.count) {
      const row = await db.mailOutbox.findFirst({ where: { providerId }, select: { id: true, key: true } });
      if (row) await alertOnce(row.id, row.key, "rejeté par la boîte du destinataire");
    }
    return a.count + b.count ? "bounced" : "unchanged";
  }
  return "ignored";
}
