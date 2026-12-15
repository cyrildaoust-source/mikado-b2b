import db from "../db.server";
import type { FormValue } from "../domain/form-value";
import { quoteSchema, type QuoteState } from "../domain/quote";
import type { Seller } from "../domain/seller";
import { audit } from "./audit-log.server";
import { appUrl, sendMail, type Mail } from "./mail.server";
import { quoteRecipient } from "./recipient.server";
import { underLimit } from "./throttle.server";
import { mailDomainExists } from "./mail-domain.server";
import { renderMail, senderOf } from "./mail-layout.server";
import { translate } from "../i18n/core";
import { markSent } from "./quotes.server";
import { createShare, hashToken } from "./share.server";
import { publicMessage } from "./errors.server";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * « Envoyer à mon client » (audit architecte du 12/12/2026) : le lien qui vient
 * d'être créé part par e-mail au client du devis, au nom du bureau, avec un
 * mot de l'architecte. Le jeton n'est connu qu'à la création du lien : l'écran
 * le renvoie, le serveur vérifie qu'il est bien le lien actif de ce devis.
 */
export async function sendShareToClient(
  shop: string,
  quoteId: number,
  version: number,
  raw: { url: string; message: FormValue },
) {
  const url = String(raw.url ?? "");
  const token = url.split("/d/")[1]?.split(/[?#]/)[0] ?? "";
  if (!TOKEN.test(token)) throw Error("Lien illisible : créez un nouveau lien.");
  const share = await db.quoteShare.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      quote: { select: { id: true, shop: true, number: true } },
      revision: { select: { state: true, documentMeta: true, publishedNumber: true, version: true } },
    },
  });
  if (
    !share ||
    share.quote.id !== quoteId ||
    share.quote.shop !== shop ||
    share.revokedAt ||
    share.expiresAt < new Date()
  )
    throw Error("Ce lien n'est plus actif : créez un nouveau lien.");
  const state = quoteSchema.parse(JSON.parse(share.revision.state));
  const to = state.email.trim();
  if (!to)
    throw Error("Ajoutez l'e-mail du client dans « Client et conditions », puis renvoyez.");
  if (!(await mailDomainExists(to)))
    throw Error(
      "Cette adresse ne peut pas recevoir d'e-mail : son domaine n'existe pas. Corrigez l'e-mail du client dans « Client et conditions ».",
    );
  const seller: Seller | null = share.revision.documentMeta
    ? JSON.parse(share.revision.documentMeta)
    : null;
  const mail = shareMail({ state, seller, number: share.quote.number, url, message: raw.message });
  const res = await sendMail({
    to: [to],
    ...mail.headers,
    subject: mail.subject,
    tag: `share-send-${share.id}`,
    html: mail.html,
    text: mail.text,
  });
  await audit({
    kind: "share.mail",
    ref: quoteId,
    detail: { share: share.id, sent: res.sent },
  });
  if (!res.sent) throw Error("Le service d'envoi n'a pas répondu.");
  // Test complet du 14/12/2026 : l'écran dit « envoyé à … », pas « copié ».
  await db.quoteShare.updateMany({
    where: { id: share.id, mailedAt: null },
    data: { mailedAt: new Date() },
  });
  await markSent(shop, quoteId, version).catch(() => {});
  return { to };
}

/**
 * E-mail de la proposition, le même pour l'aperçu de « Partager » et l'envoi
 * réel (constat 2 de l'audit du 15/12/2026) : objet, corps et expéditeur.
 */
export function shareMail({
  state,
  seller,
  number,
  url,
  message: rawMessage,
}: {
  state: QuoteState;
  seller: Seller | null;
  number: string | null;
  url: string;
  message: FormValue;
}) {
  const from = seller?.name || "Mikado Deco";
  const message = String(rawMessage ?? "").trim().slice(0, 2000);
  // E-mail dans la langue du client (13/12/2026).
  const lang = state.language ?? "fr";
  const t = (src: string, v?: Record<string, string>) => translate(lang, src, v);
  const greeting = state.firstName.trim()
    ? t("Bonjour {name},", { name: state.firstName.trim() })
    : t("Bonjour,");
  const body = renderMail({
    sender: senderOf(seller),
    lang,
    preheader: t("Votre proposition, à consulter et signer en ligne, sans compte."),
    meta: [number ?? ""].filter(Boolean),
    title: state.project,
    // Test complet du 14/12/2026 : quand l'architecte écrit son mot, il
    // remplace le texte d'accueil (pas de second « Bonjour » ni de seconde
    // signature) ; reste une ligne discrète sous le bouton.
    lead: message ? undefined : `${greeting} ${t("voici votre proposition, à consulter et signer en ligne, sans compte.")}`,
    blocks: [
      ...(message ? [{ kind: "text" as const, text: message }] : []),
      { kind: "button" as const, label: t("Voir la proposition"), href: url },
      {
        kind: "note" as const,
        text: message
          ? t("Signez ou posez une question depuis la page.")
          : t("Une question ? Répondez à cet e-mail."),
      },
    ],
  });
  const headers: Pick<Mail, "fromName" | "replyTo"> = {};
  if (seller?.kind === "firm") headers.fromName = from;
  if (seller?.email) headers.replyTo = seller.email;
  return { from, subject: `${t("Votre proposition")} · ${state.project}`, headers, ...body };
}

