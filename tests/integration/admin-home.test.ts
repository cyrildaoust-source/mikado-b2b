import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { sampleNumber } from "../../app/domain/samples";
import { projectProgress } from "../../app/domain/order-status";
import { loadDashboard } from "../../app/services/dashboard.server";
import { adminTodos } from "../../app/services/admin-home.server";
import { listFeed } from "../../app/services/requests.server";

test("administration : ouvrir la réception terminée, les échantillons et les demandes restant à traiter", async () => {
  const shop = `admin-${Date.now()}.local`;
  const now = new Date();

  const { id: userId } = await db.user.create({
    data: { email: `test@${shop}`, name: "Camille", role: "architect" },
  });

  const quote = await db.quote.create({
    data: {
      shop,
      title: "Maison",
      customer: "Dan",
      ownerId: userId,
      state: JSON.stringify(emptyQuote()),
    },
  });

  const sample = await db.sampleRequest.create({ data: { userId } });
  const request = { shop, userId, kind: "prix", product: "Fauteuil" };
  const open = await db.mikadoRequest.create({ data: request });

  const pending = await db.mikadoRequest.create({
    data: { ...request, status: "progress" },
  });

  await db.mikadoRequest.createMany({
    data: [
      { ...request, status: "answered" },
      { ...request, shop: `autre-${shop}` },
    ],
  });
  const dashboard = await loadDashboard(shop, null, null, true, now);
  const project = dashboard.quotes.find((q) => q.id === quote.id);
  assert.ok(project);
  project.progress = projectProgress(
    [{ orderedAt: now, arrivedAt: now }],
    null,
  );
  const tasks = () => adminTodos(dashboard, [], { shop, lang: "fr", now });
  const { items, truncated } = await tasks();
  assert.equal(truncated, false);
  assert.deepEqual(
    items.flatMap((todo) => (todo.kind === "reply" ? [todo.href] : [])),
    [
      `/app/demandes#demande-r${open.id}`,
      `/app/demandes#demande-r${pending.id}`,
    ],
  );
  assert.ok(
    items.some(
      (todo) => todo.href === `/app/echantillons#${sampleNumber(sample.id)}`,
    ),
  );
  assert.ok(
    items.some(
      (todo) => todo.href === `/app/commandes?projet=${quote.id}&vue=a-livrer`,
    ),
  );

  await db.mikadoRequest.createMany({
    data: Array.from({ length: 49 }, () => request),
  });
  const busy = await tasks();
  assert.equal(busy.truncated, true);
  assert.equal(busy.items.filter((todo) => todo.kind === "reply").length, 50);
});

test("demandes : les liens de l’administration restent valides au-delà des 200 dernières entrées", async () => {
  const shop = `ancien-${Date.now()}.local`;

  const { id: userId } = await db.user.create({
    data: { email: `test@${shop}`, name: "Léa", role: "architect" },
  });

  const request = { shop, userId, kind: "delai" };
  const older = await db.mikadoRequest.create({
    data: { ...request, status: "progress", createdAt: new Date("2025-01-01") },
  });

  await db.mikadoRequest.createMany({
    data: Array.from({ length: 200 }, () => ({ ...request, status: "answered" })),
  });

  const current = await db.mikadoRequest.create({ data: request });
  await db.mikadoRequest.create({ data: { ...request, shop: `autre-${shop}` } });
  const feed = await listFeed(shop, { userId, owner: null, admin: true });

  const pending = feed.flatMap((r) =>
    r.source === "request" && r.state !== "done" ? [r.key] : [],
  );

  assert.deepEqual(pending, [`r${current.id}`, `r${older.id}`]);
});
