import db from "../db.server";
import { mikadoAlertEmail } from "./mail.server";
import { audit } from "./audit-log.server";
import { asLang, type Lang } from "../i18n/core";

export type QuoteRecipient = {
  email: string;
  name: string;
  /** owner : l'auteur du devis ; office : le responsable actif de son bureau ; mikado : l'équipe. */
  via: "owner" | "office" | "mikado";
  /** Langue choisie par la personne dans l'outil ; le français pour l'équipe (13/12/2026). */
  lang: Lang;
};

/**
 * Destinataire d'un avis sur un devis, relu au moment de chaque envoi et de
 * chaque reprise (audit, constat 87) : l'architecte du devis s'il a encore
 * accès ; sinon le responsable actif de son bureau ; sinon Mikado Deco. Un
 * compte retiré ne reçoit plus rien. Le repli est tracé, sans adresse.
 */
export async function quoteRecipient(quoteId: number): Promise<QuoteRecipient> {
  const q = await db.quote.findUnique({
    where: { id: quoteId },
    select: {
      shop: true,
      owner: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          active: true,
          locale: true,
          office: { select: { id: true, email: true, name: true, active: true, locale: true } },
        },
      },
    },
  });
  const o = q?.owner;
  if (!o || o.role !== "architect") return { email: mikadoAlertEmail(), name: "Mikado Deco", via: "mikado", lang: "fr" };
  if (o.active) return { email: o.email, name: o.name, via: "owner", lang: asLang(o.locale) };
  const head = o.office?.active ? o.office : null;
  await audit({
    kind: "notify.fallback",
    shop: q?.shop,
    ref: quoteId,
    detail: { owner: o.id, to: head ? "office" : "mikado" },
  });
  return head
    ? { email: head.email, name: head.name, via: "office", lang: asLang(head.locale) }
    : { email: mikadoAlertEmail(), name: "Mikado Deco", via: "mikado", lang: "fr" };
}
