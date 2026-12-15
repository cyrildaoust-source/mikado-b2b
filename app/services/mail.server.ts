import { APP_NAME } from "../domain/brand";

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
};

const DEFAULT_FROM = `${APP_NAME} <noreply@mikadodeco.be>`;
export function fromHeader(name?: string, env = process.env.MAIL_FROM) {
  const base = env || DEFAULT_FROM;
  const clean = (name || "").replace(/["<>\r\n]/g, "").trim().slice(0, 70);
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
        ...(mail.attachments?.length
          ? {
              attachments: mail.attachments.map((a) => ({
                filename: a.filename,
                content: a.content.toString("base64"),
              })),
            }
          : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      console.error(`[mail] Resend ${r.status} : ${label(mail)}`);
      return { sent: false as const, reason: `http-${r.status}` };
    }
    const body = (await r.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string" || !body.id) {
      console.error(`[mail] Resend sans identifiant : ${label(mail)}`);
      return { sent: false as const, reason: "no-id" };
    }
    return { sent: true as const, id: body.id };
  } catch (e) {
    console.error(`[mail] échec : ${label(mail)} (${e instanceof Error ? e.name : "erreur"})`);
    return { sent: false as const, reason: "network" };
  }
}

export const mikadoAlertEmail = () =>
  process.env.MIKADO_ALERT_EMAIL || "shop@mikadodeco.be";

export const appUrl = () =>
  (process.env.SHOPIFY_APP_URL || "https://pro.mikadodeco.be").replace(/\/$/, "");
