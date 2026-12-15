import { formatMoney, translator } from "../i18n/core";
import { z } from "zod";
import { quoteRecipient } from "./recipient.server";
import db from "../db.server";
import { fiscalTotals, quoteSchema } from "../domain/quote";
import {
  applyChoices,
  choiceChanges,
  hasChoices,
  type Choices,
} from "../domain/proposal";
import { resolveShare } from "./share.server";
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
      "Lien périmé : demandez une nouvelle proposition.",
    );
  if (share.quoteStatus !== "draft")
    throw Error("Cette proposition a déjà été acceptée.");
  const input = feedbackSchema.parse(withFullName(raw));
  const sent = await db.quoteFeedback.count({
    where: { shareId: share.shareId },
  });
  if (sent >= FEEDBACK_LIMIT)
    throw Error(
      "Messages reçus. La nouvelle proposition suit.",
    );
  if (!input.message && !choiceChanges(share.state, input.choices).length)
    throw Error(
      "Changez un choix ou écrivez un mot.",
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
  const revState = rev ? quoteSchema.parse(JSON.parse(rev.state)) : null;
  const choosable = revState ? hasChoices(revState) : false;
  const changes = revState
    ? choiceChanges(
        revState,
        JSON.parse(fb.choices),
      )
    : [];
  const q = fb.quote;
  // Constat 87 : jamais un compte retiré, relu au moment de l'envoi.
  const recipient = await quoteRecipient(q.id);
  const to = recipient.email;
  // Dans la langue de l'architecte (13/12/2026).
  const t = translator(recipient.lang);
  // Un message sans changement est une question, pas une révision (audit du 15/12/2026).
  const question = !changes.length;
  const mail = renderMail({
    lang: t.lang,
    preheader: changes.length > 1
      ? t("{name} propose {n} changements.", { name: fb.name, n: changes.length })
      : changes.length
        ? t("{name} propose 1 changement.", { name: fb.name })
        : t("Sur « {title} ».", { title: q.title }),
    meta: [q.number],
    title: question
      ? t("{name} vous pose une question.", { name: fb.name })
      : t("{name} demande des changements.", { name: fb.name }),
    lead: t("Sur « {title} » :", { title: q.title }),
    blocks: [
      ...(fb.message ? [{ kind: "quote" as const, text: fb.message }] : []),
      ...(changes.length
        ? [{ kind: "list" as const, items: changes }]
        : choosable && !fb.message
          ? [{ kind: "text" as const, text: t("Il garde la composition proposée.") }]
          : []),
      ...(fb.gross && !question
        ? [
            {
              kind: "rows" as const,
              rows: [
                {
                  label: t("Total selon ses choix"),
                  value: t("{montant} TVAC", { montant: formatMoney(t.lang, fb.gross) }),
                  strong: true,
                },
              ],
            },
          ]
        : []),
      {
        kind: "button",
        label: question ? t("Ouvrir le devis") : t("Préparer la nouvelle version"),
        href: `${appUrl()}/app/quotes/${q.id}`,
      },
      ...(revState?.email.trim() ? [{ kind: "note" as const, text: t("Répondez à cet e-mail : la réponse part au client.") }] : []),
    ],
  });
  const ref = q.number || t("devis n° {id}", { id: q.id });
  return {
    to: [to],
    // La réponse de l'architecte va au client, pas à noreply.
    ...(revState?.email.trim() ? { replyTo: revState.email.trim() } : {}),
    subject: question ? t("Question du client · {ref}", { ref }) : t("Changements demandés · {ref}", { ref }),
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
    let choosable = false;
    try {
      if (rev) {
        const st = quoteSchema.parse(JSON.parse(rev.state));
        choosable = hasChoices(st);
        changes = choiceChanges(st, JSON.parse(f.choices) as Choices);
      }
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
      /** Le client avait des choix : sans changement, il garde la composition. */
      choosable,
      /** Sur la dernière révision envoyée : pas encore de nouvelle version. */
      current: rev?.id === latest?.id,
      /** Choix du client, repris dans le brouillon depuis l'écran du devis. */
      choices: readChoices(f.choices),
      applied: f.appliedAt !== null,
    };
  });
}
export type QuoteFeedbackView = Awaited<
  ReturnType<typeof quoteFeedbacks>
>[number];

function readChoices(raw: string): Choices {
  try {
    const c = JSON.parse(raw) as Partial<Choices>;
    return { groups: c.groups ?? {}, options: c.options ?? {} };
  } catch {
    return { groups: {}, options: {} };
  }
}

/**
 * Constat 32 : les choix se reprennent dans le brouillon, à l'écran, comparés
 * au brouillon actuel ; le serveur garde seulement la trace « repris », que
 * « Annuler » retire.
 */
export async function markFeedbackApplied(
  shop: string,
  quoteId: number,
  feedbackId: number,
  applied: boolean,
) {
  const fb = await db.quoteFeedback.findFirst({
    where: { id: feedbackId, quoteId, quote: { shop } },
    select: { id: true },
  });
  if (!fb) throw Error("Retour introuvable.");
  await db.quoteFeedback.update({
    where: { id: fb.id },
    data: { appliedAt: applied ? new Date() : null },
  });
}
