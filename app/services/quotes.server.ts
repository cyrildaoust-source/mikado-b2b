import type { Received } from "../domain/form-value";
import { Prisma } from "@prisma/client";
import { canDeclareLoss, type LossReason } from "../domain/loss";
import db, { lockQuote } from "../db.server";
import { ownerWhere, type OwnerScope } from "./context.server";
import { quoteSchema, emptyQuote, readState, totals, withShopGrossPrices, validityFrom, type QuoteState } from "../domain/quote";
import type { QuoteSort } from "../domain/quote-list";
import { isKeyOf } from "../domain/one-of";
import { followUpCutoff } from "../domain/dashboard";
import { literalFold } from "../domain/search-fold";
import { LINE_SEARCH_MIN, storedState } from "../domain/line-search";
import { ownerVatFranchise } from "./seller.server";
import { PAR_PAGE } from "../lib/voir-plus";
import { pageWindow } from "../lib/pagination";
import { conversionLocks, conversionPending, LIVE_DECISION_STATUS } from "../domain/quote-status";

/** Devis par tranche dans la liste « Devis ». */
export const QUOTES_PAGE = PAR_PAGE;

const brusselsYear = (d = new Date()) =>
  Number(d.toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" }).slice(0, 4));

function ownerSql(owner: OwnerScope) {
  if (owner === null) return Prisma.sql`1=1`;
  if (!Array.isArray(owner)) return Prisma.sql`q."ownerId"=${owner}`;
  return owner.length ? Prisma.sql`q."ownerId" IN (${Prisma.join(owner)})` : Prisma.sql`FALSE`;
}

/** Palette : même périmètre que « Mes devis », sans charger les lignes ni les révisions.
 * PostgreSQL décompose les accents comme literalFold, sans extension unaccent. */
export async function paletteQuotes(shop: string, search: string, owner: OwnerScope, showOwner = false) {
  const term = literalFold(search);
  if (term.length < 2) return [];
  const withOwner = showOwner && owner === null;
  const byArchitect = withOwner
    ? Prisma.sql`OR (u.role = 'architect' AND strpos(lower(regexp_replace(normalize(u.name, NFD), '[\u0300-\u036f]', '', 'g')), ${term}) > 0)`
    : Prisma.empty;
  return db.$queryRaw<{ id: number; number: string | null; title: string; customer: string; owner?: string | null }[]>`
    SELECT q.id, q.number, q.title, q.customer ${withOwner ? Prisma.sql`, u.name AS "owner"` : Prisma.empty}
    FROM "Quote" q
    ${withOwner ? Prisma.sql`LEFT JOIN "User" u ON u.id = q."ownerId"` : Prisma.empty}
    WHERE q.shop=${shop} AND ${ownerSql(owner)} AND q.status NOT IN ('archived', 'deleted')
      AND (strpos(lower(q.number), ${term}) > 0
        OR strpos(lower(regexp_replace(normalize(q.title, NFD), '[\u0300-\u036f]', '', 'g')), ${term}) > 0
        OR strpos(lower(regexp_replace(normalize(q.customer, NFD), '[\u0300-\u036f]', '', 'g')), ${term}) > 0
        ${byArchitect})
    ORDER BY q."updatedAt" DESC, q.id DESC LIMIT 20`;
}

export type QuoteRelation = {
  vendor?: string;
  customer?: string;
  product?: { vendor: string; productVariants: { id: string; sku: string }[] };
};

// L'ancien devis sans identifiant Shopify se retrouve par la référence de la
// même marque. Une variante identifiée garde la priorité, même si le SKU change.
function linked(relation: QuoteRelation) {
  const { customer, vendor, product } = relation;

  if (customer) return Prisma.sql`q.customer = ${customer}`;

  if (!vendor && !product) return Prisma.sql`true`;
  let match = Prisma.sql`l.vendor = ${vendor?.trim() || ""}`;

  if (product) {
    const ids = product.productVariants.map((v) => v.id).filter(Boolean);
    const skus = product.productVariants.map((v) => v.sku.trim()).filter(Boolean);
    const exact = ids.length ? Prisma.sql`l."variantId" IN (${Prisma.join(ids)})` : Prisma.sql`false`;

    const legacy = skus.length && product.vendor.trim()
      ? Prisma.sql`l."variantId"='' AND l.vendor=${product.vendor.trim()} AND l.sku IN (${Prisma.join(skus)})`
      : Prisma.sql`false`;

    match = Prisma.sql`(${exact}) OR (${legacy})`;
  }

  return Prisma.sql`EXISTS (SELECT 1 FROM "QuoteCatalogLink" l WHERE l."quoteId"=q.id AND (${match}))`;
}

export async function linkedQuoteCount(shop: string, owner: OwnerScope, relation: QuoteRelation) {
  const [count] = await db.$queryRaw<{ n: bigint }[]>(Prisma.sql`
    SELECT count(*) AS n FROM "Quote" q
    WHERE q.shop=${shop} AND ${ownerSql(owner)} AND q.status NOT IN ('archived', 'deleted')
    AND ${linked(relation)}`);

  return Number(count.n);
}

async function sortedQuoteIds(where: Prisma.Sql, sort: QuoteSort, offset: number) {
  if (sort === "date-asc" || sort === "date-desc") {
    const direction = sort === "date-asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;

    const rows = await db.$queryRaw<{ id: number }[]>(
      Prisma.sql`SELECT q.id FROM "Quote" q WHERE ${where}
        ORDER BY q."updatedAt" ${direction}, q.id ${direction} LIMIT ${QUOTES_PAGE} OFFSET ${offset}`,
    );

    return rows.map(({ id }) => id);
  }

  const rows = await db.$queryRaw<{ id: number; state: string; net: number | null }[]>(
    Prisma.sql`SELECT q.id, q.state, (
        SELECT d.net FROM "QuoteDecision" d
        WHERE d."quoteId" = q.id AND d.status NOT IN (${Prisma.join(LIVE_DECISION_STATUS.notIn)})
        ORDER BY d.id DESC LIMIT 1
      ) AS net FROM "Quote" q WHERE ${where} ORDER BY q."updatedAt" DESC, q.id DESC`,
  );

  const sign = sort === "montant-asc" ? 1 : -1;

  return rows
    .map(({ id, state, net }) => {
      const draft = net === null ? readState(state) : null;

      return { id, amount: net ?? (draft ? totals(draft).total : null) };
    })
    .sort((a, b) => {
      if (a.amount === b.amount) return 0;

      if (a.amount === null) return 1;

      if (b.amount === null) return -1;

      return sign * (a.amount - b.amount);
    })
    .slice(offset, offset + QUOTES_PAGE)
    .map(({ id }) => id);
}

export async function listQuotes(
  shop: string,
  search = "",
  filter = "all",
  /** Page numérotée, bornée après filtrage. */
  page = 1,
  owner: OwnerScope = null,
  sort: QuoteSort = "date-desc",
  relation: QuoteRelation = {},
) {
  const term = `%${search.replace(/[\\%_]/g, "\\$&")}%`;

  const states = {
    all: Prisma.sql`q.status NOT IN ('archived', 'deleted')`,
    // Constat 23 (15/12/2026) : la corbeille disparaît, ses devis sont archivés.
    archived: Prisma.sql`q.status IN ('archived', 'deleted')`,
    // Lien client créé, jamais ouvert (Cyril, 05/12/2026).
    unopened: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "QuoteShare" s WHERE s."quoteId"=q.id AND s."revokedAt" IS NULL) AND NOT EXISTS(SELECT 1 FROM "QuoteShare" s WHERE s."quoteId"=q.id AND s."firstViewedAt" IS NOT NULL)`,
    viewed: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "QuoteShare" s WHERE s."quoteId"=q.id AND s."firstViewedAt" IS NOT NULL)`,
    deleted: Prisma.sql`q.status IN ('archived', 'deleted')`,
    ordered: Prisma.sql`q.status = 'converted'`,
    accepted: Prisma.sql`q.status IN ('accepted', 'converted')`,
    draft: Prisma.sql`q.status = 'draft' AND NOT EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL)`,
    ready: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" IS NULL)`,
    sent: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" IS NOT NULL)`,
    ongoing: Prisma.sql`q.status = 'draft' AND NOT EXISTS(SELECT 1 FROM "Conversion" c WHERE c."quoteId"=q.id AND (c.status IN ('creating', 'uncertain') OR c."orderStatus" IN ('creating', 'uncertain')))`,
    open: Prisma.sql`q.status = 'draft' AND NOT EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" IS NOT NULL)`,
    relance: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."publishedNumber" IS NOT NULL AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" < ${followUpCutoff(new Date())}) AND NOT EXISTS(SELECT 1 FROM "Conversion" c WHERE c."quoteId"=q.id AND (c.status IN ('creating', 'uncertain') OR c."orderStatus" IN ('creating', 'uncertain')))`,
  };

  const lineSql =
    search.trim().length >= LINE_SEARCH_MIN
      ? Prisma.sql` OR q."lineSearch" ILIKE ${term} ESCAPE '\\' OR EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r."publishedNumber" IS NOT NULL AND r."lineSearch" ILIKE ${term} ESCAPE '\\')`
      : Prisma.empty;

  const base = Prisma.sql`q.shop=${shop} AND ${ownerSql(owner)} AND ${linked(relation)} AND (q.title ILIKE ${term} ESCAPE '\\' OR q.customer ILIKE ${term} ESCAPE '\\' OR q.number ILIKE ${term} ESCAPE '\\'${lineSql})`;
  const status = isKeyOf(states, filter) ? states[filter] : states.all;

  const [{ total, ...counts }] = await db.$queryRaw<{
    total: number;
    all: number;
    open: number;
    sent: number;
    accepted: number;
    archived: number;
  }[]>(Prisma.sql`SELECT
      COUNT(*) FILTER (WHERE ${status})::int AS total,
      COUNT(*) FILTER (WHERE ${states.all})::int AS "all",
      COUNT(*) FILTER (WHERE ${states.open})::int AS "open",
      COUNT(*) FILTER (WHERE ${states.sent})::int AS sent,
      COUNT(*) FILTER (WHERE ${states.accepted})::int AS accepted,
      COUNT(*) FILTER (WHERE ${states.archived})::int AS archived
    FROM "Quote" q WHERE ${base}`);

  const pagination = { ...pageWindow(page, total), key: "page" };
  const ids = await sortedQuoteIds(Prisma.sql`${base} AND ${status}`, sort, pagination.offset);

  const quotes = await db.quote.findMany({
    where: { shop, ...ownerWhere(owner), id: { in: ids } },
    include: {
      owner: { select: { name: true } },
      conversion: { select: { status: true } },
      shares: { select: { createdAt: true, views: true, lastViewedAt: true, revokedAt: true } },
      // Décision en cours : accepté, contresigné, facturé ou commande directe (constat 34).
      decisions: {
        where: { status: LIVE_DECISION_STATUS },
        orderBy: { id: "desc" },
        take: 1,
        select: { direct: true, status: true, deadline: true, net: true },
      },
      revisions: {
        where: { publishedNumber: { not: null } },
        orderBy: { version: "desc" },
        select: {
          version: true,
          publishedNumber: true,
          sentAt: true,
          pdfGeneratedAt: true,
        },
      },
    },
  });

  const rank = new Map(ids.map((id, i) => [id, i]));
  quotes.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);

  return { quotes, total, counts, pagination, more: pagination.current < pagination.count };
}

