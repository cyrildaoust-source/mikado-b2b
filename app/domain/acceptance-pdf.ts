import type { Seller } from "./seller";
import type { PDFDocument, PDFFont, PDFPage } from "pdf-lib";

// pdf-lib n'est chargé qu'au premier PDF signé (14/12/2026) : chargé avec le
// serveur, il allongeait chaque démarrage à froid pour une page rarement servie.
let pdfLib: typeof import("pdf-lib") | null = null;
const loadPdfLib = async () => (pdfLib ??= await import("pdf-lib"));
import { lineTotal, type QuoteState } from "./quote";
import { applyChoices, type Choices } from "./proposal";
import { SALES_TERMS_URL } from "./legal";
import { readBillingFields } from "./billing";
import { maskEmail } from "./acceptance-confirm";
import { formatMoney, formatStamp, translate, type Lang } from "../i18n/core";
import { jeton, type NomJeton } from "../design/jetons";

/** Couleur pdf-lib tirée d'un jeton du design system (#rrggbb). */
function teinte<T>(rgb: (r: number, g: number, b: number) => T, nom: NomJeton): T {
  const h = jeton(nom).replace("#", "");
  return rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
}

/**
 * PDF signé : le PDF figé de la révision, suivi d'une page « Acceptation du
 * devis » qui garde la trace de l'accord du client (nom, heure, cases cochées,
 * montants). Le PDF de la révision n'est pas modifié ; la page est ajoutée à
 * chaque téléchargement, à partir de la décision enregistrée.
 */
/**
 * Textes juridiques validés par Cyril le 12/12/2026 : conditions du bureau
 * pour son client, rétractation d'un particulier. Une acceptation plus
 * ancienne garde les textes que le client a cochés.
 */
export const LEGAL_TEXTS_SINCE = new Date("2026-12-12T21:00:00Z");

export function acceptanceTexts(
  r: Pick<AcceptanceRecord, "acceptedAt" | "seller" | "consumer" | "lang">,
) {
  // Les cases telles que le client les a lues : dans la langue de sa page.
  const t = (src: string, v?: Record<string, string>) => translate(r.lang ?? "fr", src, v);
  const old = {
    terms: t("J'accepte les conditions générales de vente de Mikado Deco."),
    firm: t("Je confirme que ma commande est ferme et ne peut être ni annulée ni modifiée."),
    note: "",
    link: t("Conditions générales de vente : {url}", { url: SALES_TERMS_URL }),
  };
  if (r.acceptedAt < LEGAL_TEXTS_SINCE) return old;
  const firm = r.seller?.kind === "firm";
  const name = r.seller?.name || "Mikado Deco";
  return {
    terms: !firm
      ? old.terms
      : r.seller?.termsUrl
        ? t("J'accepte les conditions de vente de {from}.", { from: name })
        : t("J'accepte les conditions de vente de {from} indiquées dans cette proposition.", { from: name }),
    firm: r.consumer
      ? t("Je confirme ma commande. Je sais que les articles fabriqués à ma demande (sur mesure, tissu ou finition choisis) ne peuvent être ni annulés ni repris.")
      : old.firm,
    note: r.consumer
      ? t("Pour les autres articles, droit de rétractation de 14 jours après la livraison, par écrit à {from}.", { from: name })
      : "",
    link: !firm
      ? old.link
      : r.seller?.termsUrl
        ? t("Conditions de vente : {url}", { url: r.seller.termsUrl })
        : t("Conditions de vente : celles indiquées dans la proposition."),
  };
}

export type AcceptanceRecord = {
  number: string;
  version: number;
  clientFirstName: string;
  clientLastName: string;
  acceptedAt: Date;
  acceptedIp: string;
  termsAccepted: boolean;
  firmOrder: boolean;
  /** Émetteur figé de la révision : ses conditions de vente sont celles acceptées. */
  seller?: Seller | null;
  /** Client particulier (sans numéro de TVA) : texte de rétractation. */
  consumer?: boolean;
  remark: string;
  net: number;
  tax: number;
  gross: number;
  architectName: string | null;
  architectSignedAt: Date | null;
  /** Commande directe de l'architecte, sans signature du client (03/12/2026). */
  direct?: boolean;
  /** Montant facturé par Mikado Deco, figé à la commande (JSON). */
  billing?: string | null;
  /** Sélection acceptée, calculée depuis les choix figés (constat 31). */
  lines?: AcceptedLine[];
  /** Date d'émission de la proposition initiale, annexée après le bon. */
  issuedAt?: Date | null;
  /** Copie diffusée par le lien : sans IP (constat 24). */
  shared?: boolean;
  /** Langue du client (13/12/2026) : celle de sa page d'acceptation. */
  lang?: Lang;
  /** Adresse de livraison, celle du devis ou celle saisie avec l'accord (lignes). */
  delivery?: string[];
  /** Virement de l'acompte, avec la communication structurée de l'accord (constat 3). */
  payment?: { label: string; amount: number; name: string; iban: string; reference: string } | null;
  /** Journal de signature : demande du code, adresse qui l'a reçu. */
  requestedAt?: Date | null;
  confirmedEmail?: string | null;
};

