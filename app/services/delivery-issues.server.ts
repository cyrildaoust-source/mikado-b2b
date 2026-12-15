import type { FormValue } from "../domain/form-value";
import db from "../db.server";
import {
  ISSUE_LIMIT,
  ISSUE_PHOTO_MAX_BYTES,
  issueKindLabel,
  issueStatusLabel,
  type IssueKind,
  type IssueStatus,
} from "../domain/delivery-issue";
import { sniffImage } from "./firm.server";
import { audit } from "./audit-log.server";
import { deliver, enqueueMail, registerMail } from "./outbox.server";
import { appUrl, mikadoAlertEmail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { translator } from "../i18n/core";
import { APP_NAME } from "../domain/brand";
import { quoteRecipient } from "./recipient.server";
import { KeyedError } from "../lib/keyed-error";

// Problème à la livraison (14/12/2026) : l'architecte signale, Mikado Deco
// suit et répond. Une alerte part à Mikado Deco à chaque signalement, et un
// e-mail à l'architecte à chaque réponse ou changement de statut.

export class IssueRefused extends KeyedError {}

export type IssueView = {
  id: number;
  kind: string;
  kindLabel: string;
  product: string;
  description: string;
  hasPhoto: boolean;
  status: string;
  statusLabel: string;
  response: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  author: string;
};

/** Signalements d'un devis, du plus récent au plus ancien, sans les photos. */
export async function quoteIssues(quoteId: number): Promise<IssueView[]> {
  const rows = await db.deliveryIssue.findMany({
    where: { quoteId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      kind: true,
      product: true,
      description: true,
      photoMime: true,
      status: true,
      response: true,
      createdAt: true,
      updatedAt: true,
      resolvedAt: true,
      userId: true,
    },
  });
  const ids = [...new Set(rows.map((r) => r.userId).filter((x): x is number => !!x))];
  const users = ids.length
    ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    kindLabel: issueKindLabel(r.kind),
    product: r.product,
    description: r.description,
    hasPhoto: !!r.photoMime,
    status: r.status,
    statusLabel: issueStatusLabel(r.status),
    response: r.response,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    author: users.find((u) => u.id === r.userId)?.name ?? "",
  }));
}

/** Le projet est-il commandé (contresigné, facturé ou commande Shopify) ? */
export async function isOrdered(quoteId: number) {
  const q = await db.quote.findUnique({
    where: { id: quoteId },
    select: {
      status: true,
      decisions: { where: { status: { in: ["signed", "invoiced"] } }, select: { id: true } },
    },
  });
  return !!q && (q.status === "converted" || q.decisions.length > 0);
}

async function readPhoto(file: FormValue) {
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > ISSUE_PHOTO_MAX_BYTES)
    throw new IssueRefused("La photo dépasse 4 Mo.");
  const data = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(data);
  if (!mime) throw new IssueRefused("Photo en JPEG, PNG ou WebP.");
  return { data, mime };
}

export async function reportIssue(
  shop: string,
  quoteId: number,
  userId: number | null,
  input: { kind: IssueKind; product: string; description: string },
  file: FormValue,
  actor?: string | null,
) {
  if (!(await isOrdered(quoteId)))
    throw new IssueRefused("Un problème se signale une fois le projet commandé.");
  const count = await db.deliveryIssue.count({ where: { quoteId } });
  if (count >= ISSUE_LIMIT)
    throw new IssueRefused("Trop de signalements sur ce projet. Appelez la boutique.");
  const photo = await readPhoto(file);
  let key = "";
  const issue = await db.$transaction(async (tx) => {
    const i = await tx.deliveryIssue.create({
      data: {
        quoteId,
        userId,
        ...input,
        photo: photo ? Buffer.from(photo.data) : null,
        photoMime: photo?.mime ?? null,
      },
    });
    await audit({ kind: "issue.report", shop, actor, ref: quoteId, detail: { issue: i.id, kind: i.kind } }, tx);
    key = await enqueueMail(tx, "issue-mikado", i.id);
    return i;
  });
  await deliver(key).catch(() => null);
  return issue.id;
}

export async function updateIssue(
  shop: string,
  quoteId: number,
  issueId: number,
  input: { status: IssueStatus; response: string },
  actor?: string | null,
) {
  const current = await db.deliveryIssue.findFirst({ where: { id: issueId, quoteId } });
  if (!current) throw new IssueRefused("Signalement introuvable. Rechargez la page.");
  if (current.status === input.status && current.response === input.response) return false;
  let key = "";
  await db.$transaction(async (tx) => {
    await tx.deliveryIssue.update({
      where: { id: issueId },
      data: {
        status: input.status,
        response: input.response,
        resolvedAt:
          input.status === "resolved" ? (current.resolvedAt ?? new Date()) : null,
      },
    });
    const log = await audit(
      { kind: "issue.update", shop, actor, ref: issueId, detail: { quoteId, status: input.status } },
      tx,
    );
    if (log) key = await enqueueMail(tx, "issue-architect", log.id);
  });
  if (key) await deliver(key).catch(() => null);
  return true;
}