/**
 * Aperçu de l'e-mail avant l'envoi, sur la version figée à partager. Le lien
 * réel n'existe qu'à l'envoi : l'aperçu montre une adresse d'exemple.
 */
export async function shareMailPreview(
  shop: string,
  quoteId: number,
  version: number,
  message: FormValue,
  origin: string,
) {
  const r = await db.revision.findFirst({
    where: { quoteId, version, quote: { shop } },
    select: { state: true, documentMeta: true, publishedNumber: true, quote: { select: { number: true } } },
  });
  if (!r?.publishedNumber) throw Error("Figez une version avant de la partager.");
  const state = quoteSchema.parse(JSON.parse(r.state));
  const seller: Seller | null = r.documentMeta ? JSON.parse(r.documentMeta) : null;
  const mail = shareMail({ state, seller, number: r.quote.number, url: `${origin}/d/…`, message });
  return {
    to: state.email.trim(),
    from: mail.from,
    replyTo: seller?.email ?? "",
    subject: mail.subject,
    html: mail.html,
  };
}

/**
 * Page d'un lien remplacé (test complet du 14/12/2026) : le client demande le
 * nouveau lien. Le jeton du nouveau lien n'est pas gardé : c'est l'architecte
 * du devis qui est prévenu et qui l'envoie. Aucune adresse tapée sur la page ;
 * deux demandes par jour et par ancien lien au plus.
 */
export async function askForNewLink(token: string) {
  if (!TOKEN.test(token)) throw Error("Ce lien n'est pas valable.");
  const share = await db.quoteShare.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      quote: { select: { id: true, number: true, status: true } },
      revision: { select: { state: true, publishedNumber: true } },
    },
  });
  if (!share?.replacedAt || ["deleted", "archived"].includes(share.quote.status))
    throw Error("Ce lien n'est pas valable.");
  if (!(await underLimit(`relink:share:${share.id}`, 2, 24 * 60)))
    throw Error("Votre demande est déjà partie. Le nouveau lien vous sera envoyé.");
  const state = quoteSchema.parse(JSON.parse(share.revision.state));
  const to = await quoteRecipient(share.quote.id);
  const t = (src: string, v?: Record<string, string>) => translate(to.lang, src, v);
  const client = [state.firstName, state.lastName].flatMap((s) => s.trim() || []).join(" ") || state.client || t("Votre client");
  // Une réponse va au client, pas à noreply (audit du 15/12/2026).
  const reply: Pick<Mail, "replyTo"> = {};
  if (state.email.trim()) reply.replyTo = state.email.trim();
  const res = await sendMail({
    to: [to.email],
    subject: `${t("Nouveau lien demandé")} · ${share.quote.number || state.project}`,
    tag: `share-relink-${share.id}`,
    ...reply,
    ...renderMail({
      lang: to.lang,
      preheader: t("{client} a ouvert l'ancien lien de « {project} ».", { client, project: state.project }),
      meta: [share.quote.number || ""].filter(Boolean),
      title: t("Nouveau lien demandé"),
      lead: `${t("{client} a ouvert l'ancien lien de « {project} ».", { client, project: state.project })} ${t("Envoyez-le depuis « Partager ».")}`,
      blocks: [{ kind: "button", label: t("Ouvrir le devis"), href: `${appUrl()}/app/quotes/${share.quote.id}` }],
    }),
  });
  await audit({ kind: "share.relink", ref: share.quote.id, detail: { share: share.id, sent: res.sent } });
  if (!res.sent) throw Error("Le message n'a pas pu partir. Réessayez plus tard.");
}

/**
 * « Partager › E-mail » (constat 2) : crée le lien, qui ferme le lien actif,
 * puis l'envoie. Si l'envoi échoue, le nouveau lien reste le seul valable :
 * l'écran le montre à copier et dit si l'ancien est fermé.
 */
export async function createAndSendShare(
  shop: string,
  quoteId: number,
  version: number,
  userId: number | null,
  origin: string,
  message: FormValue,
) {
  const replaced = Boolean(
    await db.quoteShare.findFirst({
      where: { quoteId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    }),
  );
  const { token } = await createShare(shop, quoteId, version, userId, true);
  const url = `${origin}/d/${token}`;
  try {
    const { to } = await sendShareToClient(shop, quoteId, version, { url, message });
    return { sent: true as const, to, url };
  } catch (error) {
    return { sent: false as const, error, url, replaced };
  }
}

/**
 * Lien créé, e-mail refusé (relecture du tour 4, 15/12/2026) : la raison suit
 * en une phrase à elle, sans redire « copiez le lien ». C'est une clé, que
 * l'écran traduit avant de la placer.
 */
export function shareSendFailure(r: { replaced: boolean; error: unknown }) {
  return {
    error: r.replaced
      ? "Le nouveau lien est créé et l’ancien est fermé, mais l’e-mail n’est pas parti. {reason} Copiez le lien ci-dessous."
      : "Le lien est créé, mais l’e-mail n’est pas parti. {reason} Copiez le lien ci-dessous.",
    reason: publicMessage(r.error, "devis"),
  };
}