/** Montants au prix pro d'une commande directe, s'ils sont lisibles. */
function proAmounts(raw: string | null | undefined) {
  const b = readBillingFields(raw);
  return b && b.net !== undefined && b.tax !== undefined && b.gross !== undefined
    ? { net: b.net, tax: b.tax, gross: b.gross }
    : null;
}


/** Les polices standard du PDF ne savent écrire que le jeu WinAnsi. */
function encodable(font: PDFFont, text: string) {
  let out = "";
  for (const ch of text.replace(/[   ]/g, " ")) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

function wrap(font: PDFFont, size: number, text: string, width: number) {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export async function withAcceptance(bytes: Uint8Array, r: AcceptanceRecord) {
  // Commande directe : l'architecte, en français. Accord du client : sa langue.
  const lang: Lang = r.direct ? "fr" : (r.lang ?? "fr");
  const tr = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const when = (d: Date) => formatStamp(lang, d);
  const money = (c: number) => formatMoney(lang, c);
  const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
  const pdf = await PDFDocument.load(bytes);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const script = await pdf.embedFont(StandardFonts.TimesRomanBoldItalic);
  const annexPages = pdf.getPageCount();
  // Constat 31 : le bon accepté vient en tête ; la proposition initiale suit,
  // en annexe datée. Les pages ajoutées sont ensuite déplacées devant.
  let page = pdf.addPage([595.28, 841.89]);
  const left = 56;
  const width = page.getWidth() - left * 2;
  let y = page.getHeight() - 70;
  const ink = teinte(rgb, "--couleur-1a1a1a");
  const muted = teinte(rgb, "--couleur-6b6b6b");
  const text = (
    value: string,
    opts: {
      font?: PDFFont;
      size?: number;
      color?: typeof ink;
      gap?: number;
    } = {},
  ) => {
    const font = opts.font ?? regular;
    const size = opts.size ?? 10.5;
    for (const line of wrap(font, size, encodable(font, value), width)) {
      page.drawText(line, { x: left, y, size, font, color: opts.color ?? ink });
      y -= size * 1.45;
    }
    y -= opts.gap ?? 0;
  };
  const row = (label: string, value: string) => {
    const l = encodable(regular, label);
    page.drawText(l, {
      x: left,
      y,
      size: 10.5,
      font: regular,
      color: muted,
    });
    // Une valeur trop longue passe sous son libellé, coupée à la largeur.
    const room = width - regular.widthOfTextAtSize(l, 10.5) - 16;
    const v = encodable(bold, value);
    const below = bold.widthOfTextAtSize(v, 10.5) > room;
    const lines = below ? wrap(bold, 10.5, v, width) : [v];
    if (below) y -= 15;
    for (const line of lines) {
      page.drawText(line, {
        x: left + width - bold.widthOfTextAtSize(line, 10.5),
        y,
        size: 10.5,
        font: bold,
        color: ink,
      });
      y -= below ? 15 : 18;
    }
    if (below) y -= 3;
  };
  const box = (label: string, checked: boolean) => {
    page.drawRectangle({
      x: left,
      y: y - 2,
      width: 10,
      height: 10,
      borderColor: ink,
      borderWidth: 0.8,
      color: checked ? ink : undefined,
    });
    if (checked) {
      const white = teinte(rgb, "--couleur-ffffff");
      page.drawLine({
        start: { x: left + 2.2, y: y + 3.2 },
        end: { x: left + 4.3, y: y + 1 },
        thickness: 1.4,
        color: white,
      });
      page.drawLine({
        start: { x: left + 4.3, y: y + 1 },
        end: { x: left + 8, y: y + 6.6 },
        thickness: 1.4,
        color: white,
      });
    }
    const lines = wrap(regular, 10.5, encodable(regular, label), width - 20);
    for (const line of lines) {
      page.drawText(line, {
        x: left + 18,
        y,
        size: 10.5,
        font: regular,
        color: ink,
      });
      y -= 15;
    }
    y -= 6;
  };

  const selection = (title: string) => {
    if (!r.lines?.length) return;
    text(title, { font: bold, size: 11, gap: 4 });
    ({ page, y } = drawAcceptedLines(pdf, page, y, r.lines, { regular, bold }, lang));
    y -= 8;
  };
  const annex = () =>
    text(
      r.issuedAt
        ? tr("Annexe : la proposition initiale R{v} émise le {date} suit, pour mémoire. Seule la sélection ci-dessus est acceptée.", { v: r.version, date: when(r.issuedAt) })
        : tr("Annexe : la proposition initiale R{v} suit, pour mémoire. Seule la sélection ci-dessus est acceptée.", { v: r.version }),
      { size: 9, color: muted, gap: 10 },
    );
  const finish = async () => {
    // Bon accepté en tête, proposition initiale ensuite.
    const added = pdf.getPages().slice(annexPages);
    for (let i = added.length - 1; i >= 0; i--) pdf.removePage(annexPages + i);
    added.forEach((p, i) => pdf.insertPage(i, p));
    return pdf.save();
  };

  if (r.direct) {
    text("Commande directe", { font: bold, size: 18, gap: 4 });
    text(`${r.number} · version R${r.version}`, { color: muted, gap: 18 });
    const by = `${r.clientFirstName} ${r.clientLastName}`.trim();
    text(
      `Commandé par ${by}, architecte, le ${when(r.acceptedAt)}, sans signature du client.`,
      { gap: 14 },
    );
    text("Cases cochées avant de commander", { font: bold, size: 11, gap: 4 });
    box("J'accepte les conditions générales de vente de Mikado Deco.", r.termsAccepted);
    box("Cette commande est ferme : elle ne peut être ni annulée ni modifiée.", r.firmOrder);
    text(`Conditions générales de vente : ${SALES_TERMS_URL}`, { size: 9, color: muted, gap: 16 });
    const pro = proAmounts(r.billing);
    text(pro ? "Montant facturé par Mikado Deco, au prix pro" : "Montants du devis", {
      font: bold,
      size: 11,
      gap: 4,
    });
    const m = pro ?? r;
    row("Total HTVA", money(m.net));
    row("TVA", money(m.tax));
    row("Total TVAC", money(m.gross));
    y -= 10;
    selection("Sélection commandée (prix public du devis, HTVA)");
    if (r.remark) {
      text("Remarque pour Mikado Pro", { font: bold, size: 11, gap: 2 });
      text(r.remark, { gap: 14 });
    }
    annex();
    y = Math.min(y, 90);
    text(`Heure de la commande : ${r.acceptedAt.toISOString()} (UTC)`, { size: 8.5, color: muted });
    if (r.acceptedIp && !r.shared) text(`Adresse IP : ${r.acceptedIp}`, { size: 8.5, color: muted });
    return finish();
  }

  text(tr("Acceptation du devis"), { font: bold, size: 18, gap: 4 });
  text(`${r.number} · ${tr("version R{v}", { v: r.version })}`, { color: muted, gap: 18 });

  const name = `${r.clientFirstName} ${r.clientLastName}`.trim();
  text(tr("Accepté en ligne par {name} le {date}.", { name, date: when(r.acceptedAt) }), { gap: 14 });

  // Constat 6 (audit du 15/12/2026) : l'adresse saisie avec l'accord figure
  // sur le bon, la proposition figée en annexe ne la connaît pas.
  if (r.delivery?.length) {
    text(tr("Adresse de livraison"), { font: bold, size: 11, gap: 2 });
    for (const l of r.delivery) text(l);
    y -= 14;
  }

  text(tr("Cases cochées par le client avant d'accepter"), {
    font: bold,
    size: 11,
    gap: 4,
  });
  const t = acceptanceTexts(r);
  box(t.terms, r.termsAccepted);
  box(t.firm, r.firmOrder);
  if (t.note) text(t.note, { size: 9, color: muted, gap: 4 });
  text(t.link, {
    size: 9,
    color: muted,
    gap: 16,
  });

  selection(tr("Sélection acceptée"));
  const room = (h: number) => {
    if (y - h >= 80) return;
    page = pdf.addPage([595.28, 841.89]);
    y = page.getHeight() - 70;
  };
  room(80);
  text(tr("Montants acceptés"), { font: bold, size: 11, gap: 4 });
  row(tr("Total HTVA"), money(r.net));
  row(tr("TVA"), money(r.tax));
  row(tr("Total TVAC"), money(r.gross));
  y -= 10;

  if (r.payment) {
    room(90);
    text(tr("Virement"), { font: bold, size: 11, gap: 4 });
    row(r.payment.label, money(r.payment.amount));
    row(tr("Bénéficiaire"), r.payment.name);
    row(tr("IBAN"), r.payment.iban);
    row(tr("Communication"), r.payment.reference);
    y -= 10;
  }

  if (r.remark) {
    room(40);
    text(tr("Remarque du client"), { font: bold, size: 11, gap: 2 });
    text(r.remark, { gap: 14 });
  }

  // Dernière page : les deux signatures côte à côte, puis le journal en annexe.
  page = pdf.addPage([595.28, 841.89]);
  y = page.getHeight() - 70;
  text(tr("Signatures"), { font: bold, size: 18, gap: 4 });
  text(`${r.number} · ${tr("version R{v}", { v: r.version })}`, { color: muted, gap: 18 });
  const from = r.seller?.name || "Mikado Deco";
  const signed = Boolean(r.architectName && r.architectSignedAt);
  const col = (width - 20) / 2;
  const acceptedAt: Date | null = r.acceptedAt;
  const cells = [
    {
      label: tr("Le client"),
      who: name,
      date: acceptedAt,
      mention: tr("Bon pour accord, signé en ligne par code envoyé par e-mail."),
    },
    {
      label: from,
      who: signed ? r.architectName! : "",
      date: signed ? r.architectSignedAt : null,
      mention: signed ? tr("Commande confirmée, contresignée en ligne.") : tr("En attente de contresignature"),
    },
  ];
  // Chaque texte est coupé à la largeur de sa colonne : rien ne sort de la page.
  const cellLines = (font: PDFFont, size: number, value: string) =>
    wrap(font, size, encodable(font, value), col - 24);
  const blocks = cells.map((c) => ({
    ...c,
    label: cellLines(bold, 10, c.label),
    mention: cellLines(regular, 8.5, c.mention),
  }));
  const h = Math.max(...blocks.map((b) => 26 + b.label.length * 13 + 52 + b.mention.length * 11 + 10));
  blocks.forEach((b, i) => {
    const x = left + i * (col + 20);
    let cy = y - 20;
    page.drawRectangle({ x, y: y - h, width: col, height: h, borderColor: teinte(rgb, "--couleur-d9d9d9"), borderWidth: 0.8 });
    for (const l of b.label) {
      page.drawText(l, { x: x + 12, y: cy, size: 10, font: bold, color: ink });
      cy -= 13;
    }
    cy -= 26;
    if (b.date) {
      let size = 20;
      const sig = encodable(script, b.who);
      while (size > 8 && script.widthOfTextAtSize(sig, size) > col - 24) size -= 1;
      page.drawText(sig, { x: x + 12, y: cy, size, font: script, color: teinte(rgb, "--couleur-142666") });
    }
    page.drawLine({ start: { x: x + 12, y: cy - 8 }, end: { x: x + col - 12, y: cy - 8 }, thickness: 0.6, color: muted });
    cy -= 22;
    const date = b.date ? when(b.date) : "";
    for (const l of [...(b.who ? cellLines(regular, 8.5, b.who) : []), ...(date ? [encodable(regular, date)] : [])]) {
      page.drawText(l, { x: x + 12, y: cy, size: 8.5, font: regular, color: ink });
      cy -= 11;
    }
    for (const l of b.mention) {
      page.drawText(l, { x: x + 12, y: cy, size: 8.5, font: regular, color: muted });
      cy -= 11;
    }
  });
  y -= h + 30;

  text(tr("Annexe : journal de signature"), { font: bold, size: 11, gap: 4 });
  // Constat 24 : la copie diffusée par le lien ne porte pas l'IP ; la preuve
  // technique reste en base, à l'accès de Mikado Deco et de l'architecte.
  const journal = [
    r.requestedAt ? tr("Code demandé : {iso} (UTC)", { iso: r.requestedAt.toISOString() }) : "",
    r.confirmedEmail ? tr("Code envoyé à : {email}", { email: r.shared ? maskEmail(r.confirmedEmail) : r.confirmedEmail }) : "",
    tr("Heure de l'accord : {iso} (UTC)", { iso: r.acceptedAt.toISOString() }),
    r.acceptedIp && !r.shared ? tr("Adresse IP : {ip}", { ip: r.acceptedIp }) : "",
    signed ? tr("Contresignature : {iso} (UTC)", { iso: r.architectSignedAt!.toISOString() }) : "",
  ].filter(Boolean);
  for (const l of journal) text(l, { size: 9, color: muted });
  y -= 10;
  annex();

  return finish();
}

/**
 * Lignes de la sélection acceptée (audit, constat 31), calculées depuis la
 * révision figée et les choix enregistrés : alternative retenue, options
 * cochées, prestations et livraison, avec SKU, quantité et TVA. C'est elle,
 * et non la composition initiale, qui fait le bon accepté.
 */
export type AcceptedLine = {
  section: string;
  name: string;
  sku: string;
  qty: number;
  net: number;
  vatRate: number | null;
  kind: "product" | "option" | "delivery";
};
export function acceptedLines(state: QuoteState, choices: Partial<Choices>): AcceptedLine[] {
  const s = applyChoices(state, choices);
  const product = s.groups.flatMap((g) => {
    const l = g.items.find((i) => i.id === g.selected);
    return l
      ? [{ section: g.section, name: l.name, sku: l.sku ?? "", qty: l.qty, net: lineTotal(l), vatRate: l.taxable ? l.vatRate : 0, kind: "product" as const }]
      : [];
  });
  const extras = s.extras
    .filter((e) => e.selected)
    .map((e) => ({
      section: e.deliveryFee ? "Livraison" : (s.groups.find((g) => g.id === e.parent)?.section ?? "Options"),
      name: e.name,
      sku: e.sku ?? "",
      qty: e.qty,
      net: lineTotal(e),
      vatRate: e.taxable ? e.vatRate : 0,
      kind: e.deliveryFee ? ("delivery" as const) : ("option" as const),
    }));
  return [...product, ...extras];
}

/** Dessine la sélection acceptée sur une ou plusieurs pages. */
export function drawAcceptedLines(
  pdf: PDFDocument,
  page: PDFPage,
  y: number,
  lines: AcceptedLine[],
  fonts: { regular: PDFFont; bold: PDFFont },
  lang: Lang = "fr",
) {
  const tr = (src: string) => translate(lang, src);
  const money = (c: number) => formatMoney(lang, c);
  const left = 56;
  const right = page.getWidth() - 56;
  if (!pdfLib) throw Error("pdf-lib non chargé");
  const { rgb } = pdfLib;
  const ink = teinte(rgb, "--couleur-1a1a1a");
  const muted = teinte(rgb, "--couleur-6b6b6b");
  let p = page;
  const head = () => {
    for (const [label, x, align] of [[tr("Article"), left, "l"], [tr("Qté"), right - 150, "r"], [tr("TVA"), right - 90, "r"], [tr("HTVA"), right, "r"]] as const) {
      const w = fonts.bold.widthOfTextAtSize(label, 9);
      p.drawText(label, { x: align === "r" ? x - w : x, y, size: 9, font: fonts.bold, color: muted });
    }
    y -= 14;
  };
  head();
  for (const l of lines) {
    if (y < 80) {
      p = pdf.addPage([595.28, 841.89]);
      y = p.getHeight() - 70;
      head();
    }
    const label = encodable(fonts.regular, `${tr(l.section)} · ${l.name}`);
    const wrapped = wrap(fonts.regular, 9.5, label, right - left - 170);
    wrapped.forEach((t, i) => p.drawText(t, { x: left, y: y - i * 12, size: 9.5, font: fonts.regular, color: ink }));
    const cells: [string, number][] = [
      [String(l.qty), right - 150],
      [l.vatRate === null ? "?" : `${l.vatRate} %`, right - 90],
      [money(l.net), right],
    ];
    for (const [v, x] of cells) {
      const t = encodable(fonts.regular, v);
      p.drawText(t, { x: x - fonts.regular.widthOfTextAtSize(t, 9.5), y, size: 9.5, font: fonts.regular, color: ink });
    }
    y -= 12 * wrapped.length;
    if (l.sku) {
      p.drawText(encodable(fonts.regular, `${tr("Réf.")} ${l.sku}`), { x: left, y, size: 8, font: fonts.regular, color: muted });
      y -= 11;
    }
    y -= 4;
  }
  return { page: p, y };
}
