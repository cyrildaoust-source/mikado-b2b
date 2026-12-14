import { asLang, translator } from "../i18n/core";
import type { Prisma } from "@prisma/client";
import db from "../db.server";
import { audit } from "./audit-log.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import {
  canCancelOwn,
  canMove,
  DELIVERY_LABELS,
  parseDelivery,
  parseNeededBy,
  parseSampleItems,
  SAMPLE_REQUESTS_PER_DAY,
  sampleNumber,
  STATUS_LABELS,
  OPEN_SAMPLE_STATUSES,
  type SampleStatus,
} from "../domain/samples";

/**
 * Demandes d'échantillons (feuille de route du 11/12/2026, chantier 6).
 * L'architecte voit les siennes ; Mikado Deco (admin) les voit toutes et les
 * fait avancer. Chaque étape utile part par e-mail : la demande à Mikado Deco,
 * « prête » et « envoyée » à l'architecte.
 */

export type SampleWho = { id: number; admin: boolean };

const day = (d: Date) =>
  d.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });

/**
 * Demandes d'échantillons : toutes celles en cours, et les `closedTake`
 * terminées les plus récentes (« Voir plus », 14/12/2026).
 */
export async function listSampleRequests(who: SampleWho, closedTake = 26) {
  const mine = who.admin ? {} : { userId: who.id };
  const args = {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: {
      items: { orderBy: { id: "asc" } },
      user: { select: { name: true, email: true, firm: { select: { name: true } } } },
    },
  } satisfies Prisma.SampleRequestFindManyArgs;
  const [open, closed] = await Promise.all([
    db.sampleRequest.findMany({ ...args, where: { ...mine, status: { in: OPEN_SAMPLE_STATUSES } } }),
    db.sampleRequest.findMany({
      ...args,
      where: { ...mine, status: { notIn: OPEN_SAMPLE_STATUSES } },
      take: closedTake,
    }),
  ]);
  return { open, closed };
}

export async function createSampleRequest(
  userId: number,
  form: { items: unknown; project: unknown; neededBy: unknown; delivery: unknown; note: unknown },
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const items = parseSampleItems(form.items);
  if (!items.length) return { ok: false, error: "Cochez au moins une finition." };
  const since = new Date(Date.now() - 86400000);
  const recent = await db.sampleRequest.count({ where: { userId, createdAt: { gte: since } } });
  if (recent >= SAMPLE_REQUESTS_PER_DAY)
    return {
      ok: false,
      error: "Vous avez déjà envoyé dix demandes aujourd'hui. Écrivez à shop@mikadodeco.be si c'est urgent.",
    };
  const clean = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const request = await db.sampleRequest.create({
    data: {
      userId,
      project: clean(form.project, 120),
      neededBy: parseNeededBy(form.neededBy),
      delivery: parseDelivery(form.delivery),
      note: clean(form.note, 1000),
      items: { create: items },
    },
    include: { items: true, user: { select: { name: true, email: true } } },
  });
  await audit({ kind: "samples.request", ref: request.id, detail: { items: items.length } });
  const mail = renderMail({
    preheader: `${items.length} échantillon${items.length > 1 ? "s" : ""} à préparer`,
    meta: [sampleNumber(request.id)],
    title: "Demande d'échantillons",
    lead: `${request.user.name} demande ${items.length} échantillon${items.length > 1 ? "s" : ""}.`,
    blocks: [
      {
        kind: "rows",
        rows: [
          ...(request.project ? [{ label: "Projet", value: request.project }] : []),
          { label: "Remise", value: DELIVERY_LABELS[parseDelivery(request.delivery)] },
          ...(request.neededBy ? [{ label: "À recevoir avant le", value: day(request.neededBy) }] : []),
        ],
      },
      {
        kind: "list",
        items: request.items.map(
          (i) => `${i.vendor} · ${i.title}${i.finish ? ` - ${i.finish}` : ""}${i.sku ? ` (réf. ${i.sku})` : ""}`,
        ),
      },
      ...(request.note ? [{ kind: "quote" as const, text: request.note, by: request.user.name }] : []),
      { kind: "button", label: "Ouvrir la demande", href: `${appUrl()}/app/echantillons#${sampleNumber(request.id)}` },
    ],
  });
  await sendMail({
    to: [mikadoAlertEmail()],
    replyTo: request.user.email,
    subject: `Échantillons ${sampleNumber(request.id)} · ${request.user.name}`,
    ...mail,
    tag: `echantillons-${request.id}`,
    idempotencyKey: `samples-request-${request.id}`,
  }).catch((e) => console.error("[échantillons] alerte", e));
  return { ok: true, id: request.id };
}

