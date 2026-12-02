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
  // Un battement sans visite ouverte n'en crée pas.
  assert.equal(
    await recordPing(u.id, { kind: "beat", path: "/app" }, IPHONE, at(0)),
    null,
  );
  await recordPing(u.id, { kind: "page", path: "/app" }, IPHONE, at(0));
  await recordPing(u.id, { kind: "page", path: "/app/catalogue" }, IPHONE, at(1));
  await recordPing(u.id, { kind: "beat", path: "/app/catalogue" }, IPHONE, at(12));
  await recordPing(u.id, { kind: "error", path: "/app/quotes/9", detail: "404" }, IPHONE, at(13));
  // 45 minutes plus tard : nouvelle visite.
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
  // Accès, compte, catalogue, devis, produit, PDF : six étapes ; pas de lien.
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
