import { APP_NAME } from "../domain/brand";
import { z } from "zod";

/**
 * Envoi d'e-mails par Resend (validé par Cyril le 26/11/2026). Sans clé
 * RESEND_API_KEY, rien ne part : le message est seulement journalisé, et
 * l'écran reste la source d'information (file « À facturer », bandeaux).
 */
export type Mail = {
  to: string[];
  subject: string;
  text: string;
  /** Version mise en page (gabarit commun, mail-layout.server.ts). */
  html?: string;
  replyTo?: string;
  /**
   * Nom d'expéditeur affiché, pour un message au client d'un bureau : le nom
   * du bureau, pas « Mikado Pro » (audit architecte du 12/12/2026). L'adresse
   * d'envoi reste celle de MAIL_FROM.
   */
  fromName?: string;
  /** Clé d'idempotence Resend : un même envoi retenté ne part qu'une fois. */
  idempotencyKey?: string;
  /**
   * Étiquette opaque pour les journaux (genre et numéro, constat 93) : jamais
   * l'objet ni l'adresse.
   */
  tag?: string;
  /** Pièces jointes (reçu PDF du client, constat 35). */
  attachments?: { filename: string; content: Buffer }[];
  /** Images intégrées au HTML (logo du bureau, appelé par « cid:logo »). */
  inline?: { filename: string; content: Buffer; contentId: string }[];
};

const DEFAULT_FROM = `${APP_NAME} <noreply@mikadodeco.be>`;
const LEGAL_FORM = /[\s,]+(SRL|SPRL|SPRLU|SA|SC|SCRL|SNC|SCS|ASBL|BV|BVBA|NV|CV|CVBA|VOF|COMMV|VZW|Sàrl|SARL|SAS|SASU|EURL|GmbH|Ltd|LLP)\.?$/i;
const MAX_FROM = 50;
/**
 * Nom court d'un bureau pour l'expéditeur (audit du 15/12/2026) : sans forme
 * juridique, la partie avant la première virgule, et au besoin coupé entre
 * deux mots, jamais au milieu d'un mot.
 */
export function shortSenderName(name: string) {
  let n = name.replace(/["<>\r\n]/g, "").replace(/\s+/g, " ").trim();
  n = n.replace(LEGAL_FORM, "").trim();
  if (n.length > MAX_FROM && n.includes(",")) n = n.split(",")[0].trim();
  if (n.length <= MAX_FROM) return n;
  const words = n.split(" ");
  let out = words[0];
  for (const w of words.slice(1)) {
    if (`${out} ${w}`.length > MAX_FROM) break;
    out = `${out} ${w}`;
  }
  return out.replace(/[\s,;:&·-]+$/, "");
}
/** En-tête From : l'adresse de MAIL_FROM, avec le nom court du bureau s'il est donné. */
export function fromHeader(name?: string, env = process.env.MAIL_FROM) {
  const base = env || DEFAULT_FROM;
  const clean = shortSenderName(name || "");
  if (!clean) return base;
  const address = base.match(/<([^>]+)>/)?.[1] ?? base.trim();
  return `"${clean}" <${address}>`;
}

export type MailResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: string };

/**
 * Simulation : MAIL_SIMULATE=true (préversions, essais) ou un transport posé
 * par les tests. Rien ne sort ; le message est journalisé.
 */
type Transport = (mail: Mail & { to: string[] }) => Promise<MailResult>;
let transport: Transport | null = null;
export function setMailTransport(t: Transport | null) {
  transport = t;
}
const simulated: Transport = async (mail) => {
  console.info(
    `[mail] simulé : ${label(mail)}, ${mail.to.length} destinataire(s)${mail.attachments?.length ? `, ${mail.attachments.length} pièce(s) jointe(s)` : ""}`,
  );
  return { sent: true, id: `simulated-${mail.idempotencyKey || Date.now()}` };
};

export const mailEnabled = () =>
  Boolean(transport) ||
  process.env.MAIL_SIMULATE === "true" ||
  Boolean(process.env.RESEND_API_KEY);

/** Ce que les journaux disent d'un message : son étiquette, jamais son objet. */
const label = (mail: Mail) => mail.tag || mail.idempotencyKey || "message sans étiquette";

/** Corps envoyé à Resend. */
type ResendPayload = {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html?: string;
  reply_to?: string;
  attachments?: { filename: string; content: string }[];
};

/** Réponse de Resend : l'identifiant du message accepté, "" s'il manque. */
const resendReply = z.object({ id: z.string().catch("") }).catch({ id: "" });

export async function sendMail(mail: Mail): Promise<MailResult> {
  const to = mail.to.map((t) => t.trim()).filter(Boolean);
  if (!to.length) return { sent: false as const, reason: "no-recipient" };
  if (transport) return transport({ ...mail, to });
  if (process.env.MAIL_SIMULATE === "true") return simulated({ ...mail, to });
  if (!mailEnabled()) {
    console.info(`[mail] non envoyé (Resend non configuré) : ${label(mail)}`);
    return { sent: false as const, reason: "disabled" };
  }
  try {
    const headers = new Headers({
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    });
    if (mail.idempotencyKey) headers.set("Idempotency-Key", mail.idempotencyKey);
    const payload: ResendPayload = { from: fromHeader(mail.fromName), to, subject: mail.subject, text: mail.text };
    if (mail.html) payload.html = mail.html;
    if (mail.replyTo) payload.reply_to = mail.replyTo;
    if (mail.attachments?.length)
      payload.attachments = mail.attachments.map((a) => ({
        filename: a.filename,
        content: a.content.toString("base64"),
      }));
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        ...(mail.idempotencyKey ? { "Idempotency-Key": mail.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: fromHeader(mail.fromName),
        to,
        subject: mail.subject,
        text: mail.text,
        ...(mail.html ? { html: mail.html } : {}),
        ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
        ...(mail.attachments?.length || mail.inline?.length
          ? {
              attachments: [
                ...(mail.attachments ?? []).map((a) => ({
                  filename: a.filename,
                  content: a.content.toString("base64"),
                })),
                ...(mail.inline ?? []).map((a) => ({
                  filename: a.filename,
                  content: a.content.toString("base64"),
                  content_id: a.contentId,
                })),
              ],
            }
          : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      console.error(`[mail] Resend ${r.status} : ${label(mail)}`);
      return { sent: false as const, reason: `http-${r.status}` };
    }
    // Constat 91 : envoyé seulement quand Resend l'a accepté ET a rendu son
    // identifiant. Une réponse 200 sans identifiant n'est pas une preuve : le
    // message est retenté, la clé d'idempotence évite un doublon.
    const { id } = resendReply.parse(await r.json().catch(() => null));
    if (!id) {
      console.error(`[mail] Resend sans identifiant : ${label(mail)}`);
      return { sent: false as const, reason: "no-id" };
    }
    return { sent: true as const, id };
  } catch (e) {
    console.error(`[mail] échec : ${label(mail)} (${e instanceof Error ? e.name : "erreur"})`);
    return { sent: false as const, reason: "network" };
  }
}

/** Adresse de Mikado Deco pour les alertes (décision sans contresignature…). */
export const mikadoAlertEmail = () =>
  process.env.MIKADO_ALERT_EMAIL || "shop@mikadodeco.be";

export const appUrl = () =>
  (process.env.SHOPIFY_APP_URL || "https://pro.mikadodeco.be").replace(/\/$/, "");