export async function getQuote(shop: string, id: number) {
  if (!Number.isSafeInteger(id) || id < 1)
    throw new Response("Devis introuvable", { status: 404 });
  const q = await db.quote.findFirst({
    where: { id, shop },
    include: {
      conversion: true,
      // Décision en cours : accepté, contresigné, facturé ou commande directe (constat 34).
      decisions: { where: { status: LIVE_DECISION_STATUS }, select: { direct: true, status: true, deadline: true } },
      revisions: {
        select: {
          version: true,
          createdAt: true,
          publishedNumber: true,
          issuedAt: true,
          sentAt: true,
          calculation: true,
          pdfGeneratedAt: true,
          documentMeta: true,
        },
        orderBy: { version: "desc" },
      },
    },
  });
  if (!q) throw new Response("Devis introuvable", { status: 404 });
  return q;
}
export async function assertQuoteAccess(
  shop: string,
  id: number,
  owner: OwnerScope,
) {
  if (owner === null) return;
  if (!Number.isSafeInteger(id) || id < 1)
    throw new Response("Devis introuvable", { status: 404 });
  const q = await db.quote.findFirst({
    where: { id, shop, ...ownerWhere(owner) },
    select: { id: true },
  });
  if (!q) throw new Response("Devis introuvable", { status: 404 });
}

