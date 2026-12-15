import { APP_NAME } from "../domain/brand";
import { safeLogo, type Seller } from "../domain/seller";
import { jeton } from "../design/jetons";

/**
 * Gabarit unique des e-mails (audit du 15/12/2026, constat 16) : le logo, une
 * phrase en titre, le contenu utile, un seul bouton bleu Mikado, un pied d'une
 * ligne qui sert de signature. Le nom du bureau n'apparaît que dans
 * l'expéditeur et ce pied. Tableaux et styles en ligne pour Gmail, Outlook et
 * Apple Mail ; chaque e-mail part aussi en texte brut, construit des mêmes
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
  /** Code à recopier (signature) : gros chiffres, groupés « 246 810 ». */
  | { kind: "code"; code: string };

/** Signataire d'un message au client d'un bureau : son nom, son e-mail, son logo. */
export type MailSender = { name: string; email?: string; logo?: string };

export type MailContent = {
  /** Langue du message (attribut lang du HTML) ; le français par défaut. */
  lang?: "fr" | "nl" | "en";
  /** Texte d'aperçu affiché par la boîte de réception après l'objet. */
  preheader: string;
  /** Référence du devis, en petit dans le pied. */
  meta?: (string | null | undefined)[];
  /** La phrase qui dit l'essentiel. */
  title: string;
  lead?: string;
  blocks: MailBlock[];
  /** Message au client d'un bureau : le bureau signe, jamais Mikado. */
  sender?: MailSender;
};

/** Signataire tiré de l'émetteur figé d'une révision : un bureau seulement. */
export function senderOf(seller: Seller | null | undefined): MailSender | undefined {
  return seller?.kind === "firm"
    ? { name: seller.name, email: seller.email || undefined, logo: seller.logo }
    : undefined;
}

/** Code à six chiffres groupé par trois, comme sur la page : « 246 810 ». */
export const groupCode = (code: string) => code.replace(/^(\d{3})(\d{3})$/, "$1 $2");

const MIKADO = jeton("--couleur-1a3f8e");
const INK = jeton("--couleur-1d1d1f");
const BODY = jeton("--couleur-4a4d52");
const MUTE = jeton("--couleur-6b6e74");
const LINE = jeton("--couleur-e6e6e4");
const FONT =
  "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const FOOTER_NAME = "Mikado Deco · Uccle, Bruxelles";
const FOOTER_EMAIL = "shop@mikadodeco.be";
export const FOOTER = `${FOOTER_NAME} · ${FOOTER_EMAIL}`;
/** Nom de l'outil en tête des messages sans bureau, faute de logo image. */
const WORDMARK = APP_NAME;

function footerHtml(sender: MailSender | undefined, meta: string[]) {
  const name = sender ? sender.name : FOOTER_NAME;
  const email = sender ? sender.email || "" : FOOTER_EMAIL;
  return [
    ...meta.map(html),
    escapeHtml(name),
    ...(email
      ? [`<a href="mailto:${escapeHtml(email)}" style="color:${MUTE};text-decoration:underline;">${escapeHtml(email)}</a>`]
      : []),
  ].join(" · ");
}

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
/** Texte écrit par une personne : ses retours à la ligne sont gardés. */
const lines = (s: string) => html(s).replace(/\r?\n/g, "<br>");
/** Échappe, garde les retours à la ligne et colle « », : ? ! à leur mot. */
const html = (s: string) =>
  escapeHtml(s)
    .replace(/« /g, "«&nbsp;")
    .replace(/ ([»:?!;])/g, "&nbsp;$1")
    .replace(/\r?\n/g, "<br>");

const pad = `padding-left:${jeton("--espace-44")};padding-right:${jeton("--espace-44")};`;

