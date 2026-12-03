import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { money } from "./quote";
import { SALES_TERMS_URL } from "./legal";

/**
 * PDF signé : le PDF figé de la révision, suivi d'une page « Acceptation du
 * devis » qui garde la trace de l'accord du client (nom, heure, cases cochées,
 * montants). Le PDF de la révision n'est pas modifié ; la page est ajoutée à
 * chaque téléchargement, à partir de la décision enregistrée.
 */
export type AcceptanceRecord = {
  number: string;
  version: number;
  clientFirstName: string;
  clientLastName: string;
  acceptedAt: Date;
  acceptedIp: string;
  termsAccepted: boolean;
  firmOrder: boolean;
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
};

/** Montants au prix pro d'une commande directe, s'ils sont lisibles. */
function proAmounts(raw: string | null | undefined) {
  try {
    const b = raw ? JSON.parse(raw) : null;
    return b && typeof b.net === "number" && typeof b.tax === "number" && typeof b.gross === "number"
      ? { net: b.net as number, tax: b.tax as number, gross: b.gross as number }
      : null;
  } catch {
    return null;
  }
}

const when = (d: Date) =>
  new Intl.DateTimeFormat("fr-BE", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Brussels",
  }).format(d);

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
  const pdf = await PDFDocument.load(bytes);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);
  const left = 56;
  const width = page.getWidth() - left * 2;
  let y = page.getHeight() - 70;
  const ink = rgb(0.1, 0.1, 0.1);
  const muted = rgb(0.42, 0.42, 0.42);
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
    page.drawText(encodable(regular, label), {
      x: left,
      y,
      size: 10.5,
      font: regular,
      color: muted,
    });
    const v = encodable(bold, value);
    page.drawText(v, {
      x: left + width - bold.widthOfTextAtSize(v, 10.5),
      y,
      size: 10.5,
      font: bold,
      color: ink,
    });
    y -= 18;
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
      const white = rgb(1, 1, 1);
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

  if (r.direct) {
    text("Commande directe", { font: bold, size: 18, gap: 4 });
    text(`${r.number} · révision R${r.version}`, { color: muted, gap: 18 });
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
    if (r.remark) {
      text("Remarque pour Mikado Deco", { font: bold, size: 11, gap: 2 });
      text(r.remark, { gap: 14 });
    }
    y = Math.min(y, 90);
    text(`Heure de la commande : ${r.acceptedAt.toISOString()} (UTC)`, { size: 8.5, color: muted });
    if (r.acceptedIp) text(`Adresse IP : ${r.acceptedIp}`, { size: 8.5, color: muted });
    return pdf.save();
  }

  text("Acceptation du devis", { font: bold, size: 18, gap: 4 });
  text(`${r.number} · révision R${r.version}`, { color: muted, gap: 18 });

  const name = `${r.clientFirstName} ${r.clientLastName}`.trim();
  text(`Accepté en ligne par ${name} le ${when(r.acceptedAt)}.`, { gap: 14 });

  text("Cases cochées par le client avant d'accepter", {
    font: bold,
    size: 11,
    gap: 4,
  });
  box(
    "J'accepte les conditions générales de vente de Mikado Deco.",
    r.termsAccepted,
  );
  box(
    "Je confirme que ma commande est ferme et ne peut être ni annulée ni modifiée.",
    r.firmOrder,
  );
  text(`Conditions générales de vente : ${SALES_TERMS_URL}`, {
    size: 9,
    color: muted,
    gap: 16,
  });

  text("Montants acceptés", { font: bold, size: 11, gap: 4 });
  row("Total HTVA", money(r.net));
  row("TVA", money(r.tax));
  row("Total TVAC", money(r.gross));
  y -= 10;

  if (r.remark) {
    text("Remarque du client", { font: bold, size: 11, gap: 2 });
    text(r.remark, { gap: 14 });
  }
  if (r.architectName && r.architectSignedAt)
    text(
      `Contresigné par ${r.architectName} le ${when(r.architectSignedAt)}.`,
      {
        gap: 14,
      },
    );

  const trace = [
    `Heure de l'accord : ${r.acceptedAt.toISOString()} (UTC)`,
    r.acceptedIp ? `Adresse IP : ${r.acceptedIp}` : "",
  ].filter(Boolean);
  y = Math.min(y, 90);
  for (const t of trace) text(t, { size: 8.5, color: muted });

  return pdf.save();
}