export async function issuePhoto(quoteId: number, issueId: number) {
  const i = await db.deliveryIssue.findFirst({
    where: { id: issueId, quoteId },
    select: { photo: true, photoMime: true },
  });
  return i?.photo && i.photoMime ? { data: i.photo, mime: i.photoMime } : null;
}

/** Signalements ouverts ou en cours, pour l'accueil de Mikado Deco. */
export async function openIssues(shop: string) {
  const rows = await db.deliveryIssue.findMany({
    where: { status: { not: "resolved" }, quote: { shop } },
    orderBy: { createdAt: "asc" },
    take: 50,
    select: {
      id: true,
      kind: true,
      product: true,
      status: true,
      createdAt: true,
      quote: {
        select: { id: true, number: true, title: true, owner: { select: { name: true } } },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    quoteId: r.quote.id,
    number: r.quote.number,
    title: r.quote.title,
    owner: r.quote.owner?.name ?? "",
    kindLabel: issueKindLabel(r.kind),
    product: r.product,
    statusLabel: issueStatusLabel(r.status),
    createdAt: r.createdAt.toISOString(),
  }));
}

const ref = (q: { id: number; number: string | null }) => q.number || `devis n° ${q.id}`;

/** Alerte à Mikado Deco : un problème vient d'être signalé. */
registerMail("issue-mikado", async (issueId) => {
  const i = await db.deliveryIssue.findUnique({
    where: { id: issueId },
    select: {
      kind: true,
      product: true,
      description: true,
      photoMime: true,
      userId: true,
      quote: { select: { id: true, number: true, title: true, owner: { select: { name: true } } } },
    },
  });
  if (!i) return null;
  const q = i.quote;
  return {
    to: [mikadoAlertEmail()],
    subject: `[Mikado Pro] Problème à la livraison · ${ref(q)}`,
    ...renderMail({
      preheader: `${issueKindLabel(i.kind)}${i.product ? ` : ${i.product}` : ""}.`,
      meta: [q.number],
      title: "Un problème est signalé.",
      lead: `${q.owner?.name || "Un architecte"} signale un problème sur « ${q.title} ».`,
      blocks: [
        { kind: "quote", text: i.description, by: q.owner?.name || "" },
        {
          kind: "rows",
          rows: [
            { label: "Type", value: issueKindLabel(i.kind) },
            ...(i.product ? [{ label: "Produit", value: i.product }] : []),
            { label: "Photo", value: i.photoMime ? "jointe, à voir dans l'outil" : "aucune" },
          ],
        },
        { kind: "button", label: "Ouvrir le devis", href: `${appUrl()}/app/quotes/${q.id}` },
      ],
    }),
  };
});

/** À l'architecte : Mikado Deco a répondu ou changé le statut. */
registerMail("issue-architect", async (logId) => {
  const log = await db.auditLog.findUnique({ where: { id: logId } });
  const i = log?.ref
    ? await db.deliveryIssue.findUnique({
        where: { id: Number(log.ref) },
        select: {
          kind: true,
          product: true,
          status: true,
          response: true,
          quote: { select: { id: true, number: true, title: true } },
        },
      })
    : null;
  if (!i) return null;
  const to = await quoteRecipient(i.quote.id);
  if (to.via === "mikado") return null;
  // Dans la langue de l'architecte (audit du 15/12/2026).
  const t = translator(to.lang);
  const kinds = new Map([
    ["broken", t("Pièce abîmée ou cassée")],
    ["missing", t("Pièce manquante")],
    ["wrong", t("Mauvaise pièce ou mauvaise finition")],
  ]);
  const kind = kinds.get(i.kind) ?? t("Autre problème");
  const resolved = i.status === "resolved";
  const status = resolved ? t("réglé") : i.status === "progress" ? t("pris en charge") : t("signalé");
  const subject = `${kind} : ${status} · ${i.quote.number || t("devis n° {id}", { id: i.quote.id })}`;
  return {
    to: [to.email],
    // Une réponse va à Mikado Deco, qui suit le signalement.
    replyTo: mikadoAlertEmail(),
    subject,
    ...renderMail({
      lang: to.lang,
      preheader: i.response || subject,
      meta: [i.quote.number],
      title: resolved ? t("Problème réglé.") : t("Nous nous en occupons."),
      lead: `${kind}${i.product ? ` : ${i.product}` : ""}, « ${i.quote.title} ».`,
      blocks: [
        ...(i.response ? [{ kind: "quote" as const, text: i.response, by: APP_NAME }] : []),
        { kind: "button", label: t("Voir le suivi"), href: `${appUrl()}/app/quotes/${i.quote.id}` },
      ],
    }),
  };
});
