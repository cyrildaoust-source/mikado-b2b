import type { Lang } from "../i18n/core";
import { createHash, randomBytes } from "node:crypto";
import db from "../db.server";
import { acceptedLines, withAcceptance, type AcceptanceRecord, type AcceptedLine } from "../domain/acceptance-pdf";
import { endOfBrusselsDay, quoteSchema, reference, validityFrom, type QuoteState } from "../domain/quote";
import { withOrderAddress } from "../domain/order-address";
import { formatIban } from "../domain/firm-legal";
import { transferFor } from "./payment-transfer.server";
import { readChoices } from "../domain/proposal";
import type { Seller } from "../domain/seller";
import { requireCommitRight, requireVerifiedIdentity } from "./identity.server";
import { officeOwnerId } from "./office.server";
import { isReleased, LIVE_DECISION_STATUS } from "../domain/quote-status";

/**
 * Lien en ligne d'un devis. Le jeton (32 octets aléatoires) n'est jamais
 * enregistré : la base garde son empreinte SHA-256. Un seul lien actif par
 * devis ; en créer un nouveau retire l'ancien. Le lien montre toujours la même
 * révision figée, donc les mêmes prix, alternatives et options comprises.
 */
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Un devis vaut un mois au plus après son émission (Cyril, 26/11/2026). */
export const SHARE_MAX_DAYS = 31;

/**
 * Fin du jour de validité imprimé, 23 h 59 heure de Bruxelles, jamais au-delà
 * du même jour le mois suivant l'émission (constat 30 : une seule échéance,
 * la même pour le PDF, le lien et le serveur).
 */
export function shareExpiry(validity: string, issuedAt: Date, now = new Date()) {
  const capDay = validityFrom(issuedAt);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(validity) && validity < capDay ? validity : capDay;
  const end = endOfBrusselsDay(day);
  if (!Number.isFinite(end.getTime()) || end <= now)
    throw Error(
      "La validité de ce devis est passée. Figez une nouvelle version : elle vaut un mois.",
    );
  return end;
}

