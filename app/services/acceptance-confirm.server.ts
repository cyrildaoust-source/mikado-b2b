import { randomBytes } from "node:crypto";
import { orderAddressFields } from "../domain/order-address";
import db from "../db.server";
import {
  CONFIRM_HOURS,
  CONFIRM_SECRET,
  MAX_REQUESTS,
  REQUEST_WINDOW_MINUTES,
  confirmExpiry,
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
 */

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
  const expiresAt = confirmExpiry(now, share.expiresAt);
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
  const href = `${appUrl()}/d/${token}/confirmer/${secret}`;
  const who = `${input.firstName} ${input.lastName}`;
  const res = await sendMail({
    to: [email],
    fromName: share.seller?.kind === "firm" ? share.seller.name : undefined,
    ...(share.seller?.email ? { replyTo: share.seller.email } : {}),
    subject: `${t("Confirmez votre accord")} · ${share.number}`,
    idempotencyKey: `accept-request-${req.id}`,
    tag: `accept-request-${req.id}`,
    ...renderMail({
      ...(share.seller?.kind === "firm" ? { sender: { name: share.seller.name, email: share.seller.email } } : {}),
      lang,
      preheader: t("Un clic pour confirmer votre accord sur la proposition de {from}.", { from }),
      meta: [share.number],
      title: t("Confirmez votre accord."),
      lead: t(
        "Une demande d'accord ferme a été faite au nom de {who} sur la proposition de {from}. Elle n'est enregistrée qu'après votre confirmation.",
        { who, from },
      ),
      blocks: [
        {
          kind: "rows",
          rows: [
            { label: t("Proposition de"), value: from },
            {
              label: t("Référence"),
              value: `${share.number} · ${t("révision R{v}", { v: share.publishedNumber })}`,
            },
            { label: t("Accord au nom de"), value: who },
          ],
        },
        { kind: "button", label: t("Confirmer mon accord"), href },
        {
          kind: "note",
          text: t(
            "Ce lien est valable jusqu'au {date} (heure de Bruxelles), pour une seule confirmation. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : rien n'est engagé.",
            { date: when(expiresAt) },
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
  return { sentTo: maskEmail(email), expiresAt: expiresAt.toISOString(), hours: CONFIRM_HOURS };
}

type Peek =
  | { status: "invalid" | "closed" | "used" | "expired" | "changed" }
  | {
      status: "ready";
      name: string;
      gross: string;
      number: string;
      from: string;
      consumer: boolean;
      lang: Lang;
    };

/** Lecture seule, pour la page ouverte depuis le message : n'engage rien. */
export async function peekConfirmation(token: string, secret: string): Promise<Peek> {
  if (!CONFIRM_SECRET.test(secret)) return { status: "invalid" };
  const share = await resolveShare(token, false);
  const req = await db.acceptanceRequest.findUnique({ where: { tokenHash: hashToken(secret) } });
  if (!req || (share.status === "open" && req.shareId !== share.shareId)) return { status: "invalid" };
  if (share.status !== "open") return { status: "closed" };
  if (req.usedAt) return { status: "used" };
  if (req.expiresAt <= new Date()) return { status: "expired" };
  if (req.revisionId !== share.revisionId || share.quoteStatus !== "draft") return { status: "changed" };
  try {
    const { input, f } = await checkAcceptance(token, JSON.parse(req.payload));
    const lang: Lang = share.state.language ?? "fr";
    return {
      status: "ready",
      lang,
      name: `${input.firstName} ${input.lastName}`,
      gross: `${formatMoney(lang, f.gross)} ${translate(lang, "TVAC")}`,
      number: share.number,
      from: share.seller?.name || "Mikado Deco",
      // Particulier : droit de rétractation sauf sur mesure (textes du 12/12/2026).
      consumer: !share.state.customerVat.trim(),
    };
  } catch {
    return { status: "changed" };
  }
}

/**
 * Second temps : le client a ouvert le message et appuie sur « Confirmer ».
 * Le lien se consomme sous le verrou du devis, dans la transaction de l'accord.
 */
export async function confirmAcceptance(
  token: string,
  secret: string,
  meta: { ip?: string; agent?: string } = {},
) {
  const invalid = Error("Ce lien de confirmation n'est pas valable. Recommencez depuis la proposition.");
  if (!CONFIRM_SECRET.test(secret)) throw invalid;
  const req = await db.acceptanceRequest.findUnique({ where: { tokenHash: hashToken(secret) } });
  if (!req) throw invalid;
  const { share, input, f } = await checkAcceptance(token, JSON.parse(req.payload));
  if (req.shareId !== share.shareId) throw invalid;
  if (req.revisionId !== share.revisionId || req.email !== share.state.email.trim())
    throw Error("La proposition a changé depuis votre demande. Recommencez depuis le lien de la proposition.");
  const decision = await recordAcceptance(share, input, f, meta, {
    claim: async (tx) => {
      const now = new Date();
      const used = await tx.acceptanceRequest.updateMany({
        where: { id: req.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (used.count !== 1)
        throw Error(
          req.usedAt
            ? "Ce lien de confirmation a déjà servi."
            : "Ce lien de confirmation a expiré. Recommencez depuis la proposition : un nouveau lien vous sera envoyé.",
        );
      await audit(
        { kind: "accept.confirmed", ref: req.quoteId, detail: { share: req.shareId, request: req.id } },
        tx,
      );
      return { email: req.email, requestedAt: req.createdAt };
    },
  });
  return decision;
}
