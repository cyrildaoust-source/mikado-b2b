import { formatMoney, translate, translator, type Lang } from "../i18n/core";
import { offerFingerprint } from "../domain/offer-drift";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { assertFrozenPricesTrusted } from "./price-source.server";
import type { Admin } from "./shopify-api.server";
import { quoteRecipient } from "./recipient.server";
import { requireCommitRight, requireVerifiedIdentity } from "./identity.server";
import { proDepositFor } from "./pro-deposit.server";
import type { ProDeposit } from "../domain/pro-deposit";
import { audit } from "./audit-log.server";
import db from "../db.server";
import {
  fiscalTotals,
  missingEssentials,
  money,
  needsDeliveryAddress,
} from "../domain/quote";
import {
  readOrderAddress,
  withOrderAddress,
  type OrderAddress,
} from "../domain/order-address";
import { applyChoices, initialChoices, type Choices } from "../domain/proposal";
import { quoteSchema } from "../domain/quote";
import { proBilling } from "../domain/pro";
import { acceptedLines } from "../domain/acceptance-pdf";
import { architectStatus } from "./classes.server";
import { resolveShare, shareExpiry } from "./share.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import "./client-notice.server";
import {
  deliver,
  deliverOnce,
  enqueueMail,
  registerMail,
} from "./outbox.server";
import { renderMail, type MailRow } from "./mail-layout.server";
import {
  adjustCredit,
  applyCredit,
  creditPlan,
  lockReferral,
  referralExclusion,
} from "./referral.server";
import { referralEnd } from "../domain/referral";
import { invoiceBalance, netAfterCredits } from "../domain/invoice-balance";
import { withFullName } from "../domain/person";
import { getTermsPdf } from "./firm.server";

/**
 * Adresse donnée à la commande (13/12/2026) : reportée dans le devis de
 * travail s'il n'en avait pas, pour la facturation, la commande Shopify et
 * une prochaine version. La révision figée (PDF signé) ne change pas.
 */
async function fillQuoteAddress(
  tx: Prisma.TransactionClient,
  quoteId: number,
  address: OrderAddress | null | undefined,
) {
  if (!address) return;
  const q = await tx.quote.findUnique({ where: { id: quoteId }, select: { state: true } });
  if (!q) return;
  const parsed = quoteSchema.safeParse(JSON.parse(q.state));
  if (!parsed.success) return;
  const next = withOrderAddress(parsed.data, JSON.stringify(address));
  if (next !== parsed.data)
    await tx.quote.update({ where: { id: quoteId }, data: { state: JSON.stringify(next) } });
}

/** Délai de contresignature de l'architecte (Cyril, 26/11/2026). */
export const SIGN_HOURS = 48;

const choicesSchema = z.object({
  groups: z.record(z.string().max(100), z.string().max(100)).default({}),
  options: z.record(z.string().max(100), z.boolean()).default({}),
});

export const acceptSchema = z.object({
  firstName: z.string().trim().min(1, "Indiquez votre prénom.").max(80),
  lastName: z.string().trim().min(1, "Indiquez votre nom.").max(80),
  terms: z.literal("on", {
    error: "Cochez les conditions générales de vente.",
  }),
  firm: z.literal("on", {
    error: "Cochez la commande ferme.",
  }),
  remark: z.string().trim().max(2000).default(""),
  choices: z
    .string()
    .max(20000)
    .transform((raw, ctx) => {
      try {
        return choicesSchema.parse(JSON.parse(raw || "{}"));
      } catch {
        ctx.addIssue({ code: "custom", message: "Choix illisibles." });
        return z.NEVER;
      }
    }),
});

type OpenShare = Extract<Awaited<ReturnType<typeof resolveShare>>, { status: "open" }>;
export type AcceptInput = z.infer<typeof acceptSchema> & {
  /** Adresse donnée avec l'accord, quand le devis n'en avait pas (13/12/2026). */
  deliveryAddress?: OrderAddress | null;
};

/**
 * Contrôles de l'accord ferme avant toute écriture : lien ouvert, conditions
 * essentielles présentes, formulaire complet, montants calculables.
 */
export async function checkAcceptance(token: string, raw: Record<string, unknown>) {
  const share = await resolveShare(token, false);
  if (share.status !== "open")
    throw Error(
      "Lien périmé : acceptation impossible.",
    );
  // Constat 29 : sans conditions essentielles, pas d'accord ferme, même par
  // requête directe. Le client peut répondre par une remarque (accord de principe).
  const missing = missingEssentials(share.state);
  if (missing.length)
    throw Error(
      `Cette proposition ne peut pas encore être acceptée ferme : ${missing.join(", ")} reste${missing.length > 1 ? "nt" : ""} à confirmer. Donnez votre accord de principe avec une remarque ; votre interlocuteur vous enverra la version complète.`,
    );
  // Adresse de livraison absente du devis : le client la donne ici
  // (Cyril, 13/12/2026). OrderAddressError nomme le champ à corriger.
  const deliveryAddress = needsDeliveryAddress(share.state)
    ? readOrderAddress(raw)
    : null;
  const input: AcceptInput = { ...acceptSchema.parse(raw), deliveryAddress };
  const chosen = applyChoices(share.state, input.choices);
  const f = fiscalTotals(chosen);
  if (!f.complete)
    throw Error("Cette proposition ne peut pas être acceptée en ligne.");
  return { share, input, f };
}

/**
 * Enregistre l'accord. La route publique n'y arrive qu'après le lien de
 * confirmation envoyé au client (constat 23, acceptance-confirm.server.ts).
 * Les montants sont refaits ici, sur la révision figée et les choix reçus ;
 * la première décision l'emporte (le devis passe de draft à accepted en une
 * seule écriture).
 */
export async function acceptProposal(
  token: string,
  raw: Record<string, unknown>,
  meta: { ip?: string; agent?: string; admin?: Admin | null } = {},
) {
  const { share, input, f } = await checkAcceptance(token, raw);
  return recordAcceptance(share, input, f, meta);
}

