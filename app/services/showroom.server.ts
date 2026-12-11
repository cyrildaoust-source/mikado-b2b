import db from "../db.server";
import { audit } from "./audit-log.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { ownerWhere, type OwnerScope } from "./context.server";
import { readState } from "../domain/quote";
import { supplierRows } from "../domain/documents";
import {
  canCancelVisit,
  canMoveVisit,
  longDay,
  MOMENT_LABELS,
  parseMoment,
  parsePeople,
  parseTime,
  parseVisitDay,
  readVisitItems,
  visitNumber,
  type VisitItem,
  type VisitStatus,
} from "../domain/showroom";

/**
 * Visites au showroom (feuille de route du 11/12/2026, chantier 7).
 * L'architecte propose un jour depuis un devis ; Mikado Deco confirme l'heure
 * et prépare les produits retenus. Rien n'est écrit dans Shopify.
 */

/** Produits retenus de la dernière version enregistrée du devis, lots dépliés. */
export async function visitItemsOf(shop: string, quoteId: number, owner: OwnerScope) {
  const q = await db.quote.findFirst({
    where: { id: quoteId, shop, status: { not: "deleted" }, ...ownerWhere(owner) },
    select: { id: true, title: true, customer: true, state: true },
  });
  if (!q) return null;
  const state = readState(q.state);
  const items: VisitItem[] = state
    ? supplierRows(state)
        .filter((r) => r.produit)
        .slice(0, 80)
        .map((r) => ({
          room: r.piece,
          vendor: r.marque,
          title: r.produit,
          finish: r.finition,
          sku: r.reference,
          image: r.image,
          qty: r.quantite,
        }))
    : [];
  return { id: q.id, title: q.title, customer: q.customer, items };
}

export async function listVisits(who: { id: number; admin: boolean }) {
  return db.showroomVisit.findMany({
    where: who.admin ? {} : { userId: who.id },
    orderBy: [{ day: "desc" }, { id: "desc" }],
    take: 200,
    include: {
      quote: { select: { id: true, title: true, number: true } },
      user: { select: { name: true, email: true, firm: { select: { name: true } } } },
    },
  });
}

export async function requestVisit(
  c: { shop: string; userId: number; owner: OwnerScope },
  form: { quote: unknown; day: unknown; moment: unknown; people: unknown; note: unknown },
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const day = parseVisitDay(form.day);
  if (!day) return { ok: false, error: "Choisissez un jour à partir de demain, dans les trois mois." };
  const open = await db.showroomVisit.count({
    where: { userId: c.userId, status: { in: ["requested", "confirmed"] } },
  });
  if (open >= 5)
    return { ok: false, error: "Vous avez déjà cinq visites prévues. Annulez-en une ou écrivez à shop@mikadodeco.be." };
  const quoteId = Number(form.quote);
  const quote = Number.isSafeInteger(quoteId) && quoteId > 0 ? await visitItemsOf(c.shop, quoteId, c.owner) : null;
  const moment = parseMoment(form.moment);
  const note = typeof form.note === "string" ? form.note.trim().slice(0, 1000) : "";
  const visit = await db.showroomVisit.create({
    data: {
      userId: c.userId,
      quoteId: quote?.id ?? null,
      day,
      moment,
      people: parsePeople(form.people),
      note,
      items: JSON.stringify(quote?.items ?? []),
    },
    include: { user: { select: { name: true, email: true } } },
  });
  await audit({ kind: "showroom.request", ref: visit.id, detail: { items: quote?.items.length ?? 0 } });
  const items = quote?.items ?? [];
  const mail = renderMail({
    preheader: `${longDay(day)}, ${MOMENT_LABELS[moment].toLowerCase()}`,
    meta: [visitNumber(visit.id)],
    title: "Visite au showroom demandée",
    lead: `${visit.user.name} souhaite venir le ${longDay(day)}, ${MOMENT_LABELS[moment].toLowerCase()}, à ${visit.people}.`,
    blocks: [
      ...(quote ? [{ kind: "rows" as const, rows: [{ label: "Projet", value: quote.title }] }] : []),
      ...(items.length
        ? [{
            kind: "list" as const,
            items: items.map((i) => `${i.vendor ? `${i.vendor} · ` : ""}${i.title}${i.finish ? ` - ${i.finish}` : ""}${i.sku ? ` (réf. ${i.sku})` : ""}`),
          }]
        : []),
      ...(note ? [{ kind: "quote" as const, text: note, by: visit.user.name }] : []),
      { kind: "button", label: "Confirmer l'heure", href: `${appUrl()}/app/showroom#${visitNumber(visit.id)}` },
    ],
  });
  await sendMail({
    to: [mikadoAlertEmail()],
    replyTo: visit.user.email,
    subject: `Visite ${visitNumber(visit.id)} · ${visit.user.name} · ${longDay(day)}`,
    ...mail,
    tag: `visite-${visit.id}`,
    idempotencyKey: `showroom-request-${visit.id}`,
  }).catch((e) => console.error("[showroom] alerte", e));
  return { ok: true, id: visit.id };
}

