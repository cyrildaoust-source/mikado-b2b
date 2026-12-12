import db from "../db.server";
import { money, paymentSchedule, quoteSchema } from "../domain/quote";
import type { Seller } from "../domain/seller";
import type { Mail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { clientSignedPdf } from "./share.server";
import { registerMail } from "./outbox.server";

/**
 * Constat 35 : reçu durable au client après son accord, puis à la confirmation
 * de la commande ou à la réouverture du devis. Chaque message passe par la file
 * d'envoi (outbox.server.ts) : inscrit avec l'événement, repris s'il échoue,
 * jamais en double. Seuls les événements survenus après la mise en service
 * créent une ligne : aucun client existant ne reçoit de message rétroactif.
 * Sans adresse e-mail du client sur le devis, rien ne part : la page du lien
 * reste le reçu (PDF signé à télécharger).
 */
export type ClientEvent = "client-accepted" | "client-signed" | "client-reopened";


const when = (d: Date) =>
  d.toLocaleString("fr-BE", { timeZone: "Europe/Brussels", dateStyle: "long", timeStyle: "short" });

async function noticeMail(decisionId: number, kind: ClientEvent): Promise<Mail | null> {
  const d = await db.quoteDecision.findUnique({
    where: { id: decisionId },
    include: {
      quote: { select: { id: true, number: true, createdAt: true } },
      revision: {
        select: { id: true, pdf: true, publishedNumber: true, state: true, documentMeta: true },
      },
    },
  });
  if (!d || d.direct) return null;
  const parsed = quoteSchema.safeParse(JSON.parse(d.revision.state));
  const to = parsed.success ? parsed.data.email.trim() : "";
  if (!to) return null;
  const seller: Seller | null = d.revision.documentMeta ? JSON.parse(d.revision.documentMeta) : null;
  const from = seller?.name || "Mikado Deco";
  const project = parsed.success ? parsed.data.project : "";
  const ref = `${d.quote.number || ""}${d.revision.publishedNumber ? ` · révision R${d.revision.publishedNumber}` : ""}`.replace(/^ · /, "");
  const who = `${d.clientFirstName} ${d.clientLastName}`;
  const rows = [
    { label: "Proposition de", value: from },
    { label: "Projet", value: project },
    ...(ref ? [{ label: "Référence", value: ref }] : []),
    { label: "Accord donné par", value: who },
    { label: "Accord enregistré le", value: `${when(d.acceptedAt)} (heure de Bruxelles)` },
    { label: "Total", value: `${money(d.gross)}${parsed.success && parsed.data.vatFranchise ? "" : " TVAC"}`, strong: true },
  ];
  // Audit architecte du 12/12/2026 : le client sait combien verser et où.
  const first = parsed.success ? (paymentSchedule(parsed.data, d.gross)[0] ?? null) : null;
  const iban = seller?.legal
    ?.map((l) => l.match(/^IBAN ([A-Z0-9 ]+?)(?: · BIC .*)?$/)?.[1])
    .find(Boolean);
  if (first) {
    rows.push({ label: first.label, value: money(first.amount), strong: false });
    if (iban) rows.push({ label: "Compte", value: `${iban} (${from}), référence ${d.quote.number || ""}`.replace(/, référence $/, ""), strong: false });
  }
  const base = {
    to: [to],
    ...(seller?.email ? { replyTo: seller.email } : {}),
    // Au nom du bureau, pas de « Mikado Pro » (audit du 12/12/2026).
    ...(seller?.kind === "firm" ? { fromName: seller.name } : {}),
  };
  const sender = seller?.kind === "firm" ? { sender: { name: seller.name, email: seller.email } } : {};
  if (kind === "client-accepted") {
    const pdf = await clientSignedPdf(d.quote, d.revision);
    return {
      ...base,
      subject: `Votre accord est enregistré${d.quote.number ? ` · ${d.quote.number}` : ""}`,
      ...(pdf ? { attachments: [{ filename: pdf.name, content: pdf.bytes }] } : {}),
      ...renderMail({
        ...sender,
        preheader: `Accord enregistré le ${when(d.acceptedAt)}. ${from} doit encore confirmer la commande.`,
        meta: [d.quote.number],
        title: "Votre accord est enregistré.",
        lead: `Voici le reçu de votre accord.${pdf ? " L’exemplaire signé est joint en PDF : gardez-le." : ""}`,
        blocks: [
          { kind: "rows", rows },
          {
            kind: "note",
            text: `Prochaine étape : ${from} confirme la commande. Vous recevrez un message à ce moment-là. Pour toute question, répondez à cet e-mail.`,
          },
        ],
      }),
    };
  }
  if (kind === "client-signed") {
    if (!d.architectSignedAt) return null;
    return {
      ...base,
      subject: `Commande confirmée${d.quote.number ? ` · ${d.quote.number}` : ""}`,
      ...renderMail({
        ...sender,
        preheader: `${from} a confirmé votre commande le ${when(d.architectSignedAt)}.`,
        meta: [d.quote.number],
        title: "Votre commande est confirmée.",
        lead: `${from} a confirmé le ${when(d.architectSignedAt)} la commande que vous avez acceptée.`,
        blocks: [{ kind: "rows", rows }],
      }),
    };
  }
  if (!d.reopenedAt) return null;
  return {
    ...base,
    subject: `Proposition rouverte${d.quote.number ? ` · ${d.quote.number}` : ""}`,
    ...renderMail({
        ...sender,
      preheader: `${from} a rouvert la proposition pour la réviser.`,
      meta: [d.quote.number],
      title: "La proposition est rouverte.",
      lead: `${from} a rouvert le ${when(d.reopenedAt)} la proposition que vous aviez acceptée, pour la réviser. Une nouvelle version vous sera proposée ; l’ancien lien ne permet plus d’accepter.`,
      blocks: [{ kind: "rows", rows }],
    }),
  };
}

for (const kind of ["client-accepted", "client-signed", "client-reopened"] as const)
  registerMail(kind, (decisionId) => noticeMail(decisionId, kind));
