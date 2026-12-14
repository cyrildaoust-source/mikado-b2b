import { APP_NAME } from "../domain/brand";

export type MailRow = { label: string; value: string; strong?: boolean; muted?: boolean };

export type MailBlock =
  | { kind: "text"; text: string }
  | { kind: "quote"; text: string; by?: string | null }
  | { kind: "rows"; rows: MailRow[] }
  | { kind: "list"; items: string[] }
  | { kind: "button"; label: string; href: string }
  | { kind: "note"; text: string }
  | { kind: "code"; code: string };

export type MailContent = {
  lang?: "fr" | "nl" | "en";
  preheader: string;
  meta?: (string | null | undefined)[];
  title: string;
  lead?: string;
  blocks: MailBlock[];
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
const lines = (s: string) => html(s).replace(/\r?\n/g, "<br>");
const html = (s: string) =>
  escapeHtml(s)
    .replace(/« /g, "«&nbsp;")
    .replace(/ ([»:?!;])/g, "&nbsp;$1")
    .replace(/\r?\n/g, "<br>");

const pad = "padding-left:44px;padding-right:44px;";

function block(b: MailBlock, next?: MailBlock, prev?: MailBlock): string {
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
      return `<tr><td class="mk-pad" style="${pad}padding-top:4px;padding-bottom:22px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${MIKADO}" style="border-radius:999px;background:${MIKADO};"><a href="${escapeHtml(b.href)}" target="_blank" style="display:inline-block;padding:13px 26px;font:600 14px/1.2 ${FONT};color:#ffffff;text-decoration:none;border-radius:999px;">${html(b.label)}</a></td></tr></table></td></tr>`;
    case "note":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:22px;font:13.5px/1.55 ${FONT};color:${MUTE};">${html(b.text)}</td></tr>`;
    case "code":
      return `<tr><td class="mk-pad" style="${pad}padding-bottom:24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:14px 22px;border:1px solid ${LINE};border-radius:10px;font:600 32px/1 ${FONT};letter-spacing:0.28em;color:${INK};">${escapeHtml(b.code)}</td></tr></table></td></tr>`;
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

export function renderMailText(c: MailContent): string {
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
