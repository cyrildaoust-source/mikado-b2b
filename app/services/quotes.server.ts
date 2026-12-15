import { Prisma } from "@prisma/client";
import { canDeclareLoss, type LossReason } from "../domain/loss";
import db from "../db.server";
import { ownerWhere, type OwnerScope } from "./context.server";
import { quoteSchema, emptyQuote, readState, withExactGross, validityFrom, type QuoteState } from "../domain/quote";
import { followUpCutoff } from "../domain/dashboard";
import { ownerVatFranchise } from "./seller.server";

const brusselsYear = (d = new Date()) =>
  Number(d.toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" }).slice(0, 4));
/** Motif POSIX qui trouve le terme dans « sku », « name » ou « vendor » d'une ligne. */
export function lineSearchPattern(search: string) {
  const t = search.trim();
  if (t.length < 2) return null;
  // Texte tel que JSON.stringify l'écrit, puis échappé pour l'expression régulière.
  const json = JSON.stringify(t).slice(1, -1);
  const re = json.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return `"(sku|name|vendor)":"([^"\\\\]|\\\\.)*${re}`;
}
export async function listQuotes(
  shop: string,
  search = "",
  filter = "all",
  page = 1,
  owner: OwnerScope = null,
) {
  const term = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const states: Record<string, Prisma.Sql> = {
    // Constat 23 (15/12/2026) : la corbeille disparaît, ses devis sont archivés.
    archived: Prisma.sql`q.status IN ('archived', 'deleted')`,
    // Lien client créé, jamais ouvert (Cyril, 05/12/2026).
    unopened: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "QuoteShare" s WHERE s."quoteId"=q.id AND s."revokedAt" IS NULL) AND NOT EXISTS(SELECT 1 FROM "QuoteShare" s WHERE s."quoteId"=q.id AND s."firstViewedAt" IS NOT NULL)`,
    // Lien ouvert par le client, pas encore accepté.
    viewed: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "QuoteShare" s WHERE s."quoteId"=q.id AND s."firstViewedAt" IS NOT NULL)`,
    deleted: Prisma.sql`q.status IN ('archived', 'deleted')`,
    ordered: Prisma.sql`q.status = 'converted'`,
    // « Acceptés ou commandés » (constat 34) : même périmètre que la carte « Acceptés ».
    accepted: Prisma.sql`q.status IN ('accepted', 'converted')`,
    draft: Prisma.sql`q.status = 'draft' AND NOT EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL)`,
    ready: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" IS NULL)`,
    sent: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" IS NOT NULL)`,
    // « Devis ouverts » du tableau de bord : brouillons et PDF prêts, pas encore envoyés.
    open: Prisma.sql`q.status = 'draft' AND NOT EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" IS NOT NULL)`,
    // Même règle que le compteur « À relancer » du tableau de bord
    // (domain/dashboard.ts, needsFollowUp) : révision en cours envoyée depuis
    // FOLLOW_UP_DAYS jours ou plus, sans commande en cours de vérification.
    relance: Prisma.sql`q.status = 'draft' AND EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r.version=q.version AND r."publishedNumber" IS NOT NULL AND r."pdfGeneratedAt" IS NOT NULL AND r."sentAt" < ${followUpCutoff(new Date())}) AND NOT EXISTS(SELECT 1 FROM "Conversion" c WHERE c."quoteId"=q.id AND (c.status IN ('creating', 'uncertain') OR c."orderStatus" IN ('creating', 'uncertain')))`,
  };
  const ownerSql =
    owner === null
      ? Prisma.sql`1=1`
      : Array.isArray(owner)
        ? Prisma.sql`q."ownerId" IN (${Prisma.join(owner.length ? owner : [-1])})`
        : Prisma.sql`q."ownerId"=${owner}`;
  // Constat 58 : référence, marque ou désignation d'une ligne, dans le
  // brouillon ou une révision envoyée. Lu dans le texte JSON, sans le
  // décoder : un devis illisible ne fait pas échouer la recherche.
  const linePattern = lineSearchPattern(search);
  const lineSql = linePattern
    ? Prisma.sql` OR q.state ~* ${linePattern} OR EXISTS(SELECT 1 FROM "Revision" r WHERE r."quoteId"=q.id AND r."publishedNumber" IS NOT NULL AND r.state ~* ${linePattern})`
    : Prisma.empty;
  const where = Prisma.sql`q.shop=${shop} AND ${ownerSql} AND (q.title ILIKE ${term} ESCAPE '\\' OR q.customer ILIKE ${term} ESCAPE '\\' OR q.number ILIKE ${term} ESCAPE '\\'${lineSql}) AND ${states[filter] || Prisma.sql`q.status NOT IN ('archived', 'deleted')`}`;
  const count = await db.$queryRaw<{ n: bigint }[]>(
    Prisma.sql`SELECT COUNT(*) AS n FROM "Quote" q WHERE ${where}`,
  );
  const total = Number(count[0].n),
    pages = Math.max(1, Math.ceil(total / 25)),
    current = Math.min(Math.max(1, page), pages);
  const ids = await db.$queryRaw<{ id: number }[]>(
    Prisma.sql`SELECT q.id FROM "Quote" q WHERE ${where} ORDER BY q."updatedAt" DESC, q.id DESC LIMIT 25 OFFSET ${(current - 1) * 25}`,
  );
  const quotes = await db.quote.findMany({
    where: { shop, id: { in: ids.map((q) => q.id) } },
    // ownerId déjà filtré par la requête ci-dessus.
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    include: {
      owner: { select: { name: true } },
      conversion: { select: { status: true } },
      shares: { select: { createdAt: true, views: true, lastViewedAt: true, revokedAt: true } },
      // Décision en cours : accepté, contresigné, facturé ou commande directe (constat 34).
      decisions: { where: { status: { notIn: ["reopened", "cancelled"] } }, select: { direct: true, status: true, deadline: true } },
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
  return { quotes, total, page: current, pages };
}
export async function getQuote(shop: string, id: number) {
  if (!Number.isSafeInteger(id) || id < 1)
    throw new Response("Devis introuvable", { status: 404 });
  const q = await db.quote.findFirst({
    where: { id, shop },
    include: {
      conversion: true,
      // Décision en cours : accepté, contresigné, facturé ou commande directe (constat 34).
      decisions: { where: { status: { notIn: ["reopened", "cancelled"] } }, select: { direct: true, status: true, deadline: true } },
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
/** Refuse l'accès à un devis d'une autre architecte (404, sans le révéler). */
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

/**
 * Suite de numéros d'un devis (audit architecte du 12/12/2026) : chaque bureau
 * d'architecte a la sienne, préfixée de ses initiales (« AVW-2026-0001 »).
 * Le client ne lit plus un numéro Mikado, et un bureau ne devine plus le
 * volume de la plateforme. Mikado Deco garde « MD- » et la suite commune.
 */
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
  // Deux bureaux aux mêmes initiales : le second ajoute son numéro.
  // Un devis sans titulaire (compte supprimé) compte aussi : un filtre sur la
  // relation l'écarterait, et son numéro reviendrait.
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

/** Initiales d'un nom de bureau : « Atelier Vandenbroucke & Associés SRL » → « AVA ». */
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
  // Validité fixe d'un mois, comptée à partir d'aujourd'hui (copie comprise).
  const s = quoteSchema.parse({ ...state, validity: validityFrom() });
  const series = await numberSeries(ownerId);
  return db.$transaction(async (tx) => {
    // Année à Bruxelles : un devis créé le 1er janvier à 0 h 30 est de la
    // nouvelle année, même si le serveur compte en UTC.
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
        state: JSON.stringify(s),
        ownerId: ownerId || null,
        revisions: { create: { version: 1, state: JSON.stringify(s) } },
      },
    });
  });
}

export async function saveQuote(
  shop: string,
  id: number,
  version: number,
  raw: unknown,
  forceRevision = false,
) {
  // Deuxième lecture : la livraison en % se recalcule sur les montants marqués.
  // Validité fixe d'un mois à partir de ce jour : le PDF préparé vaut un mois.
  const owner = await db.quote.findFirst({ where: { id, shop }, select: { ownerId: true } });
  const s = quoteSchema.parse({
    ...withExactGross(quoteSchema.parse(raw)),
    validity: validityFrom(),
    vatFranchise: await ownerVatFranchise(owner?.ownerId),
  });
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findFirst({
      where: { id, shop, version, status: "draft" },
      include: { conversion: true },
    });
    if (!q) throw Error("Le devis a changé. Rechargez-le avant de modifier.");
    if (
      q.conversion &&
      ["creating", "uncertain", "complete"].includes(q.conversion.status)
    )
      throw Error(
        "Ce devis est verrouillé par sa conversion. Dupliquez-le pour un autre projet.",
      );
    if (!forceRevision && q.state === JSON.stringify(s)) return version;
    await tx.quote.update({
      where: { id },
      data: {
        state: JSON.stringify(s),
        title: s.project,
        customer: s.client,
        version: { increment: 1 },
      },
    });
    await tx.revision.create({
      data: { quoteId: id, version: version + 1, state: JSON.stringify(s) },
    });
    await tx.conversion.deleteMany({
      where: { quoteId: id, status: { in: ["preview", "rejected"] } },
    });
    return version + 1;
  });
}
export async function archiveQuote(
  shop: string,
  id: number,
  version: number,
  loss: { reason: LossReason | null; note: string } = { reason: null, note: "" },
) {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findFirst({
      where: { id, shop, version, status: { not: "deleted" } },
      include: { conversion: true },
    });
    if (!q) throw Error("Le devis a changé. Rechargez la page.");
    if (q.conversion && ["creating", "uncertain"].includes(q.conversion.status))
      throw Error("Vérifiez la conversion avant archivage.");
    // Devis perdu (14/12/2026) : un motif seulement pour un devis qui n'est
    // ni accepté ni commandé ; sinon, simple rangement.
    const lost = loss.reason && canDeclareLoss(q.status) ? loss : null;
    await tx.quote.update({
      where: { id },
      data: {
        status: "archived",
        lostReason: lost?.reason ?? null,
        lostNote: lost?.note ?? "",
        lostAt: lost ? new Date() : null,
      },
    });
    // Constat 25 : archiver retire le lien client ; restaurer ne le rouvre pas.
    await tx.quoteShare.updateMany({ where: { quoteId: id, revokedAt: null }, data: { revokedAt: new Date() } });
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
    throw Error("Cette révision est déjà transmise ou n’est pas figée.");
}
/** « Annuler » après « Marquer comme envoyé » : la version redevient à envoyer. */
export async function unmarkSent(shop: string, id: number, version: number) {
  await getQuote(shop, id);
  await db.revision.updateMany({
    where: { quoteId: id, version, sentAt: { not: null } },
    data: { sentAt: null },
  });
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
 * État métier d'un devis sorti des archives ou de la corbeille (audit,
 * constat 71) : le rangement ne remet jamais un devis accepté, contresigné,
 * facturé ou payé en brouillon. Une décision active le garde « accepted » ;
 * une commande Shopify complète le garde « converted ».
 */
async function businessStatus(tx: Pick<typeof db, "quoteDecision" | "conversion">, id: number) {
  const [decision, conversion] = await Promise.all([
    tx.quoteDecision.count({ where: { quoteId: id, status: { notIn: ["reopened", "cancelled"] } } }),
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
   * depuis le devis, ne le rouvre pas (constat 25).
   */
  { undo = false }: { undo?: boolean } = {},
) {
  const q = await getQuote(shop, id);
  await db.$transaction(async (tx) => {
    const result = await tx.quote.updateMany({
      // Un devis mis à la corbeille avant le 15/12/2026 se restaure de même.
      where: { id, shop, version, status: { in: ["archived", "deleted"] } },
      // Restauré, le devis n'est plus perdu.
      data: { status: await businessStatus(tx, id), lostReason: null, lostNote: "", lostAt: null },
    });
    if (!result.count) throw Error("Ce devis a changé. Rechargez-le.");
    const archivedAt = new Date(q.updatedAt).getTime();
    if (undo && Date.now() - archivedAt < UNDO_WINDOW_MS)
      await tx.quoteShare.updateMany({
        where: {
          quoteId: id,
          replacedAt: null,
          revokedAt: { gte: new Date(archivedAt - 5000) },
          expiresAt: { gt: new Date() },
        },
        data: { revokedAt: null },
      });
  });
}

/** Délai pendant lequel « Annuler » rouvre le lien fermé par l'archivage. */
const UNDO_WINDOW_MS = 5 * 60 * 1000;

// La suppression est réversible et ne détruit aucun PDF ni historique.
export async function trashQuote(shop: string, id: number, version: number) {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findFirst({
      where: { id, shop, version, status: { in: ["draft", "archived"] } },
      include: { conversion: true },
    });
    if (!q) throw Error("Ce devis a changé. Rechargez la page.");
    if (
      q.conversion &&
      ["creating", "uncertain", "complete"].includes(q.conversion.status)
    )
      throw Error(
        "Ce devis est lié à une commande. Utilisez les archives pour conserver son suivi.",
      );
    await tx.quote.update({ where: { id }, data: { status: "deleted" } });
    // Constat 25 : la corbeille retire le lien client ; restaurer ne le rouvre pas.
    await tx.quoteShare.updateMany({ where: { quoteId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  });
}
export async function restoreTrashedQuote(
  shop: string,
  id: number,
  version: number,
) {
  await db.$transaction(async (tx) => {
    const result = await tx.quote.updateMany({
      where: { id, shop, version, status: "deleted" },
      data: { status: await businessStatus(tx, id) },
    });
    if (!result.count) throw Error("Ce devis a changé. Rechargez la page.");
  });
}

/**
 * Constat 70 : devis dont l'état enregistré est illisible. La réparation
 * reprend la dernière version lisible, comme « Reprendre cette version » :
 * une nouvelle version est ajoutée, l'état illisible reste dans l'historique.
 */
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