async function numberSeries(ownerId: number | null): Promise<{ key: string; prefix: string }> {
  const common = { key: "*", prefix: "MD" };
  if (!ownerId) return common;
  const user = await db.user.findUnique({
    where: { id: ownerId },
    select: { role: true, house: true, officeId: true },
  });
  if (user?.role !== "architect" || user.house) return common;
  const office = user.officeId ?? ownerId;
  const firm = await db.firmProfile.findUnique({ where: { userId: office }, select: { name: true } });
  let prefix = initials(firm?.name ?? "");
  const members = (
    await db.user.findMany({
      where: { OR: [{ id: office }, { officeId: office }] },
      select: { id: true },
    })
  ).map((u) => u.id);
  const taken = await db.quote.findFirst({
    where: {
      number: { startsWith: `${prefix}-` },
      OR: [{ ownerId: null }, { ownerId: { notIn: members } }],
    },
    select: { id: true },
  });
  if (taken || prefix === "MD") prefix = `${prefix}${office}`;
  return { key: `bureau:${office}`, prefix };
}

export function initials(name: string) {
  const skip = new Set(["SRL", "SA", "SC", "SNC", "SCOMM", "SPRL", "ASBL", "BV", "NV", "ET", "DE", "DU", "DES", "LA", "LE", "LES", "D", "L"]);
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w && !skip.has(w));
  const out = words.map((w) => w[0]).join("").slice(0, 3);
  return out.length >= 2 ? out : (words[0] ?? "D").slice(0, 3).padEnd(2, "X");
}