/** Mikado Deco confirme (avec l'heure), propose un autre jour, ou note la visite faite. */
export async function moveVisit(
  id: number,
  to: VisitStatus,
  form: { time: unknown; answer: unknown },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = await db.showroomVisit.findUnique({
    where: { id },
    include: { user: { select: { name: true, email: true } } },
  });
  if (!v) return { ok: false, error: "Visite introuvable." };
  if (!canMoveVisit(v.status, to)) return { ok: false, error: "Cette visite a déjà changé : rechargez la page." };
  const time = to === "confirmed" ? parseTime(form.time) : null;
  if (to === "confirmed" && !time) return { ok: false, error: "Indiquez l'heure du rendez-vous." };
  const answer = typeof form.answer === "string" ? form.answer.trim().slice(0, 1000) : "";
  if (to === "declined" && !answer)
    return { ok: false, error: "Proposez un autre jour à l'architecte dans le message." };
  const done = await db.showroomVisit.updateMany({
    where: { id, status: v.status },
    data: {
      status: to,
      ...(time ? { time, confirmedAt: new Date() } : {}),
      ...(answer ? { answer } : {}),
    },
  });
  if (!done.count) return { ok: false, error: "Cette visite a déjà changé : rechargez la page." };
  await audit({ kind: `showroom.${to}`, ref: id });
  if (to === "confirmed" || to === "declined" || to === "cancelled") {
    const title =
      to === "confirmed"
        ? `Visite confirmée le ${longDay(v.day)} à ${time}`
        : to === "declined"
          ? "Votre visite au showroom : un autre jour à prévoir"
          : "Votre visite au showroom est annulée";
    const items = readVisitItems(v.items);
    const mail = renderMail({
      preheader: title,
      meta: [visitNumber(id)],
      title,
      lead:
        to === "confirmed"
          ? `Nous vous attendons rue du Doyenné 75, 1180 Uccle.${items.length ? ` Les ${items.length} produits de votre devis seront prêts.` : ""}`
          : undefined,
      blocks: [
        ...(answer ? [{ kind: "quote" as const, text: answer, by: "Mikado Pro" }] : []),
        { kind: "button", label: "Voir mes visites", href: `${appUrl()}/app/showroom` },
      ],
    });
    await sendMail({
      to: [v.user.email],
      replyTo: mikadoAlertEmail(),
      subject: `${title} · ${visitNumber(id)}`,
      ...mail,
      tag: `visite-${id}-${to}`,
      idempotencyKey: `showroom-${id}-${to}`,
    }).catch((e) => console.error("[showroom] avis", e));
  }
  return { ok: true };
}

export async function cancelOwnVisit(userId: number, id: number) {
  const v = await db.showroomVisit.findFirst({ where: { id, userId } });
  if (!v || !canCancelVisit(v.status)) return { ok: false as const, error: "Cette visite ne peut plus être annulée." };
  await db.showroomVisit.updateMany({ where: { id, userId, status: v.status }, data: { status: "cancelled" } });
  await audit({ kind: "showroom.withdrawn", ref: id });
  await sendMail({
    to: [mikadoAlertEmail()],
    subject: `Visite ${visitNumber(id)} annulée par l'architecte (${longDay(v.day)})`,
    text: `La visite ${visitNumber(id)} du ${longDay(v.day)} est annulée par l'architecte.\n\n${appUrl()}/app/showroom`,
    tag: `visite-${id}-retrait`,
    idempotencyKey: `showroom-${id}-withdrawn`,
  }).catch((e) => console.error("[showroom] retrait", e));
  return { ok: true as const };
}
