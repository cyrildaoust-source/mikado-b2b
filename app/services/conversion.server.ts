import db from "../db.server";
import { PriceUnverified, sourceFingerprint, verifyCataloguePrices } from "./price-source.server";
import { documentSeller } from "./seller.server";
import { quoteLeadTimes } from "./dashboard.server";
import { clientLeadText } from "../domain/lead-time";
import { getQuote } from "./quotes.server";
import { quoteSchema, reference, fiscalTotals, type QuoteState } from "../domain/quote";
import { applyChoices } from "../domain/proposal";
import { withOrderAddress } from "../domain/order-address";
import { money } from "../domain/format";
import {
  prepareCalculation,
  createDraft,
  verifyCreatedDraft,
  recoverDraft,
  definiteRejection,
  readCalculation,
  type Admin,
} from "./shopify-api.server";
const blocked = ["creating", "uncertain", "complete"];
export function conversionTag(id: string) {
  return `mikado-${id}`;
}
export async function previewConversion(
  shop: string,
  id: number,
  version: number,
  admin: Admin | null,
) {
  const q = await getQuote(shop, id);
  if (q.status !== "draft" || q.version !== version)
    throw Error("Rechargez le devis avant calcul.");
  const c = await db.$transaction(async (tx) => {
    const current = await tx.quote.findFirst({
      where: { id, shop, version, status: "draft" },
      include: { conversion: true },
    });
    if (
      !current ||
      (current.conversion && blocked.includes(current.conversion.status))
    )
      throw Error("Devis modifié ou conversion en cours.");
    return tx.conversion.upsert({
      where: { quoteId: id },
      create: { quoteId: id, version, preview: "null" },
      update: { version, status: "preview", preview: "null", error: null },
    });
  });
  const { calculation } = await prepareCalculation(
    admin,
    quoteSchema.parse(JSON.parse(q.state)),
    q.number || reference(id, q.createdAt),
    conversionTag(c.id),
  );
  const changed = await db.conversion.updateMany({
    where: {
      id: c.id,
      version,
      status: "preview",
      quote: { shop, version, status: "draft" },
    },
    data: { preview: JSON.stringify(calculation) },
  });
  if (changed.count !== 1) throw Error("Devis modifié pendant le calcul.");
  return calculation;
}
export async function publishQuote(
  shop: string,
  id: number,
  version: number,
  admin: Admin | null,
) {
  const q = await getQuote(shop, id);
  if (q.revisions.find((r) => r.version === version)?.publishedNumber) return;
  const state=quoteSchema.parse(JSON.parse(q.state));
  if(state.taxPolicy !== "BE21")throw Error("Vérifiez le passage à 21 % de cet ancien devis avant de créer une nouvelle version.");
  const hasDelivery = Boolean(state.shipping.address1.trim() && state.shipping.city.trim() && state.shipping.zip.trim());
  if (!fiscalTotals(state).complete) throw Error("Vérifiez les prix avant de figer la version.");
  // Constat 66 : chaque prix du catalogue est relu côté serveur avant de figer.
  const verified = await verifyCataloguePrices(admin, state);
  if (sourceFingerprint(verified) !== sourceFingerprint(state))
    throw new PriceUnverified(
      "Un prix du catalogue diffère de celui du devis. Enregistrez le devis pour reprendre le prix du catalogue, puis figez la version.",
    );
  const seller = await documentSeller(q.ownerId);
  // Régime de TVA du bureau relu au moment de figer : un devis enregistré avant
  // un changement de la fiche prend le régime actuel (audit du 12/12/2026).
  const franchise = seller.kind === "firm" && seller.vatActive === false;
  // Délai pour le client figé avec la révision, en semaines (audit du 12/12/2026).
  const leads = await quoteLeadTimes(
    admin,
    !admin && process.env.APP_DEMO_MODE === "true",
    JSON.stringify(state),
  ).catch(() => null);
  const leadText = clientLeadText(leads?.delivery ?? null, state.language);
  const fixedState =
    state.vatFranchise === franchise && state.leadText === leadText
      ? null
      : JSON.stringify({ ...state, vatFranchise: franchise, leadText });
  // Constat 68 : débiteur figé à la publication, d'après le compte à cet instant.
  const owner = q.ownerId
    ? await db.user.findUnique({ where: { id: q.ownerId }, select: { role: true, house: true } })
    : null;
  const debtor = owner?.role === "architect" && !owner.house ? "architect" : "direct";
  // An offer can be issued before delivery details are known; order creation still validates Shopify taxes.
  const calculation = hasDelivery ? await previewConversion(shop, id, version, admin) : null;
  if (calculation && !calculation.matches)
    throw Error(
      "Les montants Shopify diffèrent du devis. Corrigez l’écart avant de figer.",
    );
  return db.$transaction(async (tx) => {
    // Même verrou que l'accord du client (constat 69) : une nouvelle révision
    // et un accord sur l'ancienne ne se croisent pas.
    await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${id} FOR UPDATE`;
    const current = await tx.quote.findFirst({
      where: { id, shop, version, status: "draft" },
      include: { conversion: true },
    });
    if (
      !current ||
      (current.conversion && blocked.includes(current.conversion.status)) ||
      (calculation && (current.conversion?.status !== "preview" ||
      current.conversion.preview !== JSON.stringify(calculation)))
    )
      throw Error("Le devis a changé.");
    const r = await tx.revision.findUniqueOrThrow({
      where: { quoteId_version: { quoteId: id, version } },
    });
    if (r.publishedNumber) return;
    if (fixedState) {
      await tx.quote.update({ where: { id }, data: { state: fixedState } });
      await tx.revision.update({ where: { id: r.id }, data: { state: fixedState } });
    }
    const max = await tx.revision.aggregate({
      where: { quoteId: id },
      _max: { publishedNumber: true },
    });
    // Audit du 12/12 : une nouvelle révision ferme le lien de l'ancienne. Le
    // client y lit qu'elle est remplacée ; il ne peut plus l'accepter.
    const now = new Date();
    await tx.quoteShare.updateMany({
      where: { quoteId: id, revokedAt: null, revisionId: { not: r.id } },
      data: { revokedAt: now, replacedAt: now },
    });
    await tx.revision.update({
      where: { id: r.id },
      data: {
        publishedNumber: (max._max.publishedNumber || 0) + 1,
        issuedAt: new Date(),
        documentMeta: JSON.stringify(seller),
        pricesVerifiedAt: new Date(),
        debtor,
        calculation: calculation ? JSON.stringify(calculation) : null,
      },
    });
  });
}
async function complete(id: number, d: { id: string; name: string }) {
  return db.$transaction(async (tx) => {
    await tx.quote.update({ where: { id }, data: { status: "converted" } });
    return tx.conversion.update({
      where: { quoteId: id },
      data: {
        status: "complete",
        draftId: d.id,
        draftName: d.name,
        error: null,
      },
    });
  });
}
export async function convertQuote(
  shop: string,
  id: number,
  version: number,
  admin: Admin | null,
) {
  if (!admin) throw Error("Conversion indisponible en mode local.");
  const q = await getQuote(shop, id),
    c = q.conversion;
  if (c?.status === "complete") return c;
  const publication = q.revisions.find(
    (r) => r.version === version && r.publishedNumber,
  );
  if (!publication?.calculation || !publication.pdfGeneratedAt)
    throw Error("Figez cette version avant conversion.");
  if (
    !c ||
    c.status !== "preview" ||
    q.version !== version ||
    c.version !== version ||
    q.status !== "draft"
  )
    throw Error("Recalculez le devis avant création.");
  const tag = conversionTag(c.id),
    s = quoteSchema.parse(JSON.parse(q.state));
  const { input, calculation: fresh } = await prepareCalculation(
    admin,
    s,
    `${q.number || reference(id, q.createdAt)} / R${publication.publishedNumber}`,
    tag,
  );
  const old = readCalculation(publication.calculation);
  // Comparé au texte enregistré, écrit par JSON.stringify : le schéma, lui, réordonne les clés.
  if (
    !fresh.matches ||
    old.demo ||
    JSON.stringify(fresh) !== publication.calculation
  )
    throw Error(
      "Les montants ont changé depuis l’émission. Figez une nouvelle version.",
    );
  await db.$transaction(async (tx) => {
    const current = await tx.quote.findFirst({
      where: { id, shop, version, status: "draft" },
    });
    if (!current) throw Error("Le devis a changé.");
    const claim = await tx.conversion.updateMany({
      where: { id: c.id, version, status: "preview" },
      data: { status: "creating" },
    });
    if (claim.count !== 1) throw Error("Conversion déjà en cours.");
  });
  try {
    const found = await recoverDraft(admin, tag);
    if (found.length === 1)
      return await verifyAndComplete(shop, id, admin, found[0]);
    if (found.length > 1)
      throw Error("Plusieurs commandes portent la référence.");
  } catch {
    await db.conversion.update({
      where: { id: c.id },
      data: {
        status: "uncertain",
        error: "Recherche préalable impossible. Vérifiez Shopify.",
      },
    });
    throw Error(
      "Recherche préalable impossible. Vérifiez Shopify avant toute création.",
    );
  }
  try {
    const d = await createDraft(admin, input);
    return await verifyAndComplete(shop, id, admin, d);
  } catch (error) {
    const rejected = definiteRejection(error);
    await db.conversion.updateMany({
      where: { id: c.id, status: "creating" },
      data: {
        status: rejected ? "rejected" : "uncertain",
        error: rejected
          ? "Requête refusée. Corrigez les accès ou les données puis recalculez."
          : "Réponse interrompue. Vérifiez Shopify avant toute nouvelle tentative.",
      },
    });
    throw Error(
      rejected
        ? "Shopify a refusé la création. Corrigez la cause puis recalculez."
        : "Résultat incertain : utilisez « Vérifier dans Shopify ». Aucune commande ne sera recréée automatiquement.",
    );
  }
}
export async function reconcile(shop: string, id: number, admin: Admin | null) {
  if (!admin) throw Error("Shopify non connecté.");
  const q = await getQuote(shop, id);
  if (!q.conversion || !["creating", "uncertain"].includes(q.conversion.status))
    throw Error("Aucune conversion à vérifier.");
  const results = await recoverDraft(
    admin,
    conversionTag(q.conversion.id),
  );
  if (results.length !== 1)
    throw Error(
      results.length
        ? "Plusieurs commandes retrouvées : vérification manuelle nécessaire."
        : "Aucune commande retrouvée. Le verrou est conservé ; une vérification opérateur est nécessaire.",
    );
  return verifyAndComplete(shop, id, admin, results[0]);
}

async function verifyAndComplete(
  shop: string,
  id: number,
  admin: Admin,
  d: { id: string; name: string },
) {
  const q = await getQuote(shop, id),
    r = q.revisions.find(
      (r) => r.version === q.conversion?.version && r.publishedNumber,
    );
  await db.conversion.update({
    where: { quoteId: id },
    data: { draftId: d.id, draftName: d.name },
  });
  try {
    if (!r?.calculation) throw Error("Version de référence introuvable.");
    const verified = await verifyCreatedDraft(
      admin,
      d.id,
      quoteSchema.parse(JSON.parse(q.state)),
      readCalculation(r.calculation),
    );
    return await complete(id, verified);
  } catch (error) {
    await db.conversion.update({
      where: { quoteId: id },
      data: {
        status: "uncertain",
        error:
          error instanceof Error ? error.message : "Vérification impossible",
      },
    });
    throw error;
  }
}

/**
 * Audit S1 (15/12/2026) : Mikado Deco crée la commande Shopify depuis
 * « À facturer », sur la composition acceptée (alternatives et options du
 * client, adresse donnée à la commande). Brouillon non visible du client ;
 * rien ne change pour l'architecte. Statuts propres : « complete » ferait
 * compter le devis une seconde fois dans le chiffre du programme.
 */
export const DECISION_ORDER = {
  creating: "order-creating",
  uncertain: "order-uncertain",
  done: "ordered",
} as const;

export const decisionTag = (decisionId: number) => `mikado-decision-${decisionId}`;

/** Le devis tel que le client l'a accepté, prêt pour draftInput. */
export function decisionOrderState(
  revisionState: string,
  choices: string,
  deliveryAddress: string | null,
): QuoteState {
  const accepted = applyChoices(
    quoteSchema.parse(JSON.parse(revisionState)),
    JSON.parse(choices || "{}"),
  );
  return withOrderAddress(accepted, deliveryAddress);
}

/** Première ligne de la note de commande : devis, révision, accord, facturation. */
export function decisionOrderRef(d: {
  number: string;
  publishedNumber: number | null;
  direct: boolean;
  client: string;
  billedNet: number | null;
}) {
  return [
    `${d.number} / R${d.publishedNumber ?? "?"}`,
    `${d.direct ? "commande directe de" : "accord de"} ${d.client}`,
    d.billedNet !== null
      ? `facturé à l'architecte ${money(d.billedNet)} HTVA au prix pro`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Commandes Shopify déjà liées aux devis de « À facturer ». */
export async function decisionOrders(quoteIds: number[]) {
  const rows = await db.conversion.findMany({
    where: {
      quoteId: { in: quoteIds },
      status: { in: Object.values(DECISION_ORDER) },
    },
    select: { quoteId: true, status: true, draftId: true, draftName: true },
  });
  return new Map(rows.map((r) => [r.quoteId, r]));
}

export async function orderFromDecision(
  shop: string,
  decisionId: number,
  admin: Admin | null,
) {
  if (!admin)
    throw Error("Boutique non connectée : aucune commande Shopify en démonstration.");
  const d = await db.quoteDecision.findFirst({
    where: { id: decisionId, quote: { shop }, status: { in: ["signed", "invoiced"] } },
    include: {
      revision: { select: { state: true, version: true, publishedNumber: true } },
      quote: { select: { id: true, number: true, createdAt: true, conversion: true } },
    },
  });
  if (!d) throw Error("Commande introuvable ou annulée.");
  const before = d.quote.conversion;
  if (before?.status === DECISION_ORDER.done) return before;
  if (before?.status === "complete") throw Error("Ce devis a déjà sa commande Shopify.");
  const state = decisionOrderState(d.revision.state, d.choices, d.deliveryAddress);
  const billing = d.billing ? (JSON.parse(d.billing) as { kind?: string; net?: number }) : null;
  const ref = decisionOrderRef({
    number: d.quote.number || reference(d.quote.id, d.quote.createdAt),
    publishedNumber: d.revision.publishedNumber,
    direct: d.direct,
    client: `${d.clientFirstName} ${d.clientLastName}`,
    billedNet: billing?.kind === "architect" && typeof billing.net === "number" ? billing.net : null,
  });
  const tag = decisionTag(d.id);
  const { input, calculation } = await prepareCalculation(admin, state, ref, tag);
  if (!calculation.matches)
    throw Error("Les montants Shopify diffèrent de la commande acceptée. Vérifiez les prix dans Shopify.");
  const pending =
    before?.status === DECISION_ORDER.creating || before?.status === DECISION_ORDER.uncertain;
  const quoteId = d.quote.id;
  if (!pending) {
    const claimed = before
      ? await db.conversion.updateMany({
          where: { id: before.id, status: before.status },
          data: { status: DECISION_ORDER.creating, version: d.revision.version, error: null },
        })
      : await db.conversion
          .create({
            data: {
              quoteId,
              version: d.revision.version,
              status: DECISION_ORDER.creating,
              preview: "null",
            },
          })
          .then(() => ({ count: 1 }))
          .catch(() => ({ count: 0 }));
    if (claimed.count !== 1) throw Error("Création déjà en cours. Rechargez la page.");
  }
  const mark = (status: string, error: string) =>
    db.conversion.update({ where: { quoteId }, data: { status, error } });
  const finish = async (draft: { id: string; name: string }) => {
    await db.conversion.update({
      where: { quoteId },
      data: { draftId: draft.id, draftName: draft.name },
    });
    try {
      const ok = await verifyCreatedDraft(admin, draft.id, state, calculation);
      return await db.conversion.update({
        where: { quoteId },
        data: { status: DECISION_ORDER.done, draftId: ok.id, draftName: ok.name, error: null },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Vérification impossible.";
      await mark(DECISION_ORDER.uncertain, message);
      throw error;
    }
  };
  // Toujours chercher avant de créer : une réponse perdue ne fait pas deux commandes.
  let found: { id: string; name: string }[];
  try {
    found = await recoverDraft(admin, tag);
  } catch {
    await mark(DECISION_ORDER.uncertain, "Recherche impossible. Vérifiez dans Shopify.");
    throw Error("Recherche impossible : vérifiez dans Shopify avant de recommencer.");
  }
  if (found.length === 1) return finish(found[0]);
  if (found.length > 1) {
    await mark(DECISION_ORDER.uncertain, "Plusieurs commandes portent la référence.");
    throw Error("Plusieurs commandes portent la référence : vérifiez dans Shopify.");
  }
  if (pending)
    throw Error("Aucune commande retrouvée dans Shopify. Vérifiez avant toute nouvelle création.");
  let draft: { id: string; name: string };
  try {
    draft = await createDraft(admin, input);
  } catch (error) {
    const rejected = definiteRejection(error);
    if (rejected) await db.conversion.update({ where: { quoteId }, data: { status: "rejected", error: "Requête refusée par Shopify." } });
    else await mark(DECISION_ORDER.uncertain, "Réponse interrompue. Vérifiez dans Shopify.");
    throw Error(
      rejected
        ? "Shopify a refusé la création. Corrigez la cause puis recommencez."
        : "Résultat incertain : utilisez « Vérifier dans Shopify ». Aucune commande ne sera recréée automatiquement.",
    );
  }
  return finish(draft);
}
