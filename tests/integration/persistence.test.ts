import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  emptyQuote,
  amount,
  quoteSections,
  removeLine,
} from "../../app/domain/quote";
import { demoLines, type Admin } from "../../app/services/shopify-api.server";
import {
  createQuote,
  getQuote,
  saveQuote,
  archiveQuote,
  markSent,
  restoreRevision,
  listQuotes,
  unarchiveQuote,
} from "../../app/services/quotes.server";
import {
  previewConversion,
  publishQuote as publishSnapshot,
  convertQuote,
  reconcile,
} from "../../app/services/conversion.server";
async function publishQuote(
  shop: string,
  id: number,
  version: number,
  admin: Admin,
) {
  await publishSnapshot(shop, id, version, admin);
  await db.revision.update({
    where: { quoteId_version: { quoteId: id, version } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("test-pdf") },
  });
}
const shop = `test-${Date.now()}.local`;
function state() {
  const s = emptyQuote();
  s.shipping = {
    ...s.shipping,
    address1: "Rue du Test 1",
    city: "Bruxelles",
    zip: "1000",
  };
  s.groups = [
    {
      id: "g",
      syncQty: true,
      sectionId: "test-section",
      section: "Salle",
      selected: "a",
      items: [{ ...demoLines[0], id: "a" }],
    },
  ];
  return s;
}
function mock(
  failure: "network" | "denied" | null = null,
  netDelta = 0,
  createdDelta = 0,
) {
  let calls = 0,
    created = false;
  const bag = (n: number) => ({
    presentmentMoney: { amount: amount(n), currencyCode: "EUR" },
  });
  const admin: Admin = {
    graphql: async (query, options) => {
      let data;
      if (query.includes("draftOrderCalculate")) {
        // SAFETY: variables envoyées par draftInput, relues par le test.
        const input = options?.variables?.input as {
          lineItems: { uuid: string; quantity: number }[];
        };
        data = {
          draftOrderCalculate: {
            calculatedDraftOrder: {
              totalPriceSet: bag(12100 + netDelta),
              totalTaxSet: bag(2100),
              subtotalPriceSet: bag(10000 + netDelta),
              taxesIncluded: false,
              taxLines: [{ rate: 0.21, priceSet: bag(2100) }],
              lineItems: input.lineItems.map((i) => ({
                ...i,
                discountedTotalSet: bag(10000),
              })),
            },
            userErrors: [],
          },
        };
      } else if (query.includes("draftOrderCreate")) {
        calls++;
        if (failure === "denied") throw new Response("Denied", { status: 403 });
        created = true;
        if (failure === "network") throw Error("connexion interrompue");
        data = {
          draftOrderCreate: {
            draftOrder: {
              id: "gid://shopify/DraftOrder/123",
              name: "#D123",
              totalPriceSet: bag(12100),
            },
            userErrors: [],
          },
        };
      } else if (query.includes("draftOrders"))
        data = {
          draftOrders: {
            nodes: created
              ? [{ id: "gid://shopify/DraftOrder/123", name: "#D123" }]
              : [],
          },
        };
      else if (query.includes("InspectDraft"))
        data = {
          draftOrder: {
            id: "gid://shopify/DraftOrder/123",
            name: "#D123",
            totalPriceSet: bag(12100 + createdDelta),
            totalTaxSet: bag(2100),
            lineItems: {
              nodes: [
                {
                  uuid: "a",
                  quantity: 1,
                  variant: null,
                  discountedTotalSet: bag(10000),
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        };
      else
        data = {
          shop: { name: "Test", currencyCode: "EUR", taxesIncluded: false },
        };
      return Response.json({ data });
    },
  };
  return {
    admin,
    count: () => calls,
    simulateExisting: () => {
      created = true;
    },
  };
}
test("les nouvelles tentatives simultanées d’un même envoi confirment une seule révision", async () => {
  const { id, version } = await createQuote(shop, state());
  const s = { ...state(), project: "Même envoi" };
  const versions = await Promise.all(
    Array.from({ length: 4 }, () => saveQuote(shop, id, version, s, false, { retry: true })),
  );
  assert.deepEqual(versions, Array(4).fill(version + 1));
  assert.equal(await db.revision.count({ where: { quoteId: id } }), 2);
});
test("isolation, concurrence, snapshots et archivage", async () => {
  const q = await createQuote(shop, state());
  try {
    await assert.rejects(() => getQuote("other.local", q.id));
    const s = state();
    s.project = "Modifié";
    await saveQuote(shop, q.id, 1, s);
    await assert.rejects(() => saveQuote(shop, q.id, 1, s));
    // Une réponse perdue permet de reconnaître l'envoi exact, jamais
    // d'appliquer une autre saisie depuis la version dépassée.
    assert.equal(await saveQuote(shop, q.id, 1, s, false, { retry: true }), 2);
    await assert.rejects(
      () => saveQuote(shop, q.id, 1, { ...s, project: "Concurrent" }, false, { retry: true }),
      /a changé/,
    );
    const r = await db.revision.findUniqueOrThrow({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
    });
    assert.equal(JSON.parse(r.state).project, "Nouveau projet");
    await archiveQuote(shop, q.id, 2);
    const archived = await getQuote(shop, q.id);
    assert.equal(archived.version, 2);
    assert.equal(archived.status, "archived");
    await assert.rejects(() => saveQuote(shop, q.id, 2, s));
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});

test("suppression du premier article : ordre du lot conservé après sauvegarde", async () => {
  const tenant = `${shop}-remove-first-line`;
  const s = state();
  const baseGroup = s.groups[0];
  s.groups = [
    {
      ...baseGroup,
      id: "relax",
      sectionId: "relax",
      section: "Coin Relax",
      selected: "sofa",
      items: [{ ...baseGroup.items[0], id: "sofa", name: "Canapé" }],
    },
    {
      ...baseGroup,
      id: "meeting-first",
      sectionId: "meeting-room-1",
      section: "Salle de réunion 1",
      selected: "steelcut",
      items: [{ ...baseGroup.items[0], id: "steelcut", name: "Steelcut" }],
    },
    {
      ...baseGroup,
      id: "ceo",
      sectionId: "ceo",
      section: "Bureau CEO",
      selected: "ceo-chair",
      items: [{ ...baseGroup.items[0], id: "ceo-chair", name: "Fauteuil" }],
    },
    {
      ...baseGroup,
      id: "meeting-second",
      sectionId: "meeting-room-1",
      section: "Salle de réunion 1",
      selected: "remix",
      items: [{ ...baseGroup.items[0], id: "remix", name: "Remix 962" }],
    },
  ];
  const q = await createQuote(tenant, s);
  try {
    await saveQuote(tenant, q.id, 1, removeLine(s, "steelcut"));
    const saved = JSON.parse((await getQuote(tenant, q.id)).state);
    const sections = quoteSections(saved);
    assert.deepEqual(
      sections.map((section) => section.title),
      ["Coin Relax", "Salle de réunion 1", "Bureau CEO"],
    );
    assert.equal(sections[1].groups[0].items[0].name, "Remix 962");
  } finally {
    await db.quote.deleteMany({ where: { shop: tenant } });
  }
});
test("révisions commerciales indépendantes des sauvegardes et restauration", async () => {
  const q = await createQuote(shop, state()),
    m = mock();
  try {
    let s = state();
    for (let i = 1; i <= 3; i++) {
      s = { ...s, project: `Projet ${i}` };
      await saveQuote(shop, q.id, i, s);
    }
    await publishQuote(shop, q.id, 4, m.admin);
    await publishQuote(shop, q.id, 4, m.admin);
    let r = (await getQuote(shop, q.id)).revisions.find(
      (r) => r.version === 4,
    )!;
    assert.equal(r.publishedNumber, 1);
    await markSent(shop, q.id, 4);
    await restoreRevision(shop, q.id, 4, 1);
    await publishQuote(shop, q.id, 5, m.admin);
    r = (await getQuote(shop, q.id)).revisions.find((r) => r.version === 5)!;
    assert.equal(r.publishedNumber, 2);
    assert.ok(
      (await getQuote(shop, q.id)).revisions.find((r) => r.version === 4)
        ?.sentAt,
    );
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("une seule création et édition verrouillée après conversion", async () => {
  const q = await createQuote(shop, state()),
    m = mock();
  try {
    await publishQuote(shop, q.id, 1, m.admin);
    await convertQuote(shop, q.id, 1, m.admin);
    await convertQuote(shop, q.id, 1, m.admin);
    assert.equal(m.count(), 1);
    await assert.rejects(() => saveQuote(shop, q.id, 1, state()));
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("réponse incertaine : recherche de la commande sans recréation", async () => {
  const q = await createQuote(shop, state()),
    m = mock("network");
  try {
    await publishQuote(shop, q.id, 1, m.admin);
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    assert.equal((await getQuote(shop, q.id)).conversion?.status, "uncertain");
    await reconcile(shop, q.id, m.admin);
    assert.equal((await getQuote(shop, q.id)).conversion?.status, "complete");
    assert.equal(m.count(), 1);
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("refus HTTP explicite ne verrouille pas définitivement", async () => {
  const q = await createQuote(shop, state()),
    m = mock("denied");
  try {
    await publishQuote(shop, q.id, 1, m.admin);
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    assert.equal((await getQuote(shop, q.id)).conversion?.status, "rejected");
    await previewConversion(shop, q.id, 1, m.admin);
    assert.equal((await getQuote(shop, q.id)).conversion?.status, "preview");
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("écart HTVA supérieur à l’arrondi bloque publication et création", async () => {
  const q = await createQuote(shop, state()),
    m = mock(null, 2);
  try {
    await assert.rejects(() => publishQuote(shop, q.id, 1, m.admin));
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    assert.equal(m.count(), 0);
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("commande préexistante retrouvée après restauration, sans création", async () => {
  const q = await createQuote(shop, state()),
    m = mock();
  try {
    await publishQuote(shop, q.id, 1, m.admin);
    m.simulateExisting();
    await convertQuote(shop, q.id, 1, m.admin);
    assert.equal(m.count(), 0);
    assert.equal((await getQuote(shop, q.id)).conversion?.status, "complete");
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test.after(async () => {
  await db.$disconnect();
});

test("écart après création : identifiant conservé et aucune recréation", async () => {
  const q = await createQuote(shop, state()),
    m = mock(null, 0, 1);
  try {
    await publishQuote(shop, q.id, 1, m.admin);
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    const current = await getQuote(shop, q.id);
    assert.equal(current.conversion?.status, "uncertain");
    assert.equal(current.conversion?.draftId, "gid://shopify/DraftOrder/123");
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    assert.equal(m.count(), 1);
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("publication sans fichier ne permet pas de créer une commande", async () => {
  const q = await createQuote(shop, state()),
    m = mock();
  try {
    await publishSnapshot(shop, q.id, 1, m.admin);
    await assert.rejects(() => convertQuote(shop, q.id, 1, m.admin));
    assert.equal(m.count(), 0);
  } finally {
    await db.quote.delete({ where: { id: q.id } });
  }
});
test("recherche paginée, statut et restauration des archives", async () => {
  const ids: number[] = [];
  try {
    for (let i = 0; i < 27; i++) {
      const q = await createQuote(shop, {
        ...state(),
        project: `Recherche ${i}`,
      });
      ids.push(q.id);
    }
    const first = await listQuotes(shop, "Recherche", "all", 1),
      second = await listQuotes(shop, "Recherche", "all", 2);
    assert.equal(first.total, 27);
    assert.equal(first.quotes.length, 25);
    assert.equal(first.more, true);
    assert.equal(second.quotes.length, 2);
    assert.equal(second.more, false);
    assert.equal(second.pagination.current, 2);
    assert.equal(second.pagination.count, 2);
    assert.deepEqual([...first.quotes, ...second.quotes].map((q) => q.id), [...ids].reverse());
    const last = await listQuotes(shop, "Recherche", "all", 999);
    assert.deepEqual(last.quotes.map((q) => q.id), second.quotes.map((q) => q.id));
    assert.equal((await listQuotes("other.local", "Recherche")).total, 0);
    await archiveQuote(shop, ids[0], 1);
    assert.equal((await listQuotes(shop, "Recherche", "archived")).total, 1);
    await unarchiveQuote(shop, ids[0], 1);
    assert.equal((await listQuotes(shop, "Recherche", "all")).total, 27);
    assert.equal((await listQuotes(shop, "%", "all")).total, 0);
  } finally {
    await db.quote.deleteMany({ where: { id: { in: ids } } });
  }
});

test("statuts commerciaux, corbeille et restauration conservent les versions", async () => {
  const { unmarkSent } = await import("../../app/services/quotes.server");
  const { commercialStatus } = await import("../../app/domain/quote");
  const tenant = `${shop}-lifecycle`;
  try {
    const q = await createQuote(tenant, state());
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Brouillon");
    await assert.rejects(() => markSent(tenant, q.id, 1));
    await db.revision.update({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
      data: {
        publishedNumber: 1,
        pdfGeneratedAt: new Date(),
        pdf: Buffer.from("pdf"),
      },
    });
    assert.equal(
      commercialStatus(await getQuote(tenant, q.id)),
      "Prêt à envoyer · R1",
    );
    await markSent(tenant, q.id, 1);
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Envoyé · R1");
    // « Annuler » après « Marquer comme envoyé » : la version redevient à envoyer.
    await assert.rejects(() => unmarkSent("other-shop", q.id, 1));
    assert.equal(await unmarkSent(tenant, q.id, 1), true);
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Prêt à envoyer · R1");
    assert.equal(await unmarkSent(tenant, q.id, 1), false);
    await markSent(tenant, q.id, 1);
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Envoyé · R1");
    // Relecture du 15/12/2026 : passé le délai, ou une fois le lien copié ou
    // l'e-mail parti, « Annuler » ne défait plus l'envoi.
    const later = new Date(Date.now() + 6 * 60_000);
    assert.equal(await unmarkSent(tenant, q.id, 1, later), false);
    const rev = await db.revision.findUniqueOrThrow({ where: { quoteId_version: { quoteId: q.id, version: 1 } } });
    const share = await db.quoteShare.create({
      data: { quoteId: q.id, revisionId: rev.id, tokenHash: `t-${q.id}-${Date.now()}`, expiresAt: later, copiedAt: new Date() },
    });
    assert.equal(await unmarkSent(tenant, q.id, 1), false);
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Envoyé · R1");
    await db.quoteShare.update({ where: { id: share.id }, data: { copiedAt: null, mailedAt: new Date() } });
    assert.equal(await unmarkSent(tenant, q.id, 1), false);
    await db.quoteShare.delete({ where: { id: share.id } });
    // Ancienne corbeille : plus aucun geste n'y met un devis, ceux qui y
    // sont restent lisibles et se restaurent.
    await db.quote.update({ where: { id: q.id }, data: { status: "deleted" } });
    assert.equal((await listQuotes(tenant)).total, 0);
    assert.equal((await listQuotes(tenant, "", "deleted")).total, 1);
    await assert.rejects(() => saveQuote(tenant, q.id, 1, state()));
    await assert.rejects(() => markSent(tenant, q.id, 1));
    await assert.rejects(() => archiveQuote(tenant, q.id, 1));
    await assert.rejects(() => unarchiveQuote("other-shop", q.id, 1));
    await unarchiveQuote(tenant, q.id, 1);
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Envoyé · R1");
    const changed = state();
    changed.project = "Nouvelle proposition";
    await saveQuote(tenant, q.id, 1, changed);
    assert.equal(
      commercialStatus(await getQuote(tenant, q.id)),
      "Modifications en cours",
    );
    assert.equal((await listQuotes(tenant, "", "sent")).total, 0);
    assert.equal((await listQuotes(tenant, "", "draft")).total, 1);
    await archiveQuote(tenant, q.id, 2);
    assert.equal(commercialStatus(await getQuote(tenant, q.id)), "Archivé");
  } finally {
    await db.quote.deleteMany({ where: { shop: tenant } });
  }
});

test("nouveau PDF : révision forcée sans modifier les données ni l'ancien PDF", async () => {
  const tenant = `${shop}-refresh-document`;
  try {
    const s = state();
    const q = await createQuote(tenant, s);
    await db.revision.update({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
      data: {
        pdf: Buffer.from("original"),
        pdfGeneratedAt: new Date(),
        publishedNumber: 1,
        sentAt: new Date(),
      },
    });
    assert.equal(await saveQuote(tenant, q.id, 1, s), 1);
    assert.equal(await saveQuote(tenant, q.id, 1, s, true), 2);
    const old = await db.revision.findUniqueOrThrow({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
    });
    assert.equal(Buffer.from(old.pdf!).toString(), "original");
    assert.ok(old.sentAt);
    const current = await db.revision.findUniqueOrThrow({
      where: { quoteId_version: { quoteId: q.id, version: 2 } },
    });
    assert.equal(current.state, old.state);
    assert.equal(current.pdf, null);
    assert.equal(current.sentAt, null);
    await assert.rejects(() => saveQuote(tenant, q.id, 1, s, true));
  } finally {
    await db.quote.deleteMany({ where: { shop: tenant } });
  }
});

test("devis sans livraison : publication possible, commande toujours protégée", async () => {
  const tenant = `${shop}-no-delivery`;
  try {
    const s = state();
    s.taxPolicy = "BE21";
    s.shipping = { ...s.shipping, address1: "", city: "", zip: "" };
    const q = await createQuote(tenant, s);
    const admin = {
      graphql: async () => {
        throw Error("Aucun calcul Shopify attendu sans adresse");
      },
    };
    await publishSnapshot(tenant, q.id, 1, admin);
    const r = await db.revision.findUniqueOrThrow({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
    });
    assert.equal(r.publishedNumber, 1);
    assert.equal(r.calculation, null);
    assert.equal(JSON.parse(r.state).shipping.address1, "");
    await assert.rejects(
      () =>
        previewConversion(tenant, q.id, 1, {
          graphql: async () =>
            Response.json({
              data: {
                shop: {
                  name: "Test",
                  currencyCode: "EUR",
                  taxesIncluded: false,
                },
              },
            }),
        }),
      /adresse de livraison/,
    );
    await assert.rejects(() => convertQuote(tenant, q.id, 1, admin));
  } finally {
    await db.quote.deleteMany({ where: { shop: tenant } });
  }
});

test("« À relancer » : la liste suit la règle du tableau de bord", async () => {
  const { needsFollowUp, stage } = await import("../../app/domain/dashboard");
  const tenant = `${shop}-relance`;
  const DAY = 86400000;
  const now = new Date();
  const sentDaysAgo = async (days: number, title: string) => {
    const q = await createQuote(tenant, { ...state(), project: title });
    await db.quote.update({ where: { id: q.id }, data: { title } });
    await db.revision.update({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
      data: {
        publishedNumber: 1,
        pdfGeneratedAt: new Date(),
        pdf: Buffer.from("pdf"),
        sentAt: new Date(now.getTime() - days * DAY),
      },
    });
    return q.id;
  };
  try {
    const ids = {
      j2: await sentDaysAgo(2, "J2"),
      j9: await sentDaysAgo(9, "J9"),
      j10: await sentDaysAgo(10, "J10"),
      j11: await sentDaysAgo(11, "J11"),
      accepted: await sentDaysAgo(20, "Accepté"),
      archived: await sentDaysAgo(20, "Archivé"),
      draft: (await createQuote(tenant, state())).id,
    };
    await db.quote.update({
      where: { id: ids.accepted },
      data: { status: "converted" },
    });
    await db.quote.update({
      where: { id: ids.archived },
      data: { status: "archived" },
    });
    const listed = (await listQuotes(tenant, "", "relance")).quotes
      .map((q) => q.id)
      .sort();
    assert.deepEqual(listed, [ids.j10, ids.j11].sort());
    assert.equal((await listQuotes(tenant, "", "sent")).total, 4);
    const rows = await db.quote.findMany({
      where: { shop: tenant },
      include: { conversion: true, revisions: { orderBy: { version: "desc" } } },
    });
    const dash = rows
      .filter((q) => {
        const sentAt = q.revisions.find((r) => r.version === q.version)?.sentAt;
        return needsFollowUp(stage(q), sentAt || null, now);
      })
      .map((q) => q.id)
      .sort();
    assert.deepEqual(dash, listed);
    assert.deepEqual(
      (await listQuotes(tenant, "", "open")).quotes.map((q) => q.id),
      [ids.draft],
    );
  } finally {
    await db.quote.deleteMany({ where: { shop: tenant } });
  }
});