export async function recordAcceptance(
  share: OpenShare,
  input: AcceptInput,
  f: { net: number; tax: number; gross: number },
  meta: { ip?: string; agent?: string },
  confirm?: {
    /** Dans la transaction, sous le verrou du devis, avant l'écriture. */
    claim: (tx: Prisma.TransactionClient) => Promise<{ email: string; requestedAt: Date }>;
  },
) {
  const now = new Date();
  const keys: string[] = [];
  const decision = await db.$transaction(async (tx) => {
    // Constat 69 : retrait et accord se sérialisent sur le devis ; le lien est
    // relu sous verrou, une révocation ou une expiration acquise l'emporte.
    const s0 = await tx.quoteShare.findUniqueOrThrow({
      where: { id: share.shareId },
      select: { quoteId: true },
    });
    await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${s0.quoteId} FOR UPDATE`;
    const s = await tx.quoteShare.findUniqueOrThrow({
      where: { id: share.shareId },
      select: {
        quoteId: true,
        revisionId: true,
        revokedAt: true,
        expiresAt: true,
      },
    });
    if (s.revokedAt || s.expiresAt <= new Date())
      throw Error(
        "Lien périmé : acceptation impossible.",
      );
    const confirmed = confirm ? await confirm.claim(tx) : null;
    const moved = await tx.quote.updateMany({
      where: { id: s.quoteId, status: "draft" },
      data: { status: "accepted" },
    });
    if (moved.count !== 1)
      throw Error("Cette proposition a déjà reçu une réponse.");
    // CGV du bureau figées avec l'accord : un remplacement ultérieur ne change
    // pas ce que le client a signé.
    const owner = await tx.quote.findUnique({
      where: { id: s.quoteId },
      select: { ownerId: true },
    });
    const terms = owner?.ownerId ? await getTermsPdf(owner.ownerId) : null;
    const created = await tx.quoteDecision.create({
      data: {
        quoteId: s.quoteId,
        termsPdf: terms ? Buffer.from(terms.data) : null,
        revisionId: s.revisionId,
        shareId: share.shareId,
        choices: JSON.stringify(input.choices),
        remark: input.remark,
        clientFirstName: input.firstName,
        clientLastName: input.lastName,
        deliveryAddress: input.deliveryAddress
          ? JSON.stringify(input.deliveryAddress)
          : null,
        acceptedAt: now,
        acceptedIp: (meta.ip || "").slice(0, 100),
        acceptedAgent: (meta.agent || "").slice(0, 300),
        termsAccepted: true,
        firmOrder: true,
        net: f.net,
        tax: f.tax,
        gross: f.gross,
        deadline: new Date(now.getTime() + SIGN_HOURS * 3600_000),
        ...(confirmed
          ? { confirmedEmail: confirmed.email, requestedAt: confirmed.requestedAt }
          : {}),
      },
    });
    await fillQuoteAddress(tx, s.quoteId, input.deliveryAddress);
    // Constat 90 : les avis naissent avec la décision, puis partent ou sont repris.
    // Constat 35 : reçu au client, PDF signé joint.
    keys.push(
      await enqueueMail(tx, "accepted-architect", created.id),
      await enqueueMail(tx, "client-accepted", created.id),
    );
    return created;
  });
  for (const k of keys) await deliver(k);
  return decision;
}

export const directOrderSchema = z.object({
  firstName: z.string().trim().min(1, "Indiquez votre prénom.").max(80),
  lastName: z.string().trim().min(1, "Indiquez votre nom.").max(80),
  terms: z.literal("on", {
    error: "Cochez la case des conditions générales de vente pour commander.",
  }),
  firm: z.literal("on", {
    error: "Cochez la case de commande ferme pour commander.",
  }),
  remark: z.string().trim().max(2000).default(""),
});

/**
 * Révision prête à commander : la version en cours du devis, figée avec son
 * PDF, telle que l'architecte l'a composée (alternative retenue, options
 * cochées). Rend aussi ce que Mikado Deco lui facturera, au prix pro.
 */
async function directOrderBasis(
  shop: string,
  quoteId: number,
  version: number,
  userId: number,
  admin: Admin | null = null,
) {
  const q = await db.quote.findFirst({
    where: { id: quoteId, shop },
    select: {
      version: true,
      status: true,
      ownerId: true,
      owner: { select: { role: true, house: true } },
    },
  });
  if (!q) throw Error("Devis introuvable.");
  // Commande directe : l'architecte, sur ses propres devis. Ni Mikado Deco ni
  // le compte boutique, dont les devis sont facturés au client.
  if (q.owner?.role !== "architect" || q.owner.house || q.ownerId !== userId)
    throw Error("Seul l'architecte du devis peut le commander directement.");
  if (q.status !== "draft") throw Error("Ce devis a déjà reçu une réponse.");
  if (q.version !== version)
    throw Error("Ce devis a changé. Rechargez la page.");
  const r = await db.revision.findUnique({
    where: { quoteId_version: { quoteId, version } },
    select: {
      id: true,
      state: true,
      publishedNumber: true,
      pdfGeneratedAt: true,
      pricesVerifiedAt: true,
      issuedAt: true,
      debtor: true,
    },
  });
  if (!r?.publishedNumber || !r.pdfGeneratedAt)
    throw Error("Préparez le PDF de cette version avant de commander.");
  if (r.debtor === "direct")
    throw Error(
      "Cette version a été émise pour être facturée au client : préparez une nouvelle version.",
    );
  const state = quoteSchema.parse(JSON.parse(r.state));
  // Constat 67 : même échéance que le lien client. Une offre expirée ne se
  // commande plus ; une nouvelle version recalcule et se confirme.
  try {
    shareExpiry(state.validity, r.issuedAt ?? new Date(0));
  } catch {
    throw Error(
      "Cette version n'est plus valable : préparez une nouvelle version (prix recalculés) avant de commander.",
    );
  }
  // Constat 66 : version figée avant la vérification des prix, relue ici.
  if (!r.pricesVerifiedAt) await assertFrozenPricesTrusted(admin, state);
  const choices = initialChoices(state);
  const chosen = applyChoices(state, choices);
  const f = fiscalTotals(chosen);
  if (!f.complete)
    throw Error(
      "Ce devis a des prix à confirmer : il ne peut pas encore être commandé.",
    );
  const st = await architectStatus(shop, userId);
  const billing = {
    kind: "architect" as const,
    className: st?.current?.name ?? null,
    ...proBilling(chosen, st?.current?.discount ?? 0),
  };
  return {
    revisionId: r.id,
    publishedNumber: r.publishedNumber,
    choices,
    f,
    billing,
    // Adresse de livraison à demander en commandant (13/12/2026).
    needsAddress: needsDeliveryAddress(state),
  };
}

/**
 * Empreinte de l'offre chiffrée montrée à l'architecte (constat 75) : montants
 * pro, livraison, TVA, acompte et statut. Le formulaire la renvoie ; si le
 * serveur recalcule autre chose au clic, rien n'est engagé.
 */
export function offerSeal(x: Record<string, unknown>) {
  const keys = [
    "net",
    "tax",
    "gross",
    "merchandisePro",
    "delivery",
    "discount",
    "className",
    "deposit",
  ];
  const pick = Object.fromEntries(keys.map((k) => [k, x[k] ?? null]));
  return createHash("sha256")
    .update(JSON.stringify(pick))
    .digest("hex")
    .slice(0, 32);
}

/**
 * Ce que l'architecte verra avant de commander : montant facturé par Mikado
 * Deco au prix pro. Null quand la commande directe n'est pas ouverte.
 */
export async function directOrderPreview(
  shop: string,
  quoteId: number,
  version: number,
  userId: number | null,
  admin: Admin | null = null,
) {
  if (!userId) return null;
  try {
    const b = await directOrderBasis(shop, quoteId, version, userId, admin);
    const shown = { ...b.billing, deposit: proDepositFor(b.billing.net) };
    return {
      publishedNumber: b.publishedNumber,
      needsAddress: b.needsAddress,
      ...shown,
      seal: offerSeal(shown),
    };
  } catch {
    return null;
  }
}
export type DirectOrderPreview = NonNullable<
  Awaited<ReturnType<typeof directOrderPreview>>
>;

/**
 * Commande directe (Cyril, 03/12/2026) : l'architecte commande lui-même la
 * révision figée, sans faire signer son client. Il coche les deux mêmes cases
 * que le client (conditions générales, commande ferme). La décision naît
 * contresignée : elle passe directement dans « À facturer », au prix pro. Le
 * lien client est retiré, pour qu'une acceptation ne vienne pas s'y ajouter.
 */
export async function orderDirect(
  shop: string,
  quoteId: number,
  version: number,
  actor: Actor,
  raw: Record<string, unknown>,
  meta: { ip?: string; agent?: string; admin?: Admin | null } = {},
) {
  if (!actor || actor.role !== "architect")
    throw Error("Seul l'architecte du devis peut le commander directement.");
  const input = directOrderSchema.parse(raw);
  const b = await directOrderBasis(
    shop,
    quoteId,
    version,
    actor.id,
    meta.admin ?? null,
  );
  const deliveryAddress = b.needsAddress ? readOrderAddress(raw) : null;
  await requireVerifiedIdentity(actor.id);
  await requireCommitRight(actor.id);
  // Constat 75 : l'engagement porte sur le montant affiché, rien d'autre.
  const shown = { ...b.billing, deposit: proDepositFor(b.billing.net) };
  if (String(raw.seal ?? "") !== offerSeal(shown))
    throw Error(
      `Le montant a changé depuis l'affichage : ${money(b.billing.net)} HTVA au prix pro, acompte ${money(shown.deposit.amount)}. Rechargez la page, vérifiez le récapitulatif et confirmez à nouveau.`,
    );
  const now = new Date();
  const name = `${input.firstName} ${input.lastName}`;
  const keys: string[] = [];
  const decision = await db.$transaction(async (tx) => {
    const moved = await tx.quote.updateMany({
      where: { id: quoteId, shop, version, status: "draft" },
      data: { status: "accepted" },
    });
    if (moved.count !== 1)
      throw Error(
        "Ce devis a changé ou a déjà reçu une réponse. Rechargez la page.",
      );
    await tx.quoteShare.updateMany({
      where: { quoteId, revokedAt: null },
      data: { revokedAt: now },
    });
    const created = await tx.quoteDecision.create({
      data: {
        quoteId,
        revisionId: b.revisionId,
        status: "signed",
        direct: true,
        choices: JSON.stringify(b.choices),
        remark: input.remark,
        clientFirstName: input.firstName,
        clientLastName: input.lastName,
        acceptedAt: now,
        acceptedIp: (meta.ip || "").slice(0, 100),
        acceptedAgent: (meta.agent || "").slice(0, 300),
        termsAccepted: true,
        firmOrder: true,
        deliveryAddress: deliveryAddress ? JSON.stringify(deliveryAddress) : null,
        net: b.f.net,
        tax: b.f.tax,
        gross: b.f.gross,
        deadline: now,
        architectName: name,
        architectUserId: actor.id,
        architectSignedAt: now,
        // Acompte figé avec le montant affiché (audit du 12/12).
        billing: JSON.stringify(shown),
      },
    });
    await fillQuoteAddress(tx, quoteId, deliveryAddress);
    keys.push(await enqueueMail(tx, "direct-mikado", created.id));
    return created;
  });
  for (const k of keys) await deliver(k);
  return decision;
}

/** Dernière décision non rouverte d'un devis, pour l'écran du devis. */
export async function currentDecision(quoteId: number) {
  const d = await db.quoteDecision.findFirst({
    where: { quoteId, status: { notIn: ["reopened", "cancelled"] } },
    orderBy: { acceptedAt: "desc" },
    include: { revision: { select: { state: true, publishedNumber: true } } },
  });
  if (!d) return null;
  const b = readBilling(d.billing);
  const accepted = quoteSchema.parse(JSON.parse(d.revision.state));
  const use =
    d.status === "invoiced" || d.status === "signed"
      ? await db.referralCreditUse.findFirst({
          where: { decisionId: d.id, cancelledAt: null },
          select: { amount: true },
        })
      : null;
  return {
    /** Constat 32 : la vente finale acceptée, ligne par ligne, en lecture seule. */
    lines: acceptedLines(accepted, JSON.parse(d.choices)),
    /** Révision acceptée (R1, R2…) et empreinte de son offre (offer-drift.ts). */
    publishedNumber: d.revision.publishedNumber,
    offer: offerFingerprint(accepted),
    id: d.id,
    status: d.status,
    direct: d.direct,
    /** Montant HTVA facturé par Mikado Deco, figé à la contresignature. */
    billedNet: b?.kind === "architect" ? b.net : null,
    clientName: `${d.clientFirstName} ${d.clientLastName}`,
    remark: d.remark,
    termsAccepted: d.termsAccepted,
    firmOrder: d.firmOrder,
    acceptedAt: d.acceptedAt.toISOString(),
    deadline: d.deadline.toISOString(),
    late: d.status === "accepted" && d.deadline <= new Date(),
    gross: d.gross,
    net: d.net,
    architectName: d.architectName,
    architectSignedAt: d.architectSignedAt?.toISOString() ?? null,
    dueDate: d.dueDate?.toISOString() ?? null,
    invoicedAt: d.invoicedAt?.toISOString() ?? null,
    /** Constat 38 : pièce, paiement, avoirs, crédit et solde de la facture. */
    invoiceNumber: d.invoiceNumber,
    paidAt: d.paidAt?.toISOString() ?? null,
    balance:
      d.status === "invoiced" && b?.kind === "architect"
        ? invoiceBalance({
            net: b.net,
            merchandisePro: b.merchandisePro,
            credited: d.creditedMerchandise,
            referralCredit: use?.amount ?? 0,
            deposit: null,
          })
        : null,
  };
}
export type CurrentDecision = NonNullable<
  Awaited<ReturnType<typeof currentDecision>>
>;

/** Décision du client derrière un lien, pour la page client. */
export async function decisionForShare(shareId: number) {
  const d = await db.quoteDecision.findFirst({
    where: { shareId, status: { notIn: ["reopened", "cancelled"] } },
    orderBy: { acceptedAt: "desc" },
    select: {
      id: true,
      clientFirstName: true,
      clientLastName: true,
      acceptedAt: true,
      choices: true,
      gross: true,
      status: true,
      architectSignedAt: true,
    },
  });
  return d
    ? {
        id: d.id,
        name: `${d.clientFirstName} ${d.clientLastName}`,
        acceptedAt: d.acceptedAt.toISOString(),
        // Constat 35 : le client voit où en est sa commande.
        confirmedAt:
          d.status !== "accepted"
            ? (d.architectSignedAt?.toISOString() ?? null)
            : null,
        choices: JSON.parse(d.choices) as Choices,
        gross: d.gross,
      }
    : null;
}

type Actor = { id: number; role: string; name: string } | null;

async function loadForActor(shop: string, quoteId: number, actor: Actor) {
  const d = await db.quoteDecision.findFirst({
    where: { quoteId, status: { notIn: ["reopened", "cancelled"] }, quote: { shop } },
    orderBy: { acceptedAt: "desc" },
    include: {
      quote: {
        select: {
          ownerId: true,
          owner: { select: { role: true, house: true } },
        },
      },
      revision: {
        select: { state: true, pricesVerifiedAt: true, debtor: true },
      },
    },
  });
  if (!d) throw Error("Aucune acceptation à traiter.");
  const ownedByArchitect = d.quote.owner?.role === "architect";
  // La signature de l'architecte est la sienne : Mikado Deco ne signe que ses propres devis.
  // Compte boutique de Mikado Deco : il signe ses devis, facturés au client.
  const house = !!d.quote.owner?.house;
  // Comptes boutique : l'équipe partage ses devis, chacun contresigne (Cyril, 06/12/2026).
  const teammate =
    house && actor && actor.id !== d.quote.ownerId
      ? Boolean(
          await db.user.findFirst({
            where: { id: actor.id, role: "architect", house: true, active: true },
            select: { id: true },
          }),
        )
      : false;
  const allowed = ownedByArchitect
    ? actor?.id === d.quote.ownerId || teammate
    : actor === null || actor.role === "admin";
  return { d, allowed, ownedByArchitect, house };
}

/**
 * Montant que Mikado Deco facturera à la contresignature, calculé sur le
 * choix final du client (constat 33) : même calcul que l'écriture.
 */
type SigningBilling =
  | ({
      kind: "architect";
      className: string | null;
      deposit: ProDeposit;
    } & ReturnType<typeof proBilling>)
  | { kind: "direct"; net: number; gross: number };
async function signingBilling(
  shop: string,
  d: Awaited<ReturnType<typeof loadForActor>>["d"],
  ownedByArchitect: boolean,
  house: boolean,
): Promise<SigningBilling> {
  const chosen = applyChoices(
    JSON.parse(d.revision.state),
    JSON.parse(d.choices),
  );
  const billsArchitect = d.revision.debtor
    ? d.revision.debtor === "architect"
    : ownedByArchitect && !house;
  if (billsArchitect && d.quote.ownerId) {
    const st = await architectStatus(shop, d.quote.ownerId);
    const b = {
      kind: "architect" as const,
      className: st?.current?.name ?? null,
      ...proBilling(chosen, st?.current?.discount ?? 0),
    };
    return { ...b, deposit: proDepositFor(b.net) };
  }
  return { kind: "direct", net: d.net, gross: d.gross };
}

/**
 * Ce que l'architecte voit avant de contresigner (constats 32 et 33) : la
 * sélection finale du client et, pour un devis facturé au bureau, le coût pro
 * de cette sélection, avec son empreinte. Null si rien n'attend sa signature.
 */
export async function signPreview(shop: string, quoteId: number, actor: Actor) {
  try {
    const { d, allowed, ownedByArchitect, house } = await loadForActor(
      shop,
      quoteId,
      actor,
    );
    if (!allowed || d.status !== "accepted") return null;
    const b = await signingBilling(shop, d, ownedByArchitect, house);
    return { ...b, seal: offerSeal(b) };
  } catch {
    return null;
  }
}
export type SignPreview = NonNullable<Awaited<ReturnType<typeof signPreview>>>;

/**
 * Contresignature de l'architecte : son nom, la date et l'heure. Le montant que
 * Mikado Deco lui facturera est figé à cet instant : marchandise retenue au
 * prix public moins la remise de sa classe, livraison en % de ce montant.
 */
export async function signDecision(
  shop: string,
  quoteId: number,
  actor: Actor,
  raw: Record<string, unknown>,
  admin: Admin | null = null,
) {
  const input = z
    .object({
      name: z
        .string()
        .trim()
        .min(2, "Indiquez votre prénom et votre nom.")
        .max(120),
      confirm: z.literal("on", {
        error: "Cochez la confirmation pour signer.",
      }),
    })
    .parse(withFullName(raw));
  const { d, allowed, ownedByArchitect, house } = await loadForActor(
    shop,
    quoteId,
    actor,
  );
  if (!allowed) throw Error("Seul l'architecte du devis peut contresigner.");
  await requireVerifiedIdentity(actor?.id);
  await requireCommitRight(actor?.id);
  if (d.status !== "accepted")
    throw Error("Cette acceptation est déjà contresignée.");
  if (!d.revision.pricesVerifiedAt)
    await assertFrozenPricesTrusted(
      admin,
      quoteSchema.parse(JSON.parse(d.revision.state)),
    );
  // Constat 33 : l'architecte s'engage sur le coût qu'il a vu, rien d'autre.
  const computed = await signingBilling(shop, d, ownedByArchitect, house);
  if (String(raw.seal ?? "") !== offerSeal(computed))
    throw Error(
      computed.kind === "architect"
        ? `Le montant a changé depuis l'affichage : ${money(computed.net)} HTVA au prix pro. Rechargez la page, vérifiez le récapitulatif et contresignez à nouveau.`
        : "Cette acceptation a changé depuis l'affichage. Rechargez la page avant de contresigner.",
    );
  // L'acompte est figé avec le montant (audit du 12/12) : un changement du
  // seuil « petit projet » ne modifie plus une commande déjà contresignée.
  const billing = computed;
  const done = await db.quoteDecision.updateMany({
    where: { id: d.id, status: "accepted" },
    data: {
      status: "signed",
      architectName: input.name,
      architectUserId: actor?.id ?? null,
      architectSignedAt: new Date(),
      billing: JSON.stringify(billing),
    },
  });
  if (done.count !== 1)
    throw Error("Cette acceptation a changé. Rechargez la page.");
  await deliver(await enqueueMail(db, "client-signed", d.id));
}

/**
 * L'architecte rouvre le devis pour le réviser avant de contresigner. Le lien
 * est retiré ; le client recevra une nouvelle proposition.
 */
export async function reopenDecision(
  shop: string,
  quoteId: number,
  actor: Actor,
) {
  const { d, allowed } = await loadForActor(shop, quoteId, actor);
  if (!allowed) throw Error("Seul l'architecte du devis peut le rouvrir.");
  if (d.status !== "accepted")
    throw Error(
      "Une acceptation contresignée ne se rouvre plus ici. Contactez Mikado Pro.",
    );
  // Constat 73 : l'écriture exige que la décision soit encore « accepted ».
  // Une contresignature arrivée entre la lecture et l'écriture gagne : rien
  // n'est rouvert et toute la transaction est annulée.
  await db.$transaction(async (tx) => {
    const now = new Date();
    const moved = await tx.quoteDecision.updateMany({
      where: { id: d.id, status: "accepted" },
      data: { status: "reopened", reopenedAt: now },
    });
    if (moved.count !== 1)
      throw Error(
        "Ce devis vient d'être contresigné : il ne se rouvre plus. Rechargez la page.",
      );
    await enqueueMail(tx, "client-reopened", d.id);
    await tx.quote.updateMany({
      where: { id: quoteId, status: "accepted" },
      data: { status: "draft" },
    });
    await tx.quoteShare.updateMany({
      where: { quoteId, revokedAt: null },
      data: { revokedAt: now },
    });
  });
  await deliver(`client-reopened-${d.id}`);
}

/**
 * Mikado Deco annule une commande contresignée avant de la facturer : commande
 * d'essai ou faite par erreur (test complet du 14/12/2026). Rien ne part chez
 * le client ni chez les fournisseurs ; la décision reste au journal, le devis
 * est archivé et son lien fermé. Une commande facturée ne s'annule pas ici
 * (avoir dans la comptabilité).
 */
export async function cancelSignedDecision(
  shop: string,
  decisionId: number,
  adminId: number | null,
  rawReason: string,
) {
  const reason = rawReason.trim().slice(0, 500);
  if (reason.length < 3) throw Error("Indiquez la raison de l'annulation.");
  await db.$transaction(async (tx) => {
    const d = await tx.quoteDecision.findFirst({
      where: { id: decisionId, quote: { shop } },
      select: { id: true, quoteId: true, status: true },
    });
    if (!d) throw Error("Commande introuvable.");
    await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${d.quoteId} FOR UPDATE`;
    const credit = await tx.referralCreditUse.count({
      where: { decisionId: d.id, cancelledAt: null },
    });
    if (credit) throw Error("Libérez d'abord le crédit de parrainage réservé sur cette commande.");
    const now = new Date();
    const moved = await tx.quoteDecision.updateMany({
      where: { id: d.id, status: "signed", invoicedAt: null },
      data: { status: "cancelled", cancelledAt: now, cancelledById: adminId, cancelReason: reason },
    });
    if (moved.count !== 1)
      throw Error("Seule une commande contresignée et pas encore facturée s'annule ici.");
    await tx.quote.update({ where: { id: d.quoteId }, data: { status: "archived" } });
    await tx.quoteShare.updateMany({
      where: { quoteId: d.quoteId, revokedAt: null },
      data: { revokedAt: now },
    });
  });
  await audit({ kind: "decision.cancelled", shop, ref: decisionId, detail: { by: adminId } });
}

export const readBilling = (raw: string | null): BillingSnapshot | null => {
  try {
    return raw ? (JSON.parse(raw) as BillingSnapshot) : null;
  } catch {
    return null;
  }
};

/**
 * Mikado Deco note la facture : échéance fixée, la ligne quitte la file. Si
 * l'architecte facturé a du crédit de parrainage, il est déduit dans la même
 * transaction (Cyril, 03/12/2026) ; `expectedCredit` est le montant affiché
 * sur la page, refusé s'il a changé entre-temps. Rend le crédit déduit.
 */
export async function markInvoiced(
  shop: string,
  decisionId: number,
  adminId: number | null,
  dueDate: string,
  expectedCredit = 0,
  /** Constat 84 : numéro de la facture dans la comptabilité, unique. */
  invoiceNumber = "",
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))
    throw Error("Choisissez la date d'échéance.");
  const number = invoiceNumber.trim().slice(0, 60) || null;
  if (!Number.isSafeInteger(expectedCredit) || expectedCredit < 0)
    throw Error("Montant du crédit illisible. Rechargez la page.");
  if (number) {
    const taken = await db.quoteDecision.findFirst({
      where: { invoiceNumber: number, id: { not: decisionId } },
      select: { quote: { select: { number: true } } },
    });
    if (taken)
      throw Error(
        `La facture ${number} est déjà reliée au devis ${taken.quote.number ?? ""}.`.replace(
          " .",
          ".",
        ),
      );
  }
  return db
    .$transaction(
      async (tx) => {
        // Verrou du parrainage d'abord, puis la ligne : même ordre que les avoirs.
        await lockReferral(tx);
        const d = await tx.quoteDecision.findFirst({
          where: { id: decisionId, quote: { shop } },
          select: { billing: true, quote: { select: { ownerId: true } } },
        });
        const done = await tx.quoteDecision.updateMany({
          where: { id: decisionId, status: "signed", quote: { shop } },
          data: {
            status: "invoiced",
            dueDate: new Date(`${dueDate}T12:00:00Z`),
            invoicedAt: new Date(),
            invoicedById: adminId,
            invoiceNumber: number,
          },
        });
        if (!d || done.count !== 1)
          throw Error("Cette ligne a déjà été traitée. Rechargez la page.");
        const b = readBilling(d.billing);
        // Crédit seulement sur une facture adressée à l'architecte.
        const architect = b?.kind === "architect";
        return applyCredit(
          tx,
          shop,
          architect ? d.quote.ownerId : null,
          decisionId,
          architect ? b!.net : 0,
          expectedCredit,
          adminId,
        );
      },
      { timeout: 30_000 },
    )
    .catch((e) => {
      // Deux saisies du même numéro au même moment : l'index unique tranche.
      if ((e as { code?: string })?.code === "P2002")
        throw Error(`La facture ${number} est déjà reliée à un autre devis.`);
      throw e;
    });
}

/**
 * Facture de l'architecte payée (Cyril, 03/12/2026) : la commission de
 * parrainage sur ce devis devient acquise. Une seule fois, jamais avant la
 * facture ni dans le futur.
 */
export async function markPaid(
  shop: string,
  decisionId: number,
  adminId: number | null,
  paidOn: string,
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn))
    throw Error("Choisissez la date du paiement.");
  // Midi UTC pour un jour passé ; un paiement du jour compte dès maintenant,
  // pas seulement à partir de 13 h à Bruxelles (crédit de parrainage).
  const noon = new Date(`${paidOn}T12:00:00Z`);
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Brussels",
  });
  const paidAt =
    paidOn === today && noon.getTime() > Date.now() ? new Date() : noon;
  if (paidAt.getTime() > Date.now() + 86400_000)
    throw Error("La date du paiement ne peut pas être dans le futur.");
  const d = await db.quoteDecision.findFirst({
    where: { id: decisionId, quote: { shop } },
    select: { status: true, paidAt: true, invoicedAt: true },
  });
  if (!d || d.status !== "invoiced")
    throw Error("Seule une facture émise se note payée.");
  if (d.invoicedAt && paidAt.getTime() < d.invoicedAt.getTime() - 86400_000)
    throw Error("Le paiement ne peut pas précéder la facture.");
  const done = await db.quoteDecision.updateMany({
    where: {
      id: decisionId,
      status: "invoiced",
      paidAt: null,
      quote: { shop },
    },
    data: { paidAt, paidById: adminId },
  });
  if (done.count !== 1)
    throw Error("Ce paiement est déjà noté. Rechargez la page.");
}

/**
 * Avoir sur la marchandise d'un devis facturé, en centimes HTVA au prix pro.
 * Les avoirs se cumulent sans dépasser la marchandise facturée ; ils
 * réduisent la commission de parrainage, même déjà relevée.
 */
export async function addCredit(
  shop: string,
  decisionId: number,
  cents: number,
  adminId: number | null = null,
) {
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw Error("Indiquez le montant de l'avoir.");
  return db.$transaction(
    async (tx) => {
      await lockReferral(tx);
      const d = await tx.quoteDecision.findFirst({
        where: { id: decisionId, quote: { shop } },
        select: { status: true, billing: true, creditedMerchandise: true },
      });
      if (!d || d.status !== "invoiced")
        throw Error("Un avoir se note sur une facture émise.");
      const b = readBilling(d.billing);
      const merchandise = b?.kind === "architect" ? (b.merchandisePro ?? 0) : 0;
      const credited = d.creditedMerchandise + cents;
      if (credited > merchandise)
        throw Error("Les avoirs dépasseraient la marchandise facturée.");
      const done = await tx.quoteDecision.updateMany({
        where: { id: decisionId, creditedMerchandise: d.creditedMerchandise },
        data: {
          creditedMerchandise: { increment: cents },
          creditedAt: new Date(),
        },
      });
      if (done.count !== 1)
        throw Error("Un autre avoir vient d'être noté. Rechargez la page.");
      // Le crédit de parrainage déduit ne dépasse jamais ce qui reste facturé.
      return adjustCredit(tx, decisionId, remainingNet(b!, credited), adminId);
    },
    { timeout: 30_000 },
  );
}

/** Montant HTVA qui reste facturé après des avoirs sur la marchandise. */
export function remainingNet(b: BillingSnapshot, credited: number) {
  return netAfterCredits(b.net, b.merchandisePro, credited);
}

/**
 * File de Mikado Deco : contresignés à facturer, et acceptations en attente.
 * Avec `search`, toutes les factures émises qui correspondent, payées ou non,
 * quelle que soit leur date (constat 40 : rattacher un avoir tardif).
 */
export async function invoiceQueue(shop: string, search = "") {
  const term = search.trim().slice(0, 100);
  const rows = await db.quoteDecision.findMany({
    where: term
      ? {
          quote: { shop },
          status: "invoiced",
          OR: [
            { invoiceNumber: { contains: term, mode: "insensitive" } },
            { quote: { number: { contains: term, mode: "insensitive" } } },
            { quote: { title: { contains: term, mode: "insensitive" } } },
            // Le client final (société ou personne) se cherche aussi (relecture 4, défaut 7).
            { quote: { customer: { contains: term, mode: "insensitive" } } },
            { clientLastName: { contains: term, mode: "insensitive" } },
            {
              quote: {
                owner: { name: { contains: term, mode: "insensitive" } },
              },
            },
            {
              quote: {
                owner: {
                  firm: { name: { contains: term, mode: "insensitive" } },
                },
              },
            },
          ],
        }
      : {
          quote: { shop },
          OR: [
            { status: { in: ["accepted", "signed"] } },
            // Facturés : tant qu'ils ne sont pas payés, puis 30 jours.
            { status: "invoiced", paidAt: null },
            {
              status: "invoiced",
              paidAt: { gte: new Date(Date.now() - 30 * 86400_000) },
            },
          ],
        },
    orderBy: [{ acceptedAt: "asc" }, { id: "asc" }],
    ...(term ? { take: 50 } : {}),
    include: {
      revision: { select: { version: true } },
      quote: {
        select: {
          id: true,
          number: true,
          title: true,
          customer: true,
          ownerId: true,
          owner: {
            select: {
              name: true,
              email: true,
              house: true,
              createdAt: true,
              referredAt: true,
              firm: { select: { name: true, vat: true } },
              office: { select: { firm: { select: { name: true } } } },
              referredBy: {
                select: { name: true, house: true, firm: { select: { vat: true } } },
              },
            },
          },
        },
      },
    },
  });
  const now = new Date();
  // Crédit de parrainage : déjà déduit (facturés), ou à déduire (à facturer).
  const used = new Map(
    (
      await db.referralCreditUse.findMany({
        where: { decisionId: { in: rows.map((d) => d.id) }, cancelledAt: null },
        select: { decisionId: true, amount: true },
      })
    ).map((u) => [u.decisionId!, u.amount]),
  );
  // Constats 39 et 78 : un calcul par architecte, réparti dans l'ordre de la
  // file ; un crédit réservé compte comme déjà utilisé.
  const owners = new Set(
    rows.flatMap((d) =>
      d.status === "signed" &&
      d.quote.ownerId &&
      readBilling(d.billing)?.kind === "architect"
        ? [d.quote.ownerId]
        : [],
    ),
  );
  const preview = new Map<number, number>();
  for (const owner of owners)
    for (const [id, amount] of await creditPlan(shop, owner))
      preview.set(id, amount);
  return rows.map((d) => ({
    id: d.id,
    quoteId: d.quote.id,
    /** Version acceptée, pour télécharger le devis signé. */
    version: d.revision.version,
    number: d.quote.number || `#${d.quote.id}`,
    project: d.quote.title,
    firm:
      d.quote.owner?.firm?.name ||
      d.quote.owner?.office?.firm?.name ||
      d.quote.owner?.name ||
      "Mikado Pro",
    /**
     * Parrain dont la commission devient acquise au paiement, ou null : pas de
     * parrain, compte exclu, ou devis hors des mois de parrainage (relecture 6,
     * défaut 16 ; mêmes règles que commissionLines).
     */
    referrer: (() => {
      const o = d.quote.owner;
      if (!o?.referredBy || referralExclusion(o.referredBy, o)) return null;
      const from = o.referredAt ?? o.createdAt;
      const signed = d.architectSignedAt ?? d.acceptedAt;
      return signed >= from && signed < referralEnd(from) ? o.referredBy.name : null;
    })(),
    /** Nom de l'architecte, trouvé par la recherche d'À facturer (relecture 6, défaut 1). */
    architect: d.quote.owner?.name ?? null,
    /** Adresse de l'architecte, pour « Relancer l'architecte » (relecture 2, défaut 16). */
    ownerEmail: d.quote.owner?.email ?? null,
    /** Personne qui a accepté le devis en ligne. */
    client: `${d.clientFirstName} ${d.clientLastName}`,
    /**
     * Client final : la société ou la personne du devis, celle qui paie le
     * prix public ; à défaut, la personne qui a accepté (relecture 4, défaut 7).
     */
    customer: d.quote.customer?.trim() || `${d.clientFirstName} ${d.clientLastName}`,
    direct: d.direct,
    status: d.status,
    late: d.status === "accepted" && d.deadline <= now,
    acceptedAt: d.acceptedAt.toISOString(),
    deadline: d.deadline.toISOString(),
    architectSignedAt: d.architectSignedAt?.toISOString() ?? null,
    billing: readBilling(d.billing),
    /** Acompte demandé à l'architecte sur sa commande, 40 % ou 30 %. */
    deposit: (() => {
      const b = readBilling(d.billing);
      return b?.kind === "architect" ? billingDeposit(b) : null;
    })(),
    clientNet: d.net,
    clientGross: d.gross,
    dueDate: d.dueDate?.toISOString() ?? null,
    invoicedAt: d.invoicedAt?.toISOString() ?? null,
    paidAt: d.paidAt?.toISOString() ?? null,
    credited: d.creditedMerchandise,
    invoiceNumber: d.invoiceNumber,
    accountingIssue: d.accountingIssue,
    accountingCheckedAt: d.accountingCheckedAt?.toISOString() ?? null,
    /** Crédit de parrainage déduit de cette facture, réservé, ou à déduire. */
    referralCredit: used.get(d.id) ?? preview.get(d.id) ?? 0,
    creditReserved: d.status === "signed" && used.has(d.id),
    /** Constats 38 et 40 : ordre d'imputation et solde exigible. */
    balance: (() => {
      const b = readBilling(d.billing);
      if (b?.kind !== "architect") return null;
      return invoiceBalance({
        net: b.net,
        merchandisePro: b.merchandisePro,
        credited: d.creditedMerchandise,
        referralCredit: used.get(d.id) ?? preview.get(d.id) ?? 0,
        deposit: billingDeposit(b),
      });
    })(),
  }));
}
/** Numéros de facture déjà posés, pour proposer la suite (défaut 49). */
export async function usedInvoiceNumbers(shop: string) {
  const rows = await db.quoteDecision.findMany({
    where: { quote: { shop }, invoiceNumber: { not: null } },
    select: { invoiceNumber: true, invoicedAt: true },
    orderBy: { invoicedAt: "desc" },
    take: 500,
  });
  return rows.map((r) => ({ number: r.invoiceNumber!, at: r.invoicedAt?.toISOString() ?? null }));
}

