import { APP_NAME } from "../domain/brand";

/**
 * Gabarit commun des e-mails (Cyril, 04/12/2026 : direction « maison »,
 * inspirée de Really Good Emails). Une colonne de 600 px, des tableaux et des
 * styles en ligne pour Gmail, Outlook et Apple Mail ; le mot « MIKADO PRO » en
 * tête, un grand titre, des lignes fines, un seul bouton bleu Mikado, un pied
 * Mikado Deco. Chaque e-mail part aussi en texte brut, construit des mêmes
 * blocs. Toute valeur venue d'un utilisateur est échappée.
 */

export type MailRow = { label: string; value: string; strong?: boolean; muted?: boolean };

export type MailBlock =
  /** Paragraphe courant. */
  | { kind: "text"; text: string }
  /** Message d'une personne (client, architecte), sous un filet bleu. */
  | { kind: "quote"; text: string; by?: string | null }
  /** Tableau en lignes fines : libellé à gauche, valeur à droite. */
  | { kind: "rows"; rows: MailRow[] }
  /** Liste courte (changements, points à vérifier). */
  | { kind: "list"; items: string[] }
  /** Action principale : un seul bouton par e-mail. */
  | { kind: "button"; label: string; href: string }
  /** Petite note sous le bouton. */
  | { kind: "note"; text: string }
  /** Code à recopier (signature, 14/12/2026) : gros chiffres espacés. */
  | { kind: "code"; code: string };

export type MailContent = {
  /** Langue du message (attribut lang du HTML) ; le français par défaut. */
  lang?: "fr" | "nl" | "en";
  /** Texte d'aperçu affiché par la boîte de réception après l'objet. */
  preheader: string;
  /** En haut à droite : référence du devis, nom du bureau… */
  meta?: (string | null | undefined)[];
  title: string;
  lead?: string;
  blocks: MailBlock[];
  /**
   * Message au client d'un bureau (audit architecte du 12/12/2026) : le nom du
   * bureau en tête et en pied, ses coordonnées, jamais Mikado.
   */
  sender?: { name: string; email?: string };
};

const MIKADO = "#1a3f8e";
const INK = "#1d1d1f";
const BODY = "#4a4d52";
const MUTE = "#6b6e74";
const LINE = "#e6e6e4";
const FONT =
  "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const FOOTER_NAME = "Mikado Deco · Uccle, Bruxelles";
const FOOTER_EMAIL = "shop@mikadodeco.be";
export const FOOTER = `${FOOTER_NAME} · ${FOOTER_EMAIL}`;

function footerHtml(sender?: { name: string; email?: string }) {
  const name = sender ? sender.name : FOOTER_NAME;
  const email = sender ? sender.email || "" : FOOTER_EMAIL;
  return `${escapeHtml(name)}${email ? ` · <a href="mailto:${escapeHtml(email)}" style="color:${MUTE};text-decoration:underline;">${escapeHtml(email)}</a>` : ""}`;
}

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
/** Échappe, garde les retours à la ligne et colle « », : ? ! à leur mot. */
/** Texte écrit par une personne : ses retours à la ligne sont gardés. */
const lines = (s: string) => html(s).replace(/\r?\n/g, "<br>");
const html = (s: string) =>
  escapeHtml(s)
    .replace(/« /g, "«&nbsp;")
    .replace(/ ([»:?!;])/g, "&nbsp;$1")
    .replace(/\r?\n/g, "<br>");

const pad = "padding-left:44px;padding-right:44px;";

