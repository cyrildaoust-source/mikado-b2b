import { z } from "zod";
import db from "../db.server";
import { audit } from "./audit-log.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { MODEL_REQUEST_FORMATS, parseModelRequestFormats, type Models3dRequestError } from "../domain/models3d";

/** Demandes de modèles 3D par compte et par jour, au-delà on écrit à la boutique. */
export const MODEL_REQUESTS_PER_DAY = 20;

const noteSchema = z.string();

/**
 * Modèles 3D sur demande (Cyril, 14/12/2026) : la marque ne publie pas de lien
 * permanent (Vitra) ou réserve ses fichiers aux revendeurs (Ethnicraft).
 * L'architecte coche les formats voulus ; Mikado Deco reçoit l'alerte, télécharge
 * les fichiers chez la marque et les lui envoie. Réponse directe à l'architecte.
 */
export async function requestModels3d(input: {
  user: { id: number; name: string; email: string };
  shop: string;
  product: { id: string; title: string; vendor: string; handle?: string };
  formats: FormDataEntryValue[];
  note: FormDataEntryValue | null;
}): Promise<{ ok: true } | { ok: false; error: Models3dRequestError }> {
  const formats = parseModelRequestFormats(input.formats);
  if (!formats.length) return { ok: false, error: "formats" };
  const since = new Date(Date.now() - 86400000);
  const recent = await db.auditLog.count({
    where: { kind: "models3d.request", actor: `user:${input.user.id}`, at: { gte: since } },
  });
  if (recent >= MODEL_REQUESTS_PER_DAY)
    return { ok: false, error: "limit" };
  const note = noteSchema.safeParse(input.note).data?.trim().slice(0, 1000) ?? "";
  const numeric = input.product.id.split("/").pop() || input.product.id;
  await audit({
    kind: "models3d.request",
    shop: input.shop,
    actor: `user:${input.user.id}`,
    ref: numeric,
    detail: { formats: formats.length },
  });
  const labels = formats.map((f) => MODEL_REQUEST_FORMATS.find((m) => m.id === f)?.label || f);
  const mail = renderMail({
    preheader: `${input.product.vendor} · ${input.product.title}`,
    title: "Demande de modèles 3D",
    lead: `${input.user.name} demande les fichiers 3D de ${input.product.title} (${input.product.vendor}). Téléchargez-les chez la marque et répondez à ce message avec les fichiers.`,
    blocks: [
      { kind: "rows", rows: [{ label: "Formats", value: labels.join(", ") }] },
      ...(note ? [{ kind: "quote" as const, text: note, by: input.user.name }] : []),
      { kind: "button", label: "Voir la fiche", href: `${appUrl()}/app/catalogue/${numeric}` },
    ],
  });
  const sent = await sendMail({
    to: [mikadoAlertEmail()],
    replyTo: input.user.email,
    subject: `Modèles 3D · ${input.product.title} · ${input.user.name}`,
    ...mail,
    tag: "modeles-3d",
  }).catch((e) => {
    console.error("[modèles 3D] alerte", e);
    return null;
  });
  if (!sent || !sent.sent) return { ok: false, error: "mail" };
  return { ok: true };
}
