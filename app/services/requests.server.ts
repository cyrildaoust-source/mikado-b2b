import type { Prisma } from "@prisma/client";
import db from "../db.server";
import { ownerWhere, type OwnerScope } from "./context.server";
import { audit } from "./audit-log.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { asLang, translator } from "../i18n/core";
import { requestBrand } from "./brand-demand.server";
import { issueKindLabel, issueStatusLabel } from "../domain/delivery-issue";
import { sampleNumber, STATUS_LABELS } from "../domain/samples";
import { isKeyOf } from "../domain/one-of";
import {
  REQUESTS_PER_DAY,
  requestFeed,
  requestKindLabel,
  requestStatusLabel,
  type RequestInput,
  type RequestStatus,
} from "../domain/requests";
import { KeyedError } from "../lib/keyed-error";

// Boîte « Demandes » (audit architecte, constat 18, 15/12/2026) : la demande
// est gardée en base, puis une alerte part à Mikado Deco. Mikado Deco répond
// dans l'outil ; l'architecte reçoit la réponse par e-mail et la relit ici.

export class RequestRefused extends KeyedError {}

export async function createRequest(
  shop: string,
  user: { id: number; name: string; email: string },
  owner: OwnerScope,
  input: RequestInput,
) {
  const today = await db.mikadoRequest.count({
    where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
  });
  if (today >= REQUESTS_PER_DAY)
    throw new RequestRefused("Vingt demandes aujourd'hui. Urgent ? shop@mikadodeco.be");
  const quote = input.quoteId
    ? await db.quote.findFirst({
        where: { id: input.quoteId, shop, ...ownerWhere(owner) },
        select: { id: true, title: true },
      })
    : null;
  // Marque manquante : toujours comptée dans « Marques demandées ».
  if (input.kind === "marque")
    await requestBrand(shop, user.id, input.detail, input.message).catch((e: Error) => {
      throw new RequestRefused(e.message);
    });
  const r = await db.mikadoRequest.create({
    data: {
      shop,
      userId: user.id,
      kind: input.kind,
      productId: input.productId,
      product: input.product,
      quoteId: quote?.id ?? null,
      quoteTitle: quote?.title ?? "",
      detail: input.detail,
      message: input.message,
    },
  });
  // Les fichiers 3D demandés comptent dans l'activité (models3d-usage).
  await audit({
    kind: input.kind === "models3d" ? "models3d.request" : "request.create",
    shop,
    actor: `user:${user.id}`,
    ref: input.kind === "models3d" ? input.productId : r.id,
    detail: { request: r.id, kind: input.kind },
  });
  const mail = renderMail({
    preheader: [input.product, input.detail].filter(Boolean).join(" · ") || requestKindLabel(input.kind),
    title: requestKindLabel(input.kind),
    lead: `${user.name} écrit depuis l'outil. Répondez dans Demandes : la réponse lui part par e-mail.`,
    blocks: [
      {
        kind: "rows",
        rows: [
          ...(input.product ? [{ label: "Produit", value: input.product }] : []),
          ...(input.detail ? [{ label: input.kind === "marque" ? "Marque" : "Formats", value: input.detail }] : []),
          ...(quote ? [{ label: "Devis", value: quote.title }] : []),
        ],
      },
      ...(input.message ? [{ kind: "quote" as const, text: input.message, by: user.name }] : []),
      { kind: "button", label: "Répondre dans l'outil", href: `${appUrl()}/app/demandes#demande-r${r.id}` },
    ],
  });
  await sendMail({
    to: [mikadoAlertEmail()],
    replyTo: user.email,
    subject: `${requestKindLabel(input.kind)} · ${input.product || input.detail || user.name}`,
    ...mail,
    tag: "demandes",
    idempotencyKey: `request-${r.id}`,
  }).catch((e) => console.error("[demandes] alerte", e));
  return r.id;
}