export type BillingSnapshot = {
  kind: "architect" | "direct";
  className?: string | null;
  discount?: number;
  merchandisePublic?: number;
  merchandisePro?: number;
  deliveryPercent?: number;
  delivery?: number;
  net: number;
  tax?: number;
  gross?: number;
  /** Acompte figé à la contresignature ; absent avant le 13/12/2026. */
  deposit?: ProDeposit;
};

/**
 * Acompte d'une commande facturée à l'architecte : celui figé à la
 * contresignature, ou, pour une décision signée avant ce gel, le calcul du jour.
 */
export function billingDeposit(b: BillingSnapshot): ProDeposit {
  return b.deposit ?? proDepositFor(b.net);
}

async function contacts(quoteId: number) {
  const q = await db.quote.findUniqueOrThrow({
    where: { id: quoteId },
    select: { id: true, number: true, title: true },
  });
  // Constat 87 : destinataire relu à chaque envoi ; jamais un compte retiré.
  const to = await quoteRecipient(quoteId);
  const architect =
    to.via === "mikado" ? null : { email: to.email, name: to.name };
  // Langue de l'architecte pour ses e-mails ; le français pour l'équipe (13/12/2026).
  return { q, architect, lang: to.lang, link: `${appUrl()}/app/quotes/${q.id}` };
}

