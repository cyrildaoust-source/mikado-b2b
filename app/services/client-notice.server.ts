import db from "../db.server";
import { paymentSchedule, quoteSchema } from "../domain/quote";
import { formatMoney, formatStamp, translate, type Lang } from "../i18n/core";
import type { Seller } from "../domain/seller";
import type { Mail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { clientSignedPdf } from "./share.server";
import { registerMail } from "./outbox.server";
import { transferFor, transferQrPng } from "./payment-transfer.server";
import { formatIban } from "../domain/firm-legal";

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
  // Dans la langue du client (13/12/2026).
  const lang: Lang = parsed.success ? parsed.data.language : "fr";
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const when = (x: Date) => formatStamp(lang, x);
  const money = (c: number) => formatMoney(lang, c);
  const from = seller?.name || "Mikado Deco";
  const project = parsed.success ? parsed.data.project : "";
  const ref = `${d.quote.number || ""}${d.revision.publishedNumber ? ` · ${t("révision R{v}", { v: d.revision.publishedNumber })}` : ""}`.replace(/^ · /, "");
  const who = `${d.clientFirstName} ${d.clientLastName}`;
  const rows = [
    { label: t("Proposition de"), value: from },
    { label: t("Projet"), value: project },
    ...(ref ? [{ label: t("Référence"), value: ref }] : []),
    { label: t("Accord donné par"), value: who },
    { label: t("Accord enregistré le"), value: t("{date} (heure de Bruxelles)", { date: when(d.acceptedAt) }) },
    { label: t("Total"), value: `${money(d.gross)}${parsed.success && parsed.data.vatFranchise ? "" : ` ${t("TVAC")}`}`, strong: true },
  ];
  // Audit architecte du 12/12/2026 : le client sait combien verser et où.
  const first = parsed.success ? (paymentSchedule(parsed.data, d.gross)[0] ?? null) : null;
  const iban = seller?.legal
    ?.map((l) => l.match(/^IBAN ([A-Z0-9 ]+?)(?: · BIC .*)?$/)?.[1])
    .find(Boolean);
  if (first) {
    rows.push({ label: first.label, value: money(first.amount), strong: false });
    if (iban)
      rows.push({
        label: t("Compte"),
        value: d.quote.number
          ? t("{iban} ({from}), référence {ref}", { iban, from, ref: d.quote.number })
          : `${iban} (${from})`,
        strong: false,
      });
  }
  const base: Pick<Mail, "to" | "replyTo" | "fromName"> = { to: [to] };
  if (seller?.email) base.replyTo = seller.email;
  // Au nom du bureau, pas de « Mikado Pro » (audit du 12/12/2026).
  if (seller?.kind === "firm") base.fromName = seller.name;
  const sender = seller?.kind === "firm" ? { sender: { name: seller.name, email: seller.email } } : {};
  if (kind === "client-accepted") {
    const pdf = await clientSignedPdf(d.quote, d.revision);
    const signed: Pick<Mail, "attachments"> = {};
    if (pdf) signed.attachments = [{ filename: pdf.name, content: pdf.bytes }];
    return {
      ...base,
      subject: `${t("Votre accord est enregistré")}${d.quote.number ? ` · ${d.quote.number}` : ""}`,
      ...signed,
      ...renderMail({
        ...sender,
        lang,
        preheader: t("Accord enregistré le {date}. {from} doit encore confirmer la commande.", {
          date: when(d.acceptedAt),
          from,
        }),
        meta: [d.quote.number],
        title: t("Votre accord est enregistré."),
        lead: pdf
          ? `${t("Voici le reçu de votre accord.")} ${t("L’exemplaire signé est joint en PDF : gardez-le.")}`
          : t("Voici le reçu de votre accord."),
        blocks: [
          { kind: "rows", rows },
          {
            kind: "note",
            text: t(
              "Prochaine étape : {from} confirme la commande. Vous recevrez un message à ce moment-là. Pour toute question, répondez à cet e-mail.",
              { from },
            ),
          },
        ],
      }),
    };
  }
  if (kind === "client-signed") {
    if (!d.architectSignedAt) return null;
    // Virement de l'acompte (Cyril, 14/12/2026) : IBAN du bureau,
    // communication structurée et QR code joint, lu par l'app bancaire.
    const transfer = parsed.success ? transferFor(d, parsed.data, seller) : null;
    const qr = transfer ? await transferQrPng(transfer) : null;
    const pdf = await clientSignedPdf(d.quote, d.revision);
    const payRows = transfer
      ? [
          { label: t("Montant à virer"), value: `${money(transfer.amount)} (${transfer.label.toLowerCase()})`, strong: true },
          { label: t("Bénéficiaire"), value: transfer.name },
          { label: t("IBAN"), value: formatIban(transfer.iban) },
          ...(transfer.bic ? [{ label: t("BIC"), value: transfer.bic }] : []),
          { label: t("Communication"), value: transfer.reference },
        ]
      : [];
    return {
      ...base,
      subject: `${t("Commande confirmée")}${d.quote.number ? ` · ${d.quote.number}` : ""}`,
      attachments: [
        ...(qr ? [{ filename: "virement-qr.png", content: qr }] : []),
        ...(pdf ? [{ filename: pdf.name, content: pdf.bytes }] : []),
      ],
      ...renderMail({
        ...sender,
        lang,
        preheader: t("{from} a confirmé votre commande le {date}.", { from, date: when(d.architectSignedAt) }),
        meta: [d.quote.number],
        title: t("Votre commande est confirmée."),
        lead: t("{from} a confirmé le {date} la commande que vous avez acceptée.", {
          from,
          date: when(d.architectSignedAt),
        }),
        blocks: [
          { kind: "rows", rows: rows.filter((r) => !transfer || (r.label !== t("Compte") && r.label !== transfer.label)) },
          ...(transfer
            ? [
                { kind: "text" as const, text: t("Pour lancer la commande, virez l'acompte sur le compte de {from} :", { from }) },
                { kind: "rows" as const, rows: payRows },
                {
                  kind: "note" as const,
                  text: t("Le QR code joint préremplit le virement : scannez-le avec votre application bancaire. Gardez bien la communication, elle relie votre paiement à la commande."),
                },
              ]
            : []),
        ],
      }),
    };
  }
  if (!d.reopenedAt) return null;
  return {
    ...base,
    subject: `${t("Proposition rouverte")}${d.quote.number ? ` · ${d.quote.number}` : ""}`,
    ...renderMail({
      ...sender,
      lang,
      preheader: t("{from} a rouvert la proposition pour la réviser.", { from }),
      meta: [d.quote.number],
      title: t("La proposition est rouverte."),
      lead: t(
        "{from} a rouvert le {date} la proposition que vous aviez acceptée, pour la réviser. Une nouvelle version vous sera proposée ; l’ancien lien ne permet plus d’accepter.",
        { from, date: when(d.reopenedAt) },
      ),
      blocks: [{ kind: "rows", rows }],
    }),
  };
}

for (const kind of ["client-accepted", "client-signed", "client-reopened"] as const)
  registerMail(kind, (decisionId) => noticeMail(decisionId, kind));
