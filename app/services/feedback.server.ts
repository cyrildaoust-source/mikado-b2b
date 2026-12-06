import { z } from "zod";
import { quoteRecipient } from "./recipient.server";
import db from "../db.server";
import { fiscalTotals, money, quoteSchema } from "../domain/quote";
import {
  applyChoices,
  choiceChanges,
  selectChoices,
  type Choices,
} from "../domain/proposal";
import { resolveShare } from "./share.server";
import { saveQuote } from "./quotes.server";
import { appUrl } from "./mail.server";
import { deliver, enqueueMail, registerMail } from "./outbox.server";
import { renderMail } from "./mail-layout.server";
import { withFullName } from "../domain/person";

// Retour du client sans acceptation (Cyril, 02/12/2026) : il compose sa
// proposition, écrit ses questions, et l'architecte prépare une nouvelle
// version. Rien n'est accepté ni facturé.

/** Au-delà, le lien n'enregistre plus de retour : l'architecte est déjà prévenu. */
export const FEEDBACK_LIMIT = 20;

const choicesSchema = z.object({
  groups: z.record(z.string().max(100), z.string().max(100)).default({}),
  options: z.record(z.string().max(100), z.boolean()).default({}),
});

export const feedbackSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Indiquez votre prénom et votre nom.")
    .max(120),
  // Facultatif (Cyril, 05/12/2026) : des choix modifiés suffisent.
  message: z.string().trim().max(2000).default(""),
  choices: z
    .string()
    .max(20000)
    .transform((raw, ctx) => {
      try {
        return choicesSchema.parse(JSON.parse(raw || "{}"));
      } catch {
        ctx.addIssue({ code: "custom", message: "Choix illisibles." });
        return z.NEVER;
      }
    }),
});

export async function sendFeedback(
  token: string,
  raw: Record<string, unknown>,
) {
  const share = await resolveShare(token, false);
  if (share.status !== "open")
    throw Error(
      "Ce lien n'est plus valable : demandez une nouvelle proposition.",
    );
  if (share.quoteStatus !== "draft")
    throw Error("Cette proposition a déjà été acceptée.");
  const input = feedbackSchema.parse(withFullName(raw));
  const sent = await db.quoteFeedback.count({
    where: { shareId: share.shareId },
  });
  if (sent >= FEEDBACK_LIMIT)
    throw Error(
      "Vos messages sont bien arrivés. Attendez la nouvelle proposition.",
    );
  if (!input.message && !choiceChanges(share.state, input.choices).length)
    throw Error(
      "Changez un choix ci-dessus ou écrivez un mot à votre architecte.",
    );
  const chosen = applyChoices(share.state, input.choices);
  const f = fiscalTotals(chosen);
  // Constat 90 : l'avis à l'architecte naît avec le retour, puis part ou est repris.
  const fb = await db.$transaction(async (tx) => {
    const created = await tx.quoteFeedback.create({
      data: {
        quoteId: share.quoteId,
        shareId: share.shareId,
        revisionId: share.revisionId,
        name: input.name,
        message: input.message,
        choices: JSON.stringify(input.choices),
        gross: f.complete ? f.gross : 0,
      },
    });
    await enqueueMail(tx, "feedback-architect", created.id);
    return created;
  });
  await deliver(`feedback-architect-${fb.id}`);
  return fb;
}

