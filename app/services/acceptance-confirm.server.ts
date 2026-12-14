import { randomBytes, randomInt } from "node:crypto";
import { orderAddressFields } from "../domain/order-address";
import db from "../db.server";
import {
  CODE_ATTEMPTS,
  CODE_MINUTES,
  CODE_PATTERN,
  cleanCode,
  codeExpiry,
  CONFIRM_SECRET,
  MAX_REQUESTS,
  REQUEST_WINDOW_MINUTES,
  maskEmail,
} from "../domain/acceptance-confirm";
import { audit } from "./audit-log.server";
import { checkAcceptance, recordAcceptance } from "./decision.server";
import { appUrl, sendMail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { formatMoney, formatStamp, translate, type Lang } from "../i18n/core";
import { hashToken, resolveShare } from "./share.server";

/**
 * Constat 23 : un accord ferme ne s'enregistre qu'après un clic sur un lien
 * envoyé à l'adresse du client inscrite sur la révision (choix de Cyril,
 * 06/12/2026). Une personne qui a reçu le lien de la proposition sans avoir
 * accès à cette boîte ne peut ni engager le client ni bloquer son accord :
 * une demande non confirmée ne change rien au devis.
 *
 * Le lien du message ouvre une page avec un bouton : les antivirus de
 * messagerie qui suivent les liens ne confirment donc rien.
 *
 * Depuis le 14/12/2026 (Cyril) : le message porte un code à 6 chiffres que le
 * client tape sur la page, dans la carte de signature, sans changer d'onglet.
 * Les liens des messages déjà envoyés restent valables jusqu'à leur échéance.
 */

/** Empreinte du code, liée à la demande : un code ne vaut que pour elle. */
const codeHash = (tokenHash: string, code: string) => hashToken(`${tokenHash}:${code}`);

const NO_EMAIL =
  "Votre adresse e-mail ne figure pas sur cette proposition : l'accord ferme en ligne demande de la confirmer. Demandez à votre interlocuteur de l'ajouter, ou donnez votre accord de principe avec « Envoyer une remarque sans accepter ».";


/** Adresse masquée à laquelle le lien partira, ou null si la proposition n'en a pas. */
export function confirmTarget(email: string) {
  return email.trim() ? maskEmail(email) : null;
}

/**
 * Premier temps : le client remplit le formulaire. Tout est contrôlé comme pour
 * l'accord lui-même, puis un lien part à son adresse. Rien n'est engagé.
 */
export async function requestAcceptance(
  token: string,
  raw: Record<string, unknown>,
  meta: { ip?: string; agent?: string } = {},
  now = new Date(),
) {
  const { share, input } = await checkAcceptance(token, raw);
  // Messages et e-mail dans la langue du client (13/12/2026).
  const lang: Lang = share.state.language ?? "fr";
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const when = (d: Date) => formatStamp(lang, d);
  if (share.quoteStatus !== "draft") throw Error(t("Cette proposition a déjà reçu une réponse."));
  const email = share.state.email.trim();
  if (!email) throw Error(t(NO_EMAIL));
  const since = new Date(now.getTime() - REQUEST_WINDOW_MINUTES * 60_000);
  const recent = await db.acceptanceRequest.count({
    where: { shareId: share.shareId, createdAt: { gt: since } },
  });
  if (recent >= MAX_REQUESTS) {
    await audit({ kind: "accept.request.limited", ref: share.quoteId, detail: { share: share.shareId } });
    throw Error(
      t(
        "Trop de demandes de confirmation pour cette proposition. Réessayez dans une heure, ou cherchez le message déjà envoyé à {to} (pensez aux indésirables).",
        { to: maskEmail(email) },
      ),
    );
  }
  const secret = randomBytes(32).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = codeExpiry(now, share.expiresAt);
  // Une seule demande ouverte par lien : la plus récente. Un ancien e-mail de
  // confirmation (autres choix, autre remarque, envoyé par quelqu'un d'autre
  // qui a le lien) ne peut plus être cliqué par erreur (audit du 12/12/2026).
  await db.acceptanceRequest.updateMany({
    where: { shareId: share.shareId, usedAt: null, expiresAt: { gt: now } },
    data: { expiresAt: now },
  });
  const req = await db.acceptanceRequest.create({
    data: {
      shareId: share.shareId,
      quoteId: share.quoteId,
      revisionId: share.revisionId,
      tokenHash: hashToken(secret),
      codeHash: codeHash(hashToken(secret), code),
      email,
      payload: JSON.stringify({
        firstName: input.firstName,
        lastName: input.lastName,
        remark: input.remark,
        terms: "on",
        firm: "on",
        choices: JSON.stringify(input.choices),
        // Adresse donnée avec l'accord (13/12/2026), relue à la confirmation.
        ...(input.deliveryAddress ? orderAddressFields(input.deliveryAddress) : {}),
      }),
      ip: (meta.ip || "").slice(0, 100),
      agent: (meta.agent || "").slice(0, 300),
      createdAt: now,
      expiresAt,
    },
  });
  const from = share.seller?.name || "Mikado Deco";
  const who = `${input.firstName} ${input.lastName}`;
  const res = await sendMail({
    to: [email],
    fromName: share.seller?.kind === "firm" ? share.seller.name : undefined,
    ...(share.seller?.email ? { replyTo: share.seller.email } : {}),
    subject: `${t("Votre code de signature : {code}", { code })} · ${share.number}`,
    idempotencyKey: `accept-request-${req.id}`,
    tag: `accept-request-${req.id}`,
    ...renderMail({
      ...(share.seller?.kind === "firm" ? { sender: { name: share.seller.name, email: share.seller.email } } : {}),
      lang,
      preheader: t("Tapez ce code sur la proposition de {from} pour la signer.", { from }),
      meta: [share.number],
      title: t("Votre code de signature"),
      lead: t("Tapez ce code sur la page de la proposition de {from}, au nom de {who}, pour la signer.", { who, from }),
      blocks: [
        { kind: "code", code },
        {
          kind: "note",
          text: t(
            "Valable {minutes} minutes, jusqu'à {date} (heure de Bruxelles). Vous n'êtes pas à l'origine de cette demande ? Ignorez ce message : rien n'est signé sans ce code.",
            { minutes: CODE_MINUTES, date: when(expiresAt) },
          ),
        },
      ],
    }),
  });
  await audit({
    kind: "accept.request",
    ref: share.quoteId,
    detail: { share: share.shareId, request: req.id, sent: res.sent },
  });
  if (!res.sent) {
    // Le secret n'est parti nulle part : la demande est close tout de suite.
    await db.acceptanceRequest.update({ where: { id: req.id }, data: { usedAt: now } });
    throw Error(
      t("Le message de confirmation n'a pas pu partir. Réessayez dans quelques minutes ou contactez {from}.", { from }),
    );
  }
  return { sentTo: maskEmail(email), expiresAt: expiresAt.toISOString() };
}

/** « Renvoyer un code » : la dernière saisie du client, envoyée à nouveau. */
export async function resendCode(token: string, meta: { ip?: string; agent?: string } = {}) {
  const share = await resolveShare(token, false);
  if (share.status !== "open") throw Error("Ce lien n'est plus valable : la proposition ne peut plus être acceptée.");
  const last = await db.acceptanceRequest.findFirst({
    where: { shareId: share.shareId },
    orderBy: { createdAt: "desc" },
    select: { payload: true },
  });
  if (!last) throw Error("Remplissez d'abord le formulaire, puis signez.");
  return requestAcceptance(token, JSON.parse(last.payload), meta);
}

/** Code envoyé et encore valable pour ce lien : la carte attend le code. */
export async function pendingCode(shareId: number, now = new Date()) {
  const req = await db.acceptanceRequest.findFirst({
    where: { shareId, usedAt: null, expiresAt: { gt: now }, codeHash: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { email: true, expiresAt: true },
  });
  return req ? { sentTo: maskEmail(req.email), expiresAt: req.expiresAt.toISOString() } : null;
}

/**
 * Le client tape le code reçu (Cyril, 14/12/2026). La demande ouverte la plus
 * récente du lien est la seule qui compte ; chaque code faux est compté, et la
 * demande se ferme au bout de CODE_ATTEMPTS.
 */
export async function confirmWithCode(
  token: string,
  rawCode: unknown,
  meta: { ip?: string; agent?: string } = {},
) {
  const share = await resolveShare(token, false);
  if (share.status !== "open") throw Error("Ce lien n'est plus valable : la proposition ne peut plus être acceptée.");
  const lang: Lang = share.state.language ?? "fr";
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  const code = cleanCode(rawCode);
  if (!CODE_PATTERN.test(code)) throw Error(t("Tapez les 6 chiffres du code reçu par e-mail."));
  const now = new Date();
  const open = await db.acceptanceRequest.findFirst({
    where: { shareId: share.shareId, usedAt: null, expiresAt: { gt: now }, codeHash: { not: null } },
    orderBy: { createdAt: "desc" },
  });
  const expired = Error(t("Ce code a expiré. Demandez-en un nouveau avec « Signer »."));
  if (!open) throw expired;
  // L'essai est réservé avant la comparaison, en une écriture conditionnelle :
  // des codes envoyés en même temps ne dépassent pas CODE_ATTEMPTS
  // (vérification formelle du 14/12/2026, AttemptsCapped).
  const reserved = await db.acceptanceRequest.updateMany({
    where: { id: open.id, usedAt: null, expiresAt: { gt: now }, attempts: { lt: CODE_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (reserved.count !== 1) throw expired;
  const req = await db.acceptanceRequest.findUniqueOrThrow({ where: { id: open.id } });
  if (codeHash(req.tokenHash, code) !== req.codeHash) {
    const left = CODE_ATTEMPTS - req.attempts;
    if (left <= 0)
      await db.acceptanceRequest.update({ where: { id: req.id }, data: { expiresAt: now } });
    await audit({ kind: "accept.code.wrong", ref: req.quoteId, detail: { share: req.shareId, request: req.id } });
    throw Error(
      left <= 0
        ? t("Trop d'essais : ce code ne vaut plus. Demandez-en un nouveau avec « Signer ».")
        : left === 1
          ? t("Ce code ne correspond pas. Il vous reste 1 essai.")
          : t("Ce code ne correspond pas. Il vous reste {n} essais.", { n: left }),
    );
  }
  return consume(req, token, meta);
}

type Request = NonNullable<Awaited<ReturnType<typeof db.acceptanceRequest.findUnique>>>;

/** La demande devient l'accord, sous le verrou du devis, en une transaction. */
async function consume(
  req: Request,
  token: string,
  meta: { ip?: string; agent?: string },
  invalid = Error("Cette demande n'est pas valable. Recommencez depuis la proposition."),
) {
  const { share, input, f } = await checkAcceptance(token, JSON.parse(req.payload));
  if (req.shareId !== share.shareId) throw invalid;
  if (req.revisionId !== share.revisionId || req.email !== share.state.email.trim())
    throw Error("La proposition a changé depuis votre demande. Recommencez depuis le lien de la proposition.");
  return recordAcceptance(share, input, f, meta, {
    claim: async (tx) => {
      const now = new Date();
      const used = await tx.acceptanceRequest.updateMany({
        where: { id: req.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (used.count !== 1)
        throw Error(
          req.usedAt
            ? "Cette demande a déjà servi."
            : "Cette demande a expiré. Recommencez depuis la proposition.",
        );
      await audit(
        { kind: "accept.confirmed", ref: req.quoteId, detail: { share: req.shareId, request: req.id } },
        tx,
      );
      return { email: req.email, requestedAt: req.createdAt };
    },
  });
}
