import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, type QuoteState } from "../../app/domain/quote";
import { demoLines } from "../../app/services/shopify-api.server";
import { createQuote } from "../../app/services/quotes.server";
import {
  activityDetail,
  activityOverview,
  purgeActivity,
  readPing,
  recentProjects,
  recordAccount,
  recordPing,
} from "../../app/services/activity.server";

const shop = `activity-${Date.now()}.local`;
const mail = () => `a-${Date.now()}-${Math.random()}@test.be`;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile";
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 9, 0) + min * 60_000);

function filled(): QuoteState {
  const s = emptyQuote();
  s.groups = [
    {
      id: "g",
      syncQty: true,
      sectionId: "s",
      section: "Salon",
      selected: "a",
      items: [{ ...demoLines[0], id: "a" }],
    },
  ];
  return s;
}

test("signaux : visites, durée, pages et sortie", async () => {
  const u = await db.user.create({
    data: { email: mail(), name: "Ada Suivi", role: "architect" },
  });
  assert.equal(
    await recordPing(u.id, { kind: "beat", path: "/app" }, IPHONE, at(0)),
    null,
  );
  await recordPing(u.id, { kind: "page", path: "/app" }, IPHONE, at(0));
  await recordPing(u.id, { kind: "page", path: "/app/catalogue" }, IPHONE, at(1));
  await recordPing(u.id, { kind: "beat", path: "/app/catalogue" }, IPHONE, at(12));
  await recordPing(u.id, { kind: "error", path: "/app/quotes/9", detail: "404" }, IPHONE, at(13));
  await recordPing(u.id, { kind: "page", path: "/app/devis" }, IPHONE, at(58));
  const visits = await db.proVisit.findMany({
    where: { userId: u.id },
    orderBy: { startedAt: "asc" },
  });
  assert.equal(visits.length, 2);
  assert.equal(visits[0].pages, 2);
  assert.equal(visits[0].device, "phone");
  assert.equal(visits[0].exitPath, "/app/catalogue");
  assert.equal(visits[0].lastSeenAt.getTime() - visits[0].startedAt.getTime(), 13 * 60_000);
  assert.equal(
    await db.proEvent.count({ where: { userId: u.id, kind: "page" } }),
    3,
  );
});

test("l'équipe Mikado Deco n'est pas suivie", async () => {
  const admin = await db.user.create({
    data: { email: mail(), name: "Cyril", role: "admin" },
  });
  await recordAccount(admin.id, "login");
  assert.equal(await db.proEvent.count({ where: { userId: admin.id } }), 0);
});

test("lecture d'un signal mal formé", () => {
  assert.equal(readPing(null), null);
  assert.equal(readPing({ kind: "page", path: "/ailleurs" }), null);
  assert.equal(readPing({ kind: "hack", path: "/app" }), null);
  assert.deepEqual(readPing({ kind: "error", path: "/app/x?q=1", detail: "<b>" }), {
    kind: "error",
    path: "/app/x",
    detail: "",
  });
});

test("vue d'ensemble : parcours tiré des devis, signaux, fiche", async () => {
  const now = new Date();
  const u = await db.user.create({
    data: {
      email: mail(),
      name: "Bea Parcours",
      role: "architect",
      createdAt: new Date(now.getTime() - 10 * 86_400_000),
    },
  });
  await recordAccount(u.id, "login");
  await recordAccount(u.id, "login_failed");
  await recordAccount(u.id, "login_failed");
  await recordPing(u.id, { kind: "page", path: "/app/catalogue" }, "Macintosh", now);
  const q = await createQuote(shop, filled(), u.id);
  await createQuote(shop, emptyQuote(), u.id);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { publishedNumber: 1, issuedAt: now },
  });

  const view = await activityOverview(shop, now);
  const row = view.rows.find((r) => r.id === u.id)!;
  assert.equal(row.quotes, 2);
  assert.equal(row.reached, 6);
  assert.equal(row.halt.next?.key, "link");
  assert.equal(row.visits, 1);
  assert.deepEqual(
    row.signals.map((s) => s.text),
    ["2 échecs de connexion", "1 devis resté vide"],
  );
  assert.ok(view.funnel[5].count >= 1);

  const detail = (await activityDetail(shop, u.id, now))!;
  assert.equal(detail.logins, 1);
  assert.equal(detail.visits[0].device, "desktop");
  assert.deepEqual(detail.visits[0].trail, ["Catalogue"]);
  assert.equal(detail.incidents.length, 2);
  assert.equal(await activityDetail(shop, 999_999_999, now), null);
});

test("effacement après 12 mois et avec le compte", async () => {
  const u = await db.user.create({
    data: { email: mail(), name: "Cleo Ancienne", role: "architect" },
  });
  const old = new Date();
  old.setMonth(old.getMonth() - 13);
  await recordPing(u.id, { kind: "page", path: "/app" }, "", old);
  await recordPing(u.id, { kind: "page", path: "/app" }, "", new Date());
  await purgeActivity();
  assert.equal(await db.proVisit.count({ where: { userId: u.id } }), 1);
  assert.equal(await db.proEvent.count({ where: { userId: u.id } }), 1);
  await db.user.delete({ where: { id: u.id } });
  assert.equal(await db.proEvent.count({ where: { userId: u.id } }), 0);
});

test("l'administration attribue chaque durée au titulaire du projet de la boutique", async () => {
  const ownShop = "projets-" + shop;
  const makeUser = (name: string) => db.user.create({ data: { email: mail(), name, role: "architect" } });
  const a = await makeUser("Anne");
  const b = await makeUser("Béa");
  const q = await createQuote(ownShop, filled(), a.id);
  const other = await createQuote(ownShop, filled(), b.id);
  const archived = await createQuote(ownShop, filled(), a.id);
  await db.quote.update({ where: { id: archived.id }, data: { status: "archived" } });
  await createQuote(shop, filled(), a.id);

  const path = `/app/quotes/${q.id}`;
  await recordPing(a.id, { kind: "page", path }, IPHONE, at(0));
  await recordPing(a.id, { kind: "page", path: path + "/moodboard" }, IPHONE, at(5));
  await recordPing(a.id, { kind: "page", path: "/app" }, IPHONE, at(12));
  await recordPing(b.id, { kind: "page", path }, IPHONE, at(2));
  await recordPing(b.id, { kind: "beat", path }, IPHONE, at(8));

  const recent = await recentProjects(ownShop, at(100));
  assert.equal(recent.length, 2);
  assert.equal(recent.find((r) => r.id === other.id)?.time, null);
  const row = recent.find((r) => r.id === q.id)!;
  assert.equal(row.architect.id, a.id);
  assert.equal(row.time, 12 * 60_000);
  const detail = await activityDetail(ownShop, a.id, at(100));
  assert.equal(detail?.projectTimes.get(q.id), row.time);
  const overview = await activityOverview(ownShop, at(100));
  assert.equal(overview.rows.find((r) => r.id === a.id)?.latestProject?.id, q.id);

  await db.user.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { house: true } });
  const shared = (await recentProjects(ownShop, at(100))).filter((r) => r.id === q.id);
  assert.deepEqual(shared.map((r) => [r.architect.id, r.time]), [
    [a.id, 12 * 60_000],
    [b.id, 6 * 60_000],
  ]);
});
