import db from "../db.server";
import { quoteSchema } from "../domain/quote";
import { formatLongDate, formatMoney, formatStamp, translate } from "../i18n/core";
import type { Seller } from "../domain/seller";
import type { Mail } from "./mail.server";
import { renderMail, senderOf } from "./mail-layout.server";
import { clientSignedPdf } from "./share.server";
import { registerMail } from "./outbox.server";
import { transferFor, transferQrPng } from "./payment-transfer.server";
import { formatIban } from "../domain/firm-legal";

export type ClientEvent = "client-accepted" | "client-signed" | "client-reopened";

async function noticeMail(decisionId: number, kind: ClientEvent): Promise<Mail | null> {
  const d = await db.quoteDecision.findUnique({
    where: { id: decisionId },
    include: {
      quote: { select: { id: true, number: true, createdAt: true } },
      revision: {
        select: { id: true, pdf: true, pdfPath: true, publishedNumber: true, state: true, documentMeta: true },
      },
    },
  });
  if (!d || d.direct) return null;
  const parsed = quoteSchema.safeParse(JSON.parse(d.revision.state));
  if (!parsed.success || !parsed.data.email.trim()) return null;
  const seller: Seller | null = d.revision.documentMeta ? JSON.parse(d.revision.documentMeta) : null;
  if (kind === "client-signed" && !d.architectSignedAt) return null;
  if (kind === "client-reopened" && !d.reopenedAt) return null;
  const transfer = transferFor(d, parsed.data, seller);
  const qr = kind === "client-signed" && transfer ? await transferQrPng(transfer) : null;
  const pdf = kind !== "client-reopened" ? await clientSignedPdf(d.quote, d.revision) : null;
  return clientNotice(kind, d, parsed.data, seller, transfer, pdf, qr);
}

/** La simulation et l’envoi partagent le rendu, sans créer de décision pour un essai. */
export function clientNotice(
  kind: ClientEvent,
  d: {
    quote: { number: string | null };
    revision: { publishedNumber: number | null };
    clientFirstName: string; clientLastName: string; gross: number;
    acceptedAt: Date; architectSignedAt: Date | null; reopenedAt: Date | null;
  },
  state: Pick<import("../domain/quote").QuoteState, "language" | "email" | "project" | "vatFranchise">,
  seller: Seller | null,
  transfer: ReturnType<typeof transferFor> = null,
  pdf: Awaited<ReturnType<typeof clientSignedPdf>> = null,
  qr: Buffer | null = null,
): Mail | null {
  const { language: lang, email, project } = state;
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const money = (c: number) => formatMoney(lang, c);
  const rows = [
    ...(project ? [{ label: t("Projet"), value: project }] : []),
    ...(d.revision.publishedNumber ? [{ label: t("Version"), value: `R${d.revision.publishedNumber}` }] : []),
    // Le reçu dit qui a donné l'accord et quand.
    { label: t("Accord donné par"), value: `${d.clientFirstName} ${d.clientLastName}`.trim() },
    { label: t("Accord enregistré le"), value: t("{date} (heure de Bruxelles)", { date: formatStamp(lang, d.acceptedAt) }) },
    { label: t("Total"), value: `${money(d.gross)}${state.vatFranchise ? "" : ` ${t("TVAC")}`}`, strong: true },
  ];
  // Constat 3 (audit du 15/12/2026) : une seule communication structurée,
  // née avec l'accord, reprise par la page, le PDF, le QR et ces deux e-mails.
  const payRows = transfer
    ? [
        { label: t("Montant à virer"), value: `${money(transfer.amount)} (${transfer.label.toLowerCase()})`, strong: true },
        { label: t("Bénéficiaire"), value: transfer.name },
        { label: t("IBAN"), value: formatIban(transfer.iban) },
        ...(transfer.bic ? [{ label: t("BIC"), value: transfer.bic }] : []),
        { label: t("Communication"), value: transfer.reference },
      ]
    : [];
  const base: Pick<Mail, "to" | "replyTo" | "fromName"> = { to: [email.trim()] };
  if (seller?.email) base.replyTo = seller.email;
  // Au nom du bureau, pas de « Mikado Pro » (audit du 12/12/2026).
  if (seller?.kind === "firm") base.fromName = seller.name;
  const common = { sender: senderOf(seller), lang, meta: [d.quote.number] };
  const subject = (s: string) => `${s}${d.quote.number ? ` · ${d.quote.number}` : ""}`;
  if (kind === "client-accepted") {
    const signed: Pick<Mail, "attachments"> = {};
    if (pdf) signed.attachments = [{ filename: pdf.name, content: pdf.bytes }];
    return {
      ...base,
      subject: subject(t("Votre accord est enregistré")),
      ...signed,
      ...renderMail({
        ...common,
        preheader: t("Prochaine étape : la confirmation de la commande."),
        title: t("Votre accord est enregistré."),
        lead: pdf ? t("L’exemplaire signé est joint en PDF.") : undefined,
        blocks: [
          { kind: "rows", rows },
          ...(transfer
            ? [
                { kind: "text" as const, text: t("Acompte à virer dès que la commande est confirmée :") },
                { kind: "rows" as const, rows: payRows },
              ]
            : []),
          { kind: "note", text: t("Prochaine étape : la confirmation de la commande, puis un e-mail.") },
        ],
      }),
    };
  }
  if (kind === "client-signed") {
    if (!d.architectSignedAt) return null;
    // Virement de l'acompte (Cyril, 14/12/2026) : IBAN du bureau,
    // communication structurée et QR code joint, lu par l'app bancaire.
    const signedOn = t("Contresignée le {date}.", { date: formatLongDate(lang, d.architectSignedAt) });
    return {
      ...base,
      subject: subject(t("Commande confirmée")),
      attachments: [
        ...(qr ? [{ filename: "virement-qr.png", content: qr }] : []),
        ...(pdf ? [{ filename: pdf.name, content: pdf.bytes }] : []),
      ],
      ...renderMail({
        ...common,
        preheader: signedOn,
        title: t("Votre commande est confirmée."),
        lead: signedOn,
        blocks: [
          { kind: "rows", rows },
          ...(transfer
            ? [
                { kind: "text" as const, text: t("Virez l'acompte pour lancer la commande :") },
                { kind: "rows" as const, rows: payRows },
                { kind: "note" as const, text: t("Le QR code joint préremplit le virement.") },
              ]
            : []),
        ],
      }),
    };
  }
  if (!d.reopenedAt) return null;
  // L'accord est annulé : plus un mot sur le paiement.
  return {
    ...base,
    subject: subject(t("Proposition rouverte")),
    ...renderMail({
      ...common,
      preheader: t("Une nouvelle version vous sera envoyée."),
      title: t("La proposition est rouverte."),
      lead: t("Une nouvelle version vous sera envoyée. L’ancien lien ne permet plus de signer."),
      blocks: (project ? [{ kind: "rows" as const, rows: [{ label: t("Projet"), value: project }] }] : []),
    }),
  };
}

export function registerClientNotices() {
  for (const kind of ["client-accepted", "client-signed", "client-reopened"] as const)
    registerMail(kind, (decisionId) => noticeMail(decisionId, kind));
}