/** Référence d'un devis pour un objet d'e-mail : jamais le client ni le projet (constat 93). */
const subjectRef = (q: { id: number; number: string | null }, lang: Lang = "fr") =>
  q.number || translate(lang, "devis n° {id}", { id: q.id });

/** Date et heure complètes d'un e-mail, heure de Bruxelles, dans la langue du destinataire. */
const fullStamp = (lang: Lang, d: Date) =>
  d.toLocaleString(lang === "fr" ? "fr-BE" : lang === "nl" ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    dateStyle: "full",
    timeStyle: "short",
  });

registerMail("accepted-architect", async (decisionId) => {
  const d = await db.quoteDecision.findUnique({ where: { id: decisionId } });
  if (!d) return null;
  const { q, architect, link, lang } = await contacts(d.quoteId);
  const t = translator(lang);
  const who = `${d.clientFirstName} ${d.clientLastName}`;
  const until = fullStamp(lang, d.deadline);
  const rows: MailRow[] = [
    { label: t("Client"), value: who },
    { label: t("Projet"), value: q.title },
    { label: t("À contresigner avant"), value: until },
    { label: t("Total"), value: t("{montant} TVAC", { montant: formatMoney(lang, d.gross) }), strong: true },
  ];
  return {
    to: [architect?.email || mikadoAlertEmail()],
    subject: t("Acceptation à contresigner · {ref}", { ref: subjectRef(q, lang) }),
    ...renderMail({
      lang,
      preheader: t("Contresignez avant le {date}.", { date: until }),
      meta: [q.number],
      title: t("Votre proposition est acceptée."),
      lead: t("{who} a accepté « {title} ». Il manque votre contresignature.", { who, title: q.title }),
      blocks: [
        ...(d.remark
          ? [{ kind: "quote" as const, text: d.remark, by: who }]
          : []),
        { kind: "rows", rows },
        { kind: "button", label: t("Contresigner le devis"), href: link },
        {
          kind: "note",
          text: t("Rien n’est facturé sans contresignature."),
        },
      ],
    }),
  };
});