/** Réponse de Mikado Pro ; l'architecte la reçoit par e-mail. */
export async function answerRequest(
  shop: string,
  id: number,
  input: { status: RequestStatus; answer: string },
  actor: string | null,
) {
  const r = await db.mikadoRequest.findFirst({
    where: { id, shop },
    include: { user: { select: { email: true, locale: true } } },
  });
  if (!r) throw new RequestRefused("Demande introuvable. Rechargez la page.");
  if (r.status === input.status && r.answer === input.answer) return false;
  await db.mikadoRequest.update({
    where: { id },
    data: {
      status: input.status,
      answer: input.answer,
      answeredAt: input.status === "answered" ? (r.answeredAt ?? new Date()) : null,
    },
  });
  await audit({ kind: "request.answer", shop, actor, ref: id, detail: { status: input.status } });
  // Dans la langue de l'architecte (relecture du 15/12/2026).
  const lang = asLang(r.user.locale);
  const t = translator(lang);
  const status = t(requestStatusLabel(input.status));
  const kind = t(requestKindLabel(r.kind));
  await sendMail({
    to: [r.user.email],
    replyTo: mikadoAlertEmail(),
    subject: `${status} · ${kind}${r.product ? ` · ${r.product}` : ""}`,
    ...renderMail({
      lang,
      preheader: input.answer || status,
      title: kind,
      lead: [r.product, r.detail].filter(Boolean).join(" · ") || r.message.slice(0, 120),
      blocks: [
        ...(input.answer ? [{ kind: "quote" as const, text: input.answer, by: "Mikado Pro" }] : []),
        { kind: "button", label: t("Voir mes demandes"), href: `${appUrl()}/app/demandes#demande-r${id}` },
      ],
    }),
    tag: "demandes-reponse",
  }).catch((e) => console.error("[demandes] réponse", e));
  return true;
}

/** Les liens du tableau de bord ciblent les demandes en attente les plus anciennes. */
export function pendingRequests(shop: string) {
  return {
    where: { shop, status: { in: ["open", "progress"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 50,
  } satisfies Prisma.MikadoRequestFindManyArgs;
}

/**
 * Page Demandes. L'architecte : ses demandes, les signalements de ses devis
 * et ses demandes d'échantillons. Mikado Deco : tout, avec l'auteur.
 */
export async function listFeed(
  shop: string,
  who: { userId: number; owner: OwnerScope; admin: boolean; samples?: boolean },
) {
  const limit = 200;
  const [requests, issues, samples] = await Promise.all([
    db.mikadoRequest.findMany({
      where: who.admin ? { shop } : { shop, userId: who.userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { user: { select: { name: true } } },
    }),
    db.deliveryIssue.findMany({
      where: { quote: { shop, ...ownerWhere(who.admin ? null : who.owner) } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        kind: true,
        product: true,
        description: true,
        status: true,
        response: true,
        createdAt: true,
        quote: { select: { id: true, title: true, owner: { select: { name: true } } } },
      },
    }),
    !who.admin && who.samples === false ? [] : db.sampleRequest.findMany({
      where: who.admin ? {} : { userId: who.userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        status: true,
        project: true,
        note: true,
        answer: true,
        createdAt: true,
        user: { select: { name: true } },
        _count: { select: { items: true } },
      },
    }),
  ]);

  if (who.admin && requests.length === limit) {
    const pending = await db.mikadoRequest.findMany({
      ...pendingRequests(shop),
      include: { user: { select: { name: true } } },
    });

    const shown = new Set(requests.map((r) => r.id));
    for (const r of pending) if (!shown.has(r.id)) requests.push(r);
  }

  return requestFeed({
    requests: requests.map((r) => ({ ...r, who: who.admin ? r.user.name : "" })),
    issues: issues.map((i) => ({
      id: i.id,
      kindLabel: issueKindLabel(i.kind),
      product: i.product,
      description: i.description,
      status: i.status,
      statusLabel: issueStatusLabel(i.status),
      response: i.response,
      createdAt: i.createdAt,
      quoteId: i.quote.id,
      quoteTitle: i.quote.title,
      who: who.admin ? (i.quote.owner?.name ?? "") : "",
    })),
    samples: samples.map((s) => ({
      id: s.id,
      number: sampleNumber(s.id),
      status: s.status,
      statusLabel: (isKeyOf(STATUS_LABELS, s.status) ? STATUS_LABELS[s.status] : undefined) ?? s.status,
      project: s.project,
      note: s.note,
      answer: s.answer,
      items: s._count.items,
      createdAt: s.createdAt,
      who: who.admin ? s.user.name : "",
    })),
  });
}