export async function createShare(
  shop: string,
  quoteId: number,
  version: number,
  userId: number | null,
  /**
   * false : refuser si un lien encore valable existe (l'écran demande d'abord
   * de confirmer le remplacement, constat 21). Omis : remplacer sans question.
   */
  replace?: boolean,
) {
  await requireVerifiedIdentity(userId);
  await requireCommitRight(userId);
  const token = randomBytes(32).toString("base64url");
  const share = await db.$transaction(async (tx) => {
    // Constat 69 : même verrou que l'accord du client. Un lien qui en remplace
    // un autre attend la fin d'une signature en cours, puis trouve le devis
    // accepté (vérification formelle du 14/12/2026).
    await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${quoteId} FOR UPDATE`;
    const q = await tx.quote.findFirst({
      where: { id: quoteId, shop, version, status: "draft" },
      select: { id: true },
    });
    if (!q) throw Error("Ce devis a changé. Rechargez la page.");
    const r = await tx.revision.findUnique({
      where: { quoteId_version: { quoteId, version } },
      select: {
        id: true,
        state: true,
        publishedNumber: true,
        pdfGeneratedAt: true,
        issuedAt: true,
      },
    });
    if (!r?.publishedNumber || !r.pdfGeneratedAt)
      throw Error("Figez une version avant de la partager.");
    if (replace === false) {
      const live = await tx.quoteShare.findFirst({
        where: { quoteId, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (live)
        throw Error(
          "Un lien est déjà actif. Confirmez son remplacement : l’ancien cessera de fonctionner pour votre client.",
        );
    }
    const state = quoteSchema.parse(JSON.parse(r.state));
    const expiresAt = shareExpiry(state.validity, r.issuedAt ?? new Date());
    const now = new Date();
    await tx.quoteShare.updateMany({
      where: { quoteId, revokedAt: null },
      data: { revokedAt: now, replacedAt: now },
    });
    return tx.quoteShare.create({
      data: {
        quoteId,
        revisionId: r.id,
        tokenHash: hashToken(token),
        createdById: userId,
        expiresAt,
      },
    });
  });
  return { token, expiresAt: share.expiresAt };
}

export async function revokeShares(shop: string, quoteId: number) {
  const q = await db.quote.findFirst({ where: { id: quoteId, shop }, select: { id: true } });
  if (!q) throw Error("Devis introuvable.");
  // Constat 69 : même verrou que l'accord du client.
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${quoteId} FOR UPDATE`;
    await tx.quoteShare.updateMany({
      where: { quoteId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
}

/**
 * Note le premier « Copier le lien » du lien actif (constat 21). Copier vaut
 * envoi (constat 2, 15/12/2026) : la version du lien passe « envoyée », pour
 * qu'un lien collé dans une messagerie compte dans « En attente du client ».
 */
export async function markShareCopied(shop: string, quoteId: number) {
  const q = await db.quote.findFirst({ where: { id: quoteId, shop }, select: { id: true } });
  if (!q) throw Error("Devis introuvable.");
  const now = new Date();
  await db.quoteShare.updateMany({
    where: { quoteId, revokedAt: null, copiedAt: null },
    data: { copiedAt: now },
  });
  const live = await db.quoteShare.findFirst({
    where: { quoteId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { revisionId: true },
  });
  if (live)
    await db.revision.updateMany({
      where: { id: live.revisionId, sentAt: null },
      data: { sentAt: now },
    });
}

/** Lien actif d'un devis, pour l'écran de l'architecte (sans le jeton). */
export async function activeShare(quoteId: number) {
  const include = { revision: { select: { version: true, publishedNumber: true } } };
  const s =
    (await db.quoteShare.findFirst({
      where: { quoteId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      include,
    })) ??
    // Audit du 12/12 : sans lien actif, le dernier lien fermé par une nouvelle
    // révision, pour dire à l'architecte que son client ne peut plus l'accepter.
    (await db.quoteShare.findFirst({
      where: { quoteId },
      orderBy: { createdAt: "desc" },
      include,
    }));
  if (!s || (s.revokedAt && !s.replacedAt)) return null;
  return {
    /** Fermé par une révision plus récente : le client y lit qu'elle est remplacée. */
    replaced: !!s.revokedAt,
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    expired: s.expiresAt <= new Date(),
    copiedAt: s.copiedAt?.toISOString() ?? null,
    mailedAt: s.mailedAt?.toISOString() ?? null,
    views: s.views,
    lastViewedAt: s.lastViewedAt?.toISOString() ?? null,
    version: s.revision.version,
    publishedNumber: s.revision.publishedNumber,
  };
}
export type ActiveShare = NonNullable<Awaited<ReturnType<typeof activeShare>>>;

/**
 * Révision derrière un lien, ou null si le lien est inconnu, retiré, expiré, ou
 * si le devis n'est plus ouvert. Les causes ne sont pas distinguées pour un
 * jeton inconnu ; un lien connu mais clos le dit au client.
 */
export async function resolveShare(token: string, count = true) {
  if (!TOKEN.test(token)) return { status: "unknown" as const };
  const s = await db.quoteShare.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      quote: {
        select: { id: true, number: true, status: true, createdAt: true },
      },
      revision: {
        select: {
          state: true,
          publishedNumber: true,
          issuedAt: true,
          documentMeta: true,
        },
      },
    },
  });
  if (!s) return { status: "unknown" as const };
  const seller: Seller | null = s.revision.documentMeta
    ? JSON.parse(s.revision.documentMeta)
    : null;
  if (s.quote.status === "deleted" || s.quote.status === "archived")
    return { status: "closed" as const, seller, replaced: null };
  if (s.revokedAt)
    return {
      status: "closed" as const,
      seller,
      replaced: s.replacedAt ? await replacement(s.quote.id, s.revision.publishedNumber) : null,
    };
  if (s.expiresAt <= new Date()) return { status: "expired" as const, seller };
  if (count) {
    const now = new Date();
    await db.quoteShare.update({
      where: { id: s.id },
      data: {
        views: { increment: 1 },
        lastViewedAt: now,
        firstViewedAt: s.firstViewedAt ?? now,
      },
    });
  }
  return {
    status: "open" as const,
    seller,
    shareId: s.id,
    quoteId: s.quote.id,
    revisionId: s.revisionId,
    quoteStatus: s.quote.status,
    expiresAt: s.expiresAt,
    number: s.quote.number || reference(s.quote.id, s.quote.createdAt),
    publishedNumber: s.revision.publishedNumber || 1,
    issuedAt: s.revision.issuedAt,
    state: quoteSchema.parse(JSON.parse(s.revision.state)),
  };
}

/**
 * Ce qu'un lien remplacé dit au client (audit du 12/12) : la révision qu'il
 * montrait et la plus récente figée depuis. Jamais le nouveau lien lui-même :
 * l'architecte choisit à qui il l'envoie.
 */
async function replacement(quoteId: number, shown: number | null) {
  const last = await db.revision.aggregate({
    where: { quoteId },
    _max: { publishedNumber: true },
  });
  const current = last._max.publishedNumber ?? null;
  return {
    shown: shown ?? null,
    current: current && shown && current > shown ? current : null,
  };
}

/** PDF de la révision derrière un lien ouvert, sans compter de visite. */
export async function sharePdf(token: string) {
  if (!TOKEN.test(token)) return null;
  const s = await db.quoteShare.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      revokedAt: true,
      expiresAt: true,
      quote: { select: { id: true, number: true, status: true, createdAt: true } },
      revision: { select: { id: true, pdf: true, publishedNumber: true } },
    },
  });
  if (!s || s.revokedAt || s.expiresAt <= new Date() || ["deleted", "archived"].includes(s.quote.status))
    return null;
  if (!s.revision.pdf) return null;
  // Après l'acceptation, le client télécharge le PDF signé.
  return (
    (await clientSignedPdf(s.quote, s.revision)) ?? {
      bytes: Buffer.from(s.revision.pdf),
      name: `${number(s.quote)}-R${s.revision.publishedNumber}.pdf`,
    }
  );
}

const number = (q: { id: number; number: string | null; createdAt: Date }) =>
  q.number || reference(q.id, q.createdAt);

/**
 * Exemplaire signé remis au client (lien et reçu par e-mail) : sans IP ni
 * agent (constat 24). Null sans accord en cours sur cette révision.
 */
export async function clientSignedPdf(
  quote: { id: number; number: string | null; createdAt: Date },
  revision: { id: number; pdf: Uint8Array | null; publishedNumber: number | null },
) {
  if (!revision.pdf) return null;
  const accepted = await acceptanceForRevision(quote.id, revision.id);
  if (!accepted) return null;
  const n = number(quote);
  const version = revision.publishedNumber || 1;
  const signed = await withAcceptance(revision.pdf, {
    ...accepted,
    number: n,
    version,
    shared: true,
  });
  return {
    bytes: Buffer.from(await withTerms(signed, quote.id, revision.id)),
    name: `${n}-R${version}-signe.pdf`,
  };
}

/**
 * PDF d'une version téléchargé par l'architecte : une révision acceptée par le
 * client garde sa page d'acceptation. `accepted` dit s'il y en a une, et si
 * c'est une commande directe, pour le nom du fichier.
 */
export async function withAcceptanceFor(
  quoteId: number,
  version: number,
  bytes: Uint8Array,
  number: string,
) {
  const revision = await db.revision.findUnique({
    where: { quoteId_version: { quoteId, version } },
    select: { id: true, publishedNumber: true },
  });
  const accepted = revision && (await acceptanceForRevision(quoteId, revision.id));
  if (!accepted) return { bytes, accepted: null };
  return {
    bytes: await withAcceptance(bytes, {
      ...accepted,
      number,
      version: revision.publishedNumber || version,
    }),
    accepted: { direct: accepted.direct },
  };
}

/**
 * Conditions générales de vente du bureau, figées à la signature, ajoutées à
 * la fin de l'exemplaire signé. Un PDF illisible n'empêche pas la remise.
 */
async function withTerms(signed: Uint8Array, quoteId: number, revisionId: number) {
  const d = await db.quoteDecision.findFirst({
    where: { quoteId, revisionId, status: LIVE_DECISION_STATUS },
    orderBy: { acceptedAt: "desc" },
    select: { termsPdf: true },
  });
  if (!d?.termsPdf) return signed;
  try {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(signed);
    const terms = await PDFDocument.load(d.termsPdf);
    const pages = await doc.copyPages(terms, terms.getPageIndices());
    for (const page of pages) doc.addPage(page);
    return await doc.save();
  } catch (e) {
    console.error("Conditions de vente non jointes", e);
    return signed;
  }
}

const acceptanceSelect = {
  id: true,
  direct: true,
  deliveryAddress: true,
  requestedAt: true,
  confirmedEmail: true,
  billing: true,
  clientFirstName: true,
  clientLastName: true,
  acceptedAt: true,
  acceptedIp: true,
  termsAccepted: true,
  firmOrder: true,
  remark: true,
  net: true,
  tax: true,
  gross: true,
  architectName: true,
  architectSignedAt: true,
  choices: true,
  revision: { select: { state: true, issuedAt: true, documentMeta: true } },
} as const;

/** Décision en cours (non rouverte) sur cette révision, s'il y en a une. */
export async function acceptanceForRevision(quoteId: number, revisionId: number) {
  const d = await db.quoteDecision.findFirst({
    where: { quoteId, revisionId, status: LIVE_DECISION_STATUS },
    orderBy: { acceptedAt: "desc" },
    select: acceptanceSelect,
  });
  if (!d) return null;
  const { choices, revision, id, deliveryAddress, ...rest } = d;
  let seller: Seller | null = null;
  try {
    seller = revision.documentMeta ? JSON.parse(revision.documentMeta) : null;
  } catch {
    seller = null;
  }
  // Constat 31 : la sélection acceptée, depuis la révision figée et les choix.
  let lines: AcceptedLine[] = [];
  let consumer = false;
  let lang: Lang = "fr";
  let delivery: string[] = [];
  let payment: AcceptanceRecord["payment"] = null;
  try {
    const state = quoteSchema.parse(JSON.parse(revision.state));
    lines = acceptedLines(state, JSON.parse(choices));
    consumer = !state.customerVat.trim();
    lang = state.language;
    delivery = addressLines(withOrderAddress(state, deliveryAddress).shipping, lang);
    const t = d.direct ? null : transferFor({ id, gross: d.gross }, state, seller);
    payment = t
      ? { label: t.label, amount: t.amount, name: t.name, iban: formatIban(t.iban), reference: t.reference }
      : null;
  } catch {
    lines = [];
  }
  return { ...rest, lines, issuedAt: revision.issuedAt, seller, consumer, lang, delivery, payment };
}

/** Adresse de livraison en lignes, pays en toutes lettres ; vide si inconnue. */
function addressLines(a: QuoteState["shipping"], lang: Lang) {
  if (!a.address1.trim()) return [];
  let country = a.countryCode;
  try {
    country = new Intl.DisplayNames([lang], { type: "region" }).of(a.countryCode) || a.countryCode;
  } catch {}
  return [
    a.company,
    [a.firstName, a.lastName].filter(Boolean).join(" "),
    a.address1,
    a.address2,
    [a.zip, a.city].filter(Boolean).join(" "),
    country,
  ]
    .map((l) => (l || "").trim())
    .filter(Boolean);
}

/**
 * CGV en PDF du bureau derrière un lien ouvert : celles figées avec l'accord
 * s'il y en a un, sinon celles du bureau aujourd'hui.
 */
export async function shareTerms(quoteId: number, revisionId: number) {
  const d = await db.quoteDecision.findFirst({
    where: { ...current(quoteId, revisionId), termsPdf: { not: null } },
    orderBy: { acceptedAt: "desc" },
    select: { termsPdf: true },
  });
  if (d?.termsPdf) return d.termsPdf;
  const office = await quoteOffice(quoteId);
  if (!office) return null;
  const f = await db.firmProfile.findUnique({
    where: { userId: office },
    select: { salesTermsPdf: true },
  });
  return f?.salesTermsPdf ?? null;
}

/** Comme shareTerms, sans charger le fichier : y en a-t-il ? */
export async function hasShareTerms(quoteId: number, revisionId: number) {
  const frozen = await db.quoteDecision.count({
    where: { ...current(quoteId, revisionId), termsPdf: { not: null } },
  });
  if (frozen) return true;
  const office = await quoteOffice(quoteId);
  if (!office) return false;
  const n = await db.firmProfile.count({
    where: { userId: office, salesTermsPdf: { not: null } },
  });
  return n > 0;
}

const current = (quoteId: number, revisionId: number) => ({
  quoteId,
  revisionId,
  status: LIVE_DECISION_STATUS,
});

async function quoteOffice(quoteId: number) {
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { ownerId: true } });
  return q?.ownerId ? officeOwnerId(q.ownerId) : null;
}