function block(b: MailBlock, next?: MailBlock, prev?: MailBlock): string {
  // Une liste suivie d'un tableau forme un seul ensemble de lignes fines.
  const joined = b.kind === "list" && next?.kind === "rows";
  const follows = b.kind === "rows" && prev?.kind === "list";
  switch (b.kind) {
    case "text":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-18")};font:${jeton("--texte-15")}/${jeton("--interligne-1-6")} ${FONT};color:${BODY};">${lines(b.text)}</td></tr>`;
    case "quote":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-26")};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-left:${jeton("--trait-2")} solid ${MIKADO};padding:${jeton("--espace-2")} 0 ${jeton("--espace-2")} ${jeton("--espace-18")};font:${jeton("--texte-17")}/${jeton("--interligne-1-55")} ${FONT};color:${INK};">${lines(b.text)}${
        b.by
          ? `<div style="padding-top:${jeton("--espace-8")};font:${jeton("--texte-13")}/${jeton("--interligne-1-4")} ${FONT};color:${MUTE};">${html(b.by)}</div>`
          : ""
      }</td></tr></table></td></tr>`;
    case "rows":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-28")};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${follows ? "" : ` style="border-top:${jeton("--trait-1")} solid ${LINE};"`}>${b.rows
        .map(
          (r) =>
            `<tr><td style="padding:${jeton("--espace-13")} ${jeton("--espace-12")} ${jeton("--espace-13")} 0;border-bottom:${jeton("--trait-1")} solid ${LINE};font:${jeton("--texte-14")}/1.4 ${FONT};color:${MUTE};vertical-align:top;">${html(r.label)}</td><td align="right" style="padding:${jeton("--espace-13")} 0;border-bottom:${jeton("--trait-1")} solid ${LINE};font:${r.strong ? `${jeton("--graisse-600")} ${jeton("--texte-16")}` : jeton("--texte-14")}/1.4 ${FONT};color:${r.muted ? MUTE : INK};text-align:right;vertical-align:top;overflow-wrap:anywhere;word-break:break-word;">${html(r.value)}</td></tr>`,
        )
        .join("")}</table></td></tr>`;
    case "list":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${joined ? 0 : 24}px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:${jeton("--trait-1")} solid ${LINE};">${b.items
        .map(
          (i) =>
            `<tr><td style="padding:${jeton("--espace-12")} 0;border-bottom:${jeton("--trait-1")} solid ${LINE};font:${jeton("--texte-14")}/${jeton("--interligne-1-45")} ${FONT};color:${INK};">${html(i)}</td></tr>`,
        )
        .join("")}</table></td></tr>`;
    case "button":
      // Bouton « à l'épreuve des balles » : le fond est sur la cellule, Outlook
      // le garde même sans coins arrondis.
      return `<tr><td class="mk-pad" style="${pad}padding-top:${jeton("--espace-4")};padding-bottom:${jeton("--espace-22")};"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${MIKADO}" style="border-radius:${jeton("--rayon-999")};background:${MIKADO};"><a href="${escapeHtml(b.href)}" target="_blank" style="display:inline-block;padding:${jeton("--espace-13")} ${jeton("--espace-26")};font:${jeton("--graisse-600")} ${jeton("--texte-14")}/${jeton("--interligne-1-2")} ${FONT};color:${jeton("--couleur-ffffff")};text-decoration:none;border-radius:${jeton("--rayon-999")};">${html(b.label)}</a></td></tr></table></td></tr>`;
    case "note":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-22")};font:${jeton("--texte-13-5")}/${jeton("--interligne-1-55")} ${FONT};color:${MUTE};">${html(b.text)}</td></tr>`;
    case "code":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-24")};"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:${jeton("--espace-14")} ${jeton("--espace-22")};border:${jeton("--trait-1")} solid ${LINE};border-radius:${jeton("--rayon-10")};font:600 ${jeton("--texte-32")}/1 ${FONT};letter-spacing:${jeton("--approche-0-04em")};color:${INK};white-space:nowrap;">${escapeHtml(groupCode(b.code)).replace(" ", "&nbsp;")}</td></tr></table></td></tr>`;
  }
}

/** Logo du bureau, joint en image intégrée : Gmail n'affiche pas les data URL. */
function logoImage(sender?: MailSender) {
  const src = safeLogo(sender?.logo);
  const m = src && /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(src);
  return m
    ? { filename: `logo.${m[1] === "jpeg" ? "jpg" : m[1]}`, content: Buffer.from(m[2], "base64"), contentId: "logo" }
    : null;
}