/** Alerte à Mikado Deco : une commande directe attend sa facture. */
registerMail("direct-mikado", async (decisionId) => {
  const d = await db.quoteDecision.findUnique({
    where: { id: decisionId },
    include: {
      quote: { select: { shop: true } },
      revision: { select: { publishedNumber: true } },
    },
  });
  if (!d) return null;
  const { q, architect } = await contacts(d.quoteId);
  const b = readBilling(d.billing);
  // Constat 94 : le brut avant crédit, le crédit disponible et le solde, nommés.
  const credit = b
    ? ((await invoiceQueue(d.quote.shop)).find((r) => r.id === d.id)
        ?.referralCredit ?? 0)
    : 0;
  const ref = `${subjectRef(q)}${d.revision.publishedNumber ? ` · révision R${d.revision.publishedNumber}` : ""}`;
  return {
    to: [mikadoAlertEmail()],
    subject: `[Mikado Pro] Commande directe à facturer · ${subjectRef(q)}`,
    ...renderMail({
      preheader: b
        ? `Montant pro avant crédit : ${money(b.net)} HTVA.`
        : "Une commande attend sa facture.",
      meta: [ref],
      title: "Commande directe à facturer.",
      lead: `${d.architectName} commande « ${q.title} » directement, sans signature de son client.`,
      blocks: [
        ...(d.remark
          ? [{ kind: "quote" as const, text: d.remark, by: d.architectName }]
          : []),
        {
          kind: "rows",
          rows: [
            { label: "Référence", value: ref },
            {
              label: "Architecte",
              value: architect?.name || d.architectName || "?",
            },
            { label: "Projet", value: q.title },
            ...(b
              ? credit > 0
                ? [
                    {
                      label: "Montant pro avant crédit",
                      value: `${money(b.net)} HTVA`,
                    },
                    {
                      label: "Crédit parrainage disponible",
                      value: `−${money(credit)} HTVA`,
                      muted: true,
                    },
                    {
                      label: "Solde à facturer",
                      value: `${money(b.net - credit)} HTVA`,
                      strong: true,
                    },
                  ]
                : [
                    {
                      label: "Montant pro à facturer",
                      value: `${money(b.net)} HTVA`,
                      strong: true,
                    },
                  ]
              : []),
          ],
        },
        {
          kind: "button",
          label: "Ouvrir ce dossier à facturer",
          href: `${appUrl()}/app/a-facturer#decision-${d.id}`,
        },
        ...(credit > 0
          ? [
              {
                kind: "note" as const,
                text: "Le crédit se confirme au moment de noter la facture : il peut avoir changé d’ici là.",
              },
            ]
          : []),
      ],
    }),
  };
});