function block(b: MailBlock, next?: MailBlock, prev?: MailBlock): string {
  // Une liste suivie d'un tableau forme un seul ensemble de lignes fines.
  const joined = b.kind === "list" && next?.kind === "rows";
  const follows = b.kind === "rows" && prev?.kind === "list";
  switch (b.kind) {
    case "text":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:18px;font:15px/1.6 ${FONT};color:${BODY};">${lines(b.text)}</td></tr>`;
    case "quote":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:26px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-left:2px solid ${MIKADO};padding:2px 0 2px 18px;font:17px/1.55 ${FONT};color:${INK};">${lines(b.text)}${
        b.by
          ? `<div style="padding-top:8px;font:13px/1.4 ${FONT};color:${MUTE};">${html(b.by)}</div>`
          : ""
      }</td></tr></table></td></tr>`;
    case "rows":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${follows ? "" : ` style="border-top:1px solid ${LINE};"`}>${b.rows
        .map(
          (r) =>
            `<tr><td style="padding:13px 12px 13px 0;border-bottom:1px solid ${LINE};font:14px/1.4 ${FONT};color:${MUTE};vertical-align:top;">${html(r.label)}</td><td align="right" style="padding:13px 0;border-bottom:1px solid ${LINE};font:${r.strong ? "600 16px" : "14px"}/1.4 ${FONT};color:${r.muted ? MUTE : INK};text-align:right;vertical-align:top;">${html(r.value)}</td></tr>`,
        )
        .join("")}</table></td></tr>`;
    case "list":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${joined ? 0 : 24}px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${LINE};">${b.items
        .map(
          (i) =>
            `<tr><td style="padding:12px 0;border-bottom:1px solid ${LINE};font:14px/1.45 ${FONT};color:${INK};">${html(i)}</td></tr>`,
        )
        .join("")}</table></td></tr>`;
    case "button":
      // Bouton « à l'épreuve des balles » : le fond est sur la cellule, Outlook
      // le garde même sans coins arrondis.
      return `<tr><td class="mk-pad" style="${pad}padding-top:4px;padding-bottom:22px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${MIKADO}" style="border-radius:999px;background:${MIKADO};"><a href="${escapeHtml(b.href)}" target="_blank" style="display:inline-block;padding:13px 26px;font:600 14px/1.2 ${FONT};color:#ffffff;text-decoration:none;border-radius:999px;">${html(b.label)}</a></td></tr></table></td></tr>`;
    case "note":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:22px;font:13.5px/1.55 ${FONT};color:${MUTE};">${html(b.text)}</td></tr>`;
    case "code":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:14px 22px;border:1px solid ${LINE};border-radius:10px;font:600 32px/1 ${FONT};letter-spacing:0.28em;color:${INK};">${escapeHtml(b.code)}</td></tr></table></td></tr>`;
    default: {
      const _exhaustive: never = b;
      return _exhaustive;
    }
  }
}

export function renderMailHtml(c: MailContent): string {
  const meta = (c.meta ?? []).filter((m): m is string => Boolean(m)).map(html).join("<br>");
  return `<!DOCTYPE html>
<html lang="${c.lang ?? "fr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(c.title)}</title>
<style>@media (max-width:620px){.mk-card{width:100%!important}.mk-pad{padding-left:24px!important;padding-right:24px!important}.mk-h{font-size:26px!important}}</style>
</head><body style="margin:0;padding:0;background:#f1f1ef;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(c.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f1ef;"><tr><td align="center" style="padding:28px 12px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" class="mk-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:6px;">
<tr><td class="mk-pad" style="${pad}padding-top:34px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="font:700 13px/1.2 ${FONT};letter-spacing:0.18em;color:${INK};text-transform:uppercase;">${escapeHtml(c.sender?.name || APP_NAME)}</td>
<td align="right" style="font:12px/1.45 ${FONT};color:${MUTE};text-align:right;">${meta}</td></tr></table></td></tr>
<tr><td class="mk-h mk-pad" style="${pad}padding-top:40px;padding-bottom:12px;font:500 28px/1.15 ${FONT};letter-spacing:-0.01em;color:${INK};">${html(c.title)}</td></tr>
${c.lead ? `<tr><td class="mk-pad" style="${pad}padding-bottom:26px;font:15.5px/1.6 ${FONT};color:${BODY};">${html(c.lead)}</td></tr>` : ""}
${c.blocks.map((b, i) => block(b, c.blocks[i + 1], c.blocks[i - 1])).join("\n")}
<tr><td class="mk-pad" style="${pad}padding-bottom:30px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${LINE};padding-top:18px;font:14px/1.6 ${FONT};color:${MUTE};">${footerHtml(c.sender)}</td></tr></table></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

/** Même contenu en texte brut, pour les boîtes qui n'affichent pas le HTML. */
export function renderMailText(c: MailContent): string {
  // Constat 94 : la référence affichée en haut du HTML figure aussi en texte.
  const meta = (c.meta ?? []).filter((m): m is string => Boolean(m));
  const out: string[] = [...(meta.length ? [meta.join(" · "), ""] : []), c.title, ""];
  if (c.lead) out.push(c.lead, "");
  for (const b of c.blocks) {
    if (b.kind === "text" || b.kind === "note") out.push(b.text, "");
    else if (b.kind === "quote")
      out.push(...b.text.split(/\r?\n/).map((l) => `> ${l}`), ...(b.by ? [`— ${b.by}`] : []), "");
    else if (b.kind === "rows") out.push(...b.rows.map((r) => `${r.label} : ${r.value}`), "");
    else if (b.kind === "list") out.push(...b.items.map((i) => `- ${i}`), "");
    else if (b.kind === "button") out.push(`${b.label} :`, b.href, "");
    else if (b.kind === "code") out.push(b.code, "");
  }
  out.push("—", c.sender ? [c.sender.name, c.sender.email].filter(Boolean).join(" · ") : FOOTER);
  return out.join("\n");
}

export function renderMail(c: MailContent) {
  return { html: renderMailHtml(c), text: renderMailText(c) };
}