export async function createQuote(
  shop: string,
  state: QuoteState = emptyQuote(),
  ownerId: number | null = null,
) {
  const s = quoteSchema.parse({ ...state, validity: validityFrom() });
  const series = await numberSeries(ownerId);
  return db.$transaction(async (tx) => {
    const year = brusselsYear();
    let value: number;
    if (series.key === "*") {
      const priorCounter = await tx.quoteCounter.aggregate({
        where: { year, shop: "*" },
        _max: { value: true },
      });
      const counter = await tx.quoteCounter.upsert({
        where: { shop_year: { shop: "*", year } },
        create: { shop: "*", year, value: (priorCounter._max.value ?? 0) + 1 },
        update: { value: { increment: 1 } },
      });
      value = counter.value;
    } else {
      const counter = await tx.quoteCounter.upsert({
        where: { shop_year: { shop: series.key, year } },
        create: { shop: series.key, year, value: 1 },
        update: { value: { increment: 1 } },
      });
      value = counter.value;
    }
    return tx.quote.create({
      data: {
        shop,
        number: `${series.prefix}-${year}-${String(value).padStart(4, "0")}`,
        title: s.project,
        customer: s.client,
        ...storedState(s),
        ownerId: ownerId || null,
        revisions: { create: { version: 1, ...storedState(s) } },
      },
    });
  });
}