/**
 * Rappels de contresignature après 48 h (Cyril, 27/11/2026 : rappel seulement,
 * la contresignature reste possible et la facturation l'attend). Un rappel par
 * destinataire, marqué envoyé seulement quand Resend l'a accepté. Un envoi en
 * échec est retenté au passage suivant ; celui qui a réussi ne repart pas. La
 * réservation (claimedAt) empêche deux passages simultanés d'envoyer deux fois,
 * et la clé d'idempotence couvre une réponse Resend perdue.
 */
export async function remindOverdue(now = new Date()) {
  // Constat 92 : d'abord l'avis avant échéance, puis tous les dossiers échus,
  // du plus ancien au plus récent, par lots de 50 (aucun n'attend un passage).
  let sent = await warnBeforeDeadline(now);
  let after: { deadline: Date; id: number } | null = null;
  for (;;) {
    const late: {
      id: number;
      quoteId: number;
      clientFirstName: string;
      clientLastName: string;
      deadline: Date;
    }[] = await db.quoteDecision.findMany({
      where: {
        status: "accepted",
        deadline: { lte: now },
        remindedAt: null,
        ...(after
          ? {
              OR: [
                { deadline: { gt: after.deadline } },
                { deadline: after.deadline, id: { gt: after.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ deadline: "asc" }, { id: "asc" }],
      select: {
        id: true,
        quoteId: true,
        clientFirstName: true,
        clientLastName: true,
        deadline: true,
      },
      take: 50,
    });
    sent += await remindBatch(late, now);
    if (late.length < 50) break;
    after = late[late.length - 1];
  }
  return sent;
}

/**
 * Constat 92 : un avis à l'architecte dans les 24 h qui précèdent l'échéance,
 * une seule fois. Le passage quotidien suffit à le donner avant l'échéance.
 */
export const WARN_BEFORE_MS = 24 * 3600_000;
async function warnBeforeDeadline(now: Date) {
  const soon = await db.quoteDecision.findMany({
    where: {
      status: "accepted",
      deadline: { gt: now, lte: new Date(now.getTime() + WARN_BEFORE_MS) },
      reminders: { none: { kind: "soon", sentAt: { not: null } } },
    },
    orderBy: [{ deadline: "asc" }, { id: "asc" }],
    select: { id: true, quoteId: true, deadline: true },
  });
  let sent = 0;
  for (const d of soon) {
    const { q, architect, link, lang } = await contacts(d.quoteId);
    const t = translator(lang);
    const until = fullStamp(lang, d.deadline);
    const res = await deliverOnce(
      d.id,
      "soon",
      {
        to: [architect?.email || mikadoAlertEmail()],
        subject: t("Contresignature attendue sous 24 h · {ref}", { ref: subjectRef(q, lang) }),
        ...renderMail({
          lang,
          preheader: t("Objectif de contresignature : {date}.", { date: until }),
          meta: [q.number],
          title: t("La contresignature est attendue demain."),
          lead: t("À contresigner avant le {date} : « {title} ».", { title: q.title, date: until }),
          blocks: [
            { kind: "button", label: t("Contresigner le devis"), href: link },
          ],
        }),
      },
      now,
    );
    if (res === "sent") sent++;
  }
  return sent;
}

async function remindBatch(
  late: {
    id: number;
    quoteId: number;
    clientFirstName: string;
    clientLastName: string;
  }[],
  now: Date,
) {
  let sent = 0;
  for (const d of late) {
    const { q, architect, link, lang } = await contacts(d.quoteId);
    const who = `${d.clientFirstName} ${d.clientLastName}`;
    const subjectIn = (l: Lang) =>
      translate(l, "Contresignature en attente · {ref}", { ref: subjectRef(q, l) });
    const subject = subjectIn(lang);
    // L'architecte lit sa langue ; l'équipe Mikado Deco garde le français.
    const content = (forMikado: boolean) => {
      const t = translator(forMikado ? "fr" : lang);
      return renderMail({
        lang: t.lang,
        preheader: t("{who} a accepté il y a plus de 48 heures.", { who }),
        meta: [q.number],
        title: t("La contresignature attend depuis 48 heures."),
        lead: t("{who} a accepté « {title} » il y a plus de 48 heures. Rien n’est facturé sans contresignature.", { who, title: q.title }),
        blocks: [
          {
            kind: "rows",
            rows: [
              { label: t("Client"), value: who },
              { label: t("Projet"), value: q.title },
              ...(forMikado
                ? [
                    {
                      label: "Architecte",
                      value: architect?.name || "Mikado Deco",
                    },
                  ]
                : []),
            ],
          },
          {
            kind: "button",
            label: forMikado ? "Ouvrir le devis" : t("Contresigner le devis"),
            href: link,
          },
          ...(forMikado
            ? []
            : [
                {
                  kind: "note" as const,
                  text: t("La contresignature reste possible."),
                },
              ]),
        ],
      });
    };
    const mails = [
      ...(architect
        ? [
            {
              kind: "architect",
              mail: { to: [architect.email], subject, ...content(false) },
            },
          ]
        : []),
      {
        kind: "mikado",
        mail: {
          to: [mikadoAlertEmail()],
          subject: `[Mikado Pro] ${subjectIn("fr")}`,
          ...content(true),
        },
      },
    ];
    let all = true;
    for (const { kind, mail } of mails) {
      const res = await deliverOnce(d.id, kind, mail, now);
      if (res === "sent") sent++;
      else if (res !== "done") all = false;
    }
    if (all)
      await db.quoteDecision.updateMany({
        where: { id: d.id, remindedAt: null },
        data: { remindedAt: now },
      });
  }
  return sent;
}
