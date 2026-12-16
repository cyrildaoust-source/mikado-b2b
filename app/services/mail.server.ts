import { APP_NAME } from "../domain/brand";
import { Resend } from "resend";
import { z } from "zod";

export type Mail = {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  fromName?: string;
  idempotencyKey?: string;
  tag?: string;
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

export type MailFailure =
  | "no-recipient"
  | "disabled"
  | "no-id"
  | "network"
  | `http-${number}`;

export type MailResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: MailFailure };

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

const label = (mail: Mail) => mail.tag || mail.idempotencyKey || "message sans étiquette";
const messageId = z.string().trim().catch("");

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
    const attachments = [...(mail.attachments ?? []), ...(mail.inline ?? [])];
    const { data, error } = await new Resend(process.env.RESEND_API_KEY).emails.send(
      {
        from: fromHeader(mail.fromName), to, subject: mail.subject,
        text: mail.text, html: mail.html, replyTo: mail.replyTo,
        attachments: attachments.length ? attachments : undefined,
      },
      { idempotencyKey: mail.idempotencyKey, signal: AbortSignal.timeout(10_000) },
    );
    if (error) {
      console.error(`[mail] Resend ${error.statusCode ?? error.name} : ${label(mail)}`);
      // Le SDK relaie le corps JSON tel quel, parfois sans statusCode.
      const status = error.statusCode ?? (error.name === "rate_limit_exceeded" ? 429 : null);
      return { sent: false, reason: status ? `http-${status}` : "network" };
    }

    const id = messageId.parse(data?.id);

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

export const mikadoAlertEmail = () =>
  process.env.MIKADO_ALERT_EMAIL || "shop@mikadodeco.be";

export const appUrl = () =>
  (process.env.SHOPIFY_APP_URL || "https://pro.mikadodeco.be").replace(/\/$/, "");