export async function saveQuote(
  shop: string,
  id: number,
  version: number,
  raw: Received,
  forceRevision = false,
  { retry = false }: { retry?: boolean } = {},
) {
  const owner = await db.quote.findFirst({ where: { id, shop }, select: { ownerId: true } });
  const s = quoteSchema.parse({
    ...withShopGrossPrices(quoteSchema.parse(raw)),
    validity: validityFrom(),
    vatFranchise: await ownerVatFranchise(owner?.ownerId),
  });
  return db.$transaction(async (tx) => {
    // Une relance peut atteindre le serveur avant la fin du premier envoi.
    // Lire la version confirmée une fois la transaction précédente terminée.
    await lockQuote(tx, id);
    const q = await tx.quote.findFirst({
      where: { id, shop, status: "draft" },
      include: { conversion: true },
    });
    // Réponse perdue après validation : seule la révision immédiatement
    // suivante, strictement identique à l'envoi rejoué, peut être reconnue.
    const replay = retry && !forceRevision && q?.version === version + 1 && q.state === JSON.stringify(s);
    if (!q || (q.version !== version && !replay))
      throw Error("Le devis a changé. Rechargez-le avant de modifier.");
    if (conversionLocks(q.conversion))
      throw Error(
        "Ce devis est verrouillé par sa conversion. Dupliquez-le pour un autre projet.",
      );
    if (!forceRevision && q.state === JSON.stringify(s)) return q.version;
    await tx.quote.update({
      where: { id },
      data: {
        ...storedState(s),
        title: s.project,
        customer: s.client,
        version: { increment: 1 },
      },
    });
    await tx.revision.create({
      data: { quoteId: id, version: version + 1, ...storedState(s) },
    });
    await tx.conversion.deleteMany({
      where: { quoteId: id, status: { in: ["preview", "rejected"] } },
    });
    return version + 1;
  });
}
// Le rangement ne crée pas de révision. La date distingue deux passages
// par le même statut, même si les écritures se suivent à la milliseconde.
function nextStatusDate(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

export async function archiveQuote(
  shop: string,
  id: number,
  version: number,
  loss: { reason: LossReason | null; note: string } = { reason: null, note: "" },
  expectedUpdatedAt?: number,
) {
  return db.$transaction(async (tx) => {
    await lockQuote(tx, id);
    const q = await tx.quote.findFirst({
      where: { id, shop, version, status: { notIn: ["archived", "deleted"] } },
      select: { status: true, updatedAt: true, conversion: true },
    });
    if (!q || (expectedUpdatedAt !== undefined && q.updatedAt.getTime() !== expectedUpdatedAt))
      throw Error("Le devis a changé. Rechargez la page.");
    if (conversionPending(q.conversion))
      throw Error("Vérifiez la conversion avant archivage.");
    const lost = loss.reason && canDeclareLoss(q.status) ? loss : null;
    const archivedAt = nextStatusDate(q.updatedAt);
    await tx.quote.update({
      where: { id },
      data: {
        status: "archived",
        updatedAt: archivedAt,
        lostReason: lost?.reason ?? null,
        lostNote: lost?.note ?? "",
        lostAt: lost ? archivedAt : null,
      },
    });
    // « Annuler » reconnaît le lien fermé par cet archivage précis.
    await tx.quoteShare.updateMany({ where: { quoteId: id, revokedAt: null }, data: { revokedAt: archivedAt } });
    return archivedAt.getTime();
  });
}
export async function markSent(shop: string, id: number, version: number) {
  const quote = await getQuote(shop, id);
  if (["archived", "deleted"].includes(quote.status))
    throw Error("Restaurez le devis avant de déclarer son envoi.");
  const result = await db.revision.updateMany({
    where: {
      quoteId: id,
      version,
      publishedNumber: { not: null },
      pdfGeneratedAt: { not: null },
      sentAt: null,
    },
    data: { sentAt: new Date() },
  });
  if (!result.count)
    throw Error("Cette version est déjà transmise ou n’est pas figée.");
}
/**
 * Délai pendant lequel « Annuler » défait « Marquer comme envoyé » : le
 * message dure 10 s, plus longtemps sous la souris.
 */
export const UNSEND_WINDOW_MS = 5 * 60_000;

/**
 * « Annuler » après « Marquer comme envoyé » : la version redevient à envoyer.
 * Seulement un envoi déclaré à la main, dans le délai : un lien copié ou un
 * e-mail parti reste un envoi (relecture du 15/12/2026). Rend false sinon.
 */
export async function unmarkSent(shop: string, id: number, version: number, now = new Date()) {
  await getQuote(shop, id);
  const result = await db.revision.updateMany({
    where: {
      quoteId: id,
      version,
      sentAt: { gte: new Date(now.getTime() - UNSEND_WINDOW_MS) },
      shares: { none: { OR: [{ copiedAt: { not: null } }, { mailedAt: { not: null } }] } },
    },
    data: { sentAt: null },
  });
  return result.count > 0;
}
export async function restoreRevision(
  shop: string,
  id: number,
  version: number,
  sourceVersion: number,
) {
  await getQuote(shop, id);
  const r = await db.revision.findUnique({
    where: { quoteId_version: { quoteId: id, version: sourceVersion } },
  });
  if (!r) throw Error("Version introuvable.");
  return saveQuote(shop, id, version, JSON.parse(r.state));
}

/**
 * État métier d'un devis sorti des archives (audit,
 * constat 71) : le rangement ne remet jamais un devis accepté, contresigné,
 * facturé ou payé en brouillon. Une décision active le garde « accepted » ;
 * une commande Shopify complète le garde « converted ».
 */
async function businessStatus(tx: Pick<typeof db, "quoteDecision" | "conversion">, id: number) {
  const [decision, conversion] = await Promise.all([
    tx.quoteDecision.count({ where: { quoteId: id, status: LIVE_DECISION_STATUS } }),
    tx.conversion.findUnique({ where: { quoteId: id }, select: { status: true } }),
  ]);
  if (conversion?.status === "complete") return "converted";
  return decision ? "accepted" : "draft";
}

export async function unarchiveQuote(
  shop: string,
  id: number,
  version: number,
  /**
   * « Annuler » juste après l'archivage (constat 23, 15/12/2026) : le lien
   * client fermé par cet archivage se rouvre. Une restauration plus tardive,
   * depuis le devis, ne le rouvre pas.
   */
  { undo = false, expectedUpdatedAt }: { undo?: boolean; expectedUpdatedAt?: number } = {},
) {
  await db.$transaction(async (tx) => {
    await lockQuote(tx, id);
    const q = await tx.quote.findFirst({
      // Un devis mis à la corbeille avant le 15/12/2026 se restaure de même.
      where: { id, shop, version, status: { in: ["archived", "deleted"] } },
      select: { updatedAt: true },
    });
    if (!q || (expectedUpdatedAt !== undefined && q.updatedAt.getTime() !== expectedUpdatedAt))
      throw Error("Ce devis a changé. Rechargez-le.");
    await tx.quote.update({
      where: { id },
      // Restauré, le devis n'est plus perdu.
      data: {
        status: await businessStatus(tx, id),
        updatedAt: nextStatusDate(q.updatedAt),
        lostReason: null,
        lostNote: "",
        lostAt: null,
      },
    });
    if (undo && Date.now() - q.updatedAt.getTime() < UNDO_WINDOW_MS)
      await tx.quoteShare.updateMany({
        where: {
          quoteId: id,
          replacedAt: null,
          revokedAt: q.updatedAt,
          expiresAt: { gt: new Date() },
        },
        data: { revokedAt: null },
      });
  });
}

/** Délai pendant lequel « Annuler » rouvre le lien fermé par l'archivage. */
const UNDO_WINDOW_MS = 5 * 60 * 1000;

export async function unreadableQuote(shop: string, id: number) {
  const q = await getQuote(shop, id);
  if (readState(q.state)) return null;
  const versions = await db.revision.findMany({
    where: { quoteId: id },
    orderBy: { version: "desc" },
    select: { version: true, createdAt: true, publishedNumber: true, state: true },
  });
  const source = versions.find((r) => readState(r.state));
  return {
    id: q.id,
    number: q.number,
    title: q.title,
    version: q.version,
    status: q.status,
    source: source
      ? { version: source.version, createdAt: source.createdAt.toISOString(), publishedNumber: source.publishedNumber }
      : null,
  };
}

export async function repairQuote(shop: string, id: number, version: number) {
  const broken = await unreadableQuote(shop, id);
  if (!broken) throw Error("Ce devis est lisible : rien à réparer.");
  if (!broken.source) throw Error("Aucune version lisible : Mikado Pro doit reprendre ce devis.");
  if (broken.status !== "draft")
    throw Error("Ce devis n'est plus un brouillon : Mikado Pro le reprend avec vous.");
  if (broken.version !== version) throw Error("Ce devis a changé. Rechargez la page.");
  await restoreRevision(shop, id, version, broken.source.version);
  return broken.source;
}