function headerHtml(c: MailContent, logo: boolean) {
  if (logo)
    return `<img src="cid:logo" alt="${escapeHtml(c.sender!.name)}" height="40" style="display:block;height:${jeton("--taille-40")};width:auto;max-width:${jeton("--taille-200")};border:0;">`;
  // Un bureau sans logo : son nom est déjà dans l'expéditeur et le pied.
  if (c.sender) return "";
  return `<span style="font:600 ${jeton("--texte-16")}/1.2 ${FONT};color:${INK};">${WORDMARK}</span>`;
}

export function renderMailHtml(c: MailContent, logo = false): string {
  const meta = (c.meta ?? []).filter((m): m is string => Boolean(m));
  const head = headerHtml(c, logo);
  return `<!DOCTYPE html>
<html lang="${c.lang ?? "fr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(c.title)}</title>
<style>@media (max-width:${jeton("--rupture-620")}){.mk-card{width:100%!important}.mk-pad{padding-left:${jeton("--espace-22")}!important;padding-right:${jeton("--espace-22")}!important}.mk-h{font-size:${jeton("--texte-22")}!important}.mk-outer{padding:${jeton("--espace-12")} ${jeton("--espace-6")}!important}}</style>
</head><body style="margin:0;padding:0;background:${jeton("--couleur-f1f1ef")};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(c.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${jeton("--couleur-f1f1ef")};"><tr><td class="mk-outer" align="center" style="padding:${jeton("--espace-28")} ${jeton("--espace-12")};">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" class="mk-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${jeton("--taille-600")};background:${jeton("--couleur-ffffff")};border-radius:${jeton("--rayon-6")};">
${head ? `<tr><td class="mk-pad" style="${pad}padding-top:${jeton("--espace-32")};">${head}</td></tr>` : ""}
<tr><td class="mk-h mk-pad" style="${pad}padding-top:${head ? 28 : 36}px;padding-bottom:${jeton("--espace-14")};font:600 ${jeton("--texte-24")}/1.25 ${FONT};color:${INK};">${html(c.title)}</td></tr>
${c.lead ? `<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-24")};font:${jeton("--texte-15-5")}/1.6 ${FONT};color:${BODY};">${html(c.lead)}</td></tr>` : ""}
${c.blocks.map((b, i) => block(b, c.blocks[i + 1], c.blocks[i - 1])).join("\n")}
<tr><td class="mk-pad" style="${pad}padding-bottom:${jeton("--espace-30")};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:${jeton("--trait-1")} solid ${LINE};padding-top:${jeton("--espace-16")};font:${jeton("--texte-13")}/1.6 ${FONT};color:${MUTE};overflow-wrap:anywhere;word-break:break-word;">${footerHtml(c.sender, meta)}</td></tr></table></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

/** Même contenu en texte brut, pour les boîtes qui n'affichent pas le HTML. */
export function renderMailText(c: MailContent): string {
  const meta = (c.meta ?? []).filter((m): m is string => Boolean(m));
  const out: string[] = [c.title, ""];
  if (c.lead) out.push(c.lead, "");
  for (const b of c.blocks) {
    if (b.kind === "text" || b.kind === "note") out.push(b.text, "");
    else if (b.kind === "quote")
      out.push(...b.text.split(/\r?\n/).map((l) => `> ${l}`), ...(b.by ? [`— ${b.by}`] : []), "");
    else if (b.kind === "rows") out.push(...b.rows.map((r) => `${r.label} : ${r.value}`), "");
    else if (b.kind === "list") out.push(...b.items.map((i) => `- ${i}`), "");
    else if (b.kind === "button") out.push(`${b.label} :`, b.href, "");
    else if (b.kind === "code") out.push(groupCode(b.code), "");
  }
  const sign = c.sender ? [c.sender.name, c.sender.email].filter(Boolean).join(" · ") : FOOTER;
  out.push("—", [...meta, sign].join(" · "));
  return out.join("\n");
}

/** E-mail rendu : HTML, texte, et le logo du bureau joint en ligne s'il y en a un. */
export type RenderedMail = { html: string; text: string; inline?: NonNullable<ReturnType<typeof logoImage>>[] };

export function renderMail(c: MailContent): RenderedMail {
  const logo = logoImage(c.sender);
  const rendered: RenderedMail = { html: renderMailHtml(c, Boolean(logo)), text: renderMailText(c) };
  if (logo) rendered.inline = [logo];
  return rendered;
}