registerMail("feedback-architect", async (id) => {
  const fb = await db.quoteFeedback.findUnique({
    where: { id },
    include: {
      quote: {
        select: {
          id: true,
          number: true,
          title: true,
          owner: { select: { email: true, role: true } },
        },
      },
    },
  });
  if (!fb) return null;
  const rev = await db.revision.findUnique({
    where: { id: fb.revisionId },
    select: { state: true },
  });
  const changes = rev
    ? choiceChanges(
        quoteSchema.parse(JSON.parse(rev.state)),
        JSON.parse(fb.choices),
      )
    : [];
  const q = fb.quote;
  // Constat 87 : jamais un compte retiré, relu au moment de l'envoi.
  const to = (await quoteRecipient(q.id)).email;
  const mail = renderMail({
    preheader: changes.length
      ? `${fb.name} propose ${changes.length} changement${changes.length > 1 ? "s" : ""} et vous laisse un message.`
      : `${fb.name} vous laisse un message sur « ${q.title} ».`,
    meta: [q.number],
    title: `${fb.name} demande une révision.`,
    lead: fb.message
      ? `Pas encore d'acceptation pour « ${q.title} » : votre client vous laisse ce message.`
      : `Pas encore d'acceptation pour « ${q.title} » : votre client propose ces changements.`,
    blocks: [
      ...(fb.message ? [{ kind: "quote" as const, text: fb.message }] : []),
      changes.length
        ? { kind: "list", items: changes }
        : { kind: "text", text: "Il garde la composition proposée." },
      ...(fb.gross
        ? [
            {
              kind: "rows" as const,
              rows: [
                {
                  label: "Total selon ses choix",
                  value: `${money(fb.gross)} TVAC`,
                  strong: true,
                },
              ],
            },
          ]
        : []),
      {
        kind: "button",
        label: "Préparer la nouvelle version",
        href: `${appUrl()}/app/quotes/${q.id}`,
      },
      {
        kind: "note",
        text: "Ouvrez le devis pour reprendre ses choix, puis partagez la nouvelle version. Rien n'est accepté ni facturé.",
      },
    ],
  });
  return {
    to: [to],
    subject: `Révision demandée · ${q.number || `devis n° ${q.id}`}`,
    ...mail,
  };
});

/** Dernier retour envoyé depuis ce lien, pour la page client. */
export async function feedbackForShare(shareId: number) {
  const fb = await db.quoteFeedback.findFirst({
    where: { shareId },
    orderBy: { createdAt: "desc" },
    select: { name: true, createdAt: true },
  });
  return fb ? { name: fb.name, at: fb.createdAt.toISOString() } : null;
}

/** Retours du client, du plus récent au plus ancien, pour l'écran du devis. */
export async function quoteFeedbacks(quoteId: number) {
  const list = await db.quoteFeedback.findMany({
    where: { quoteId },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  if (!list.length) return [];
  const revs = await db.revision.findMany({
    where: { id: { in: [...new Set(list.map((f) => f.revisionId))] } },
    select: { id: true, state: true, publishedNumber: true },
  });
  const latest = await db.revision.findFirst({
    where: { quoteId, publishedNumber: { not: null } },
    orderBy: { version: "desc" },
    select: { id: true },
  });
  return list.map((f) => {
    const rev = revs.find((r) => r.id === f.revisionId);
    let changes: string[] = [];
    try {
      if (rev)
        changes = choiceChanges(
          quoteSchema.parse(JSON.parse(rev.state)),
          JSON.parse(f.choices) as Choices,
        );
    } catch {
      changes = [];
    }
    return {
      id: f.id,
      name: f.name,
      message: f.message,
      gross: f.gross,
      createdAt: f.createdAt.toISOString(),
      revision: rev?.publishedNumber ?? null,
      changes,
      /** Sur la dernière révision envoyée : pas encore de nouvelle version. */
      current: rev?.id === latest?.id,
    };
  });
}
export type QuoteFeedbackView = Awaited<
  ReturnType<typeof quoteFeedbacks>
>[number];

/** L'architecte reprend les choix du client dans le devis en cours. */
export async function applyFeedback(
  shop: string,
  quoteId: number,
  version: number,
  feedbackId: number,
) {
  const fb = await db.quoteFeedback.findFirst({
    where: { id: feedbackId, quoteId, quote: { shop } },
  });
  if (!fb) throw Error("Retour introuvable.");
  const q = await db.quote.findFirstOrThrow({
    where: { id: quoteId, shop },
    select: { state: true },
  });
  const next = selectChoices(
    quoteSchema.parse(JSON.parse(q.state)),
    JSON.parse(fb.choices) as Choices,
  );
  return saveQuote(shop, quoteId, version, next);
}