/** Mikado Deco fait avancer une demande (prête, envoyée, rendue, annulée). */
export async function moveSampleRequest(
  id: number,
  to: SampleStatus,
  answer: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await db.sampleRequest.findUnique({
    where: { id },
    include: { user: { select: { name: true, email: true, locale: true } }, items: true },
  });
  if (!r) return { ok: false, error: "Demande introuvable." };
  if (!canMove(r.status, to)) return { ok: false, error: "Cette demande a déjà changé : rechargez la page." };
  const now = new Date();
  const updated = await db.sampleRequest.updateMany({
    where: { id, status: r.status },
    data: {
      status: to,
      answer: answer.trim().slice(0, 1000) || r.answer,
      ...(to === "ready" ? { readyAt: now } : {}),
      ...(to === "sent" ? { sentAt: now } : {}),
      ...(to === "returned" ? { returnedAt: now } : {}),
      ...(to === "cancelled" ? { cancelledAt: now } : {}),
    },
  });
  if (!updated.count) return { ok: false, error: "Cette demande a déjà changé : rechargez la page." };
  await audit({ kind: `samples.${to}`, ref: id });
  if (to === "ready" || to === "sent" || to === "cancelled") {
    const n = r.items.length;
    // Dans la langue de l'architecte (13/12/2026).
    const t = translator(asLang(r.user.locale));
    const title =
      to === "ready"
        ? t("Vos échantillons sont prêts au magasin")
        : to === "sent"
          ? t("Vos échantillons sont partis")
          : t("Demande d'échantillons annulée");
    const lead =
      to === "ready"
        ? n > 1
          ? t("{n} échantillons vous attendent chez Mikado Deco, rue du Doyenné 75, 1180 Uccle.", { n })
          : t("1 échantillon vous attend chez Mikado Deco, rue du Doyenné 75, 1180 Uccle.")
        : to === "sent"
          ? n > 1
            ? t("{n} échantillons sont en route.", { n })
            : t("1 échantillon est en route.")
          : t("Mikado Pro a annulé cette demande.");
    const text = answer.trim();
    const mail = renderMail({
      lang: t.lang,
      preheader: title,
      meta: [sampleNumber(id)],
      title,
      lead,
      blocks: [
        ...(text ? [{ kind: "quote" as const, text, by: "Mikado Pro" }] : []),
        {
          kind: "list",
          items: r.items.map((i) => `${i.vendor} · ${i.title}${i.finish ? ` - ${i.finish}` : ""}`),
        },
        ...(to !== "cancelled"
          ? [{ kind: "note" as const, text: t("Merci de les rapporter dans les 30 jours, ou de nous dire si vous les gardez pour le projet.") }]
          : []),
        { kind: "button", label: t("Voir mes échantillons"), href: `${appUrl()}/app/echantillons` },
      ],
    });
    await sendMail({
      to: [r.user.email],
      replyTo: mikadoAlertEmail(),
      subject: `${title} · ${sampleNumber(id)}`,
      ...mail,
      tag: `echantillons-${id}-${to}`,
      idempotencyKey: `samples-${id}-${to}`,
    }).catch((e) => console.error("[échantillons] avis", e));
  }
  return { ok: true };
}

/** L'architecte retire sa demande tant qu'elle n'est pas préparée. */
export async function cancelOwnSampleRequest(userId: number, id: number) {
  const r = await db.sampleRequest.findFirst({ where: { id, userId } });
  if (!r || !canCancelOwn(r.status)) return { ok: false as const, error: "Cette demande est déjà en préparation." };
  await db.sampleRequest.updateMany({
    where: { id, userId, status: "requested" },
    data: { status: "cancelled", cancelledAt: new Date() },
  });
  await audit({ kind: "samples.withdrawn", ref: id });
  await sendMail({
    to: [mikadoAlertEmail()],
    subject: `Échantillons ${sampleNumber(id)} retirés par l'architecte`,
    text: `La demande ${sampleNumber(id)} a été retirée : rien à préparer.\n\n${appUrl()}/app/echantillons`,
    tag: `echantillons-${id}-retrait`,
    idempotencyKey: `samples-${id}-withdrawn`,
  }).catch((e) => console.error("[échantillons] retrait", e));
  return { ok: true as const };
}

/** Demandes à traiter par Mikado Deco (accueil, menu). */
export function openSampleCount() {
  return db.sampleRequest.count({ where: { status: "requested" } });
}

export { STATUS_LABELS };
