// Base de démo aux listes longues, pour vérifier « Voir plus » (Cyril, 14/12/2026 :
// « et si j'ai 200 lignes de journal ? »). Chaque liste paginée reçoit plusieurs
// centaines de lignes : devis, devis livrés, comptes, visites et incidents d'une
// architecte, demandes d'échantillons et visites au showroom terminées, carnets,
// parrains.
//
//   tsx scripts/demo-listes-longues.ts
//
// Le serveur de démo (`npm run dev:local`, compte Mikado Deco) montre ensuite
// chaque liste avec sa première tranche et son bouton « Voir plus ».
// Refusé hors d'une base locale ou de test : ne tourne jamais sur la production.
// Les lignes créées portent le préfixe « Liste longue » ; une nouvelle exécution
// les remplace.
import db from "../app/db.server";
import { emptyQuote } from "../app/domain/quote";
import { createQuote } from "../app/services/quotes.server";

const url = process.env.DATABASE_URL ?? "";
if (!/@(127\.0\.0\.1|localhost|postgres)(:\d+)?\//.test(url)) {
  console.error(
    "Refusé : DATABASE_URL doit viser une base locale ou de test (127.0.0.1, localhost, postgres).",
  );
  process.exit(1);
}

const shop = "demo.local";
const TAG = "Liste longue";
const DAY = 86_400_000;
const now = Date.now();
const ago = (days: number, minutes = 0) =>
  new Date(now - days * DAY - minutes * 60_000);

// Remise à zéro des lignes d'une exécution précédente.
await db.user.deleteMany({
  where: { email: { endsWith: "@liste-longue.local" } },
});
await db.quote.deleteMany({ where: { shop, title: { startsWith: TAG } } });
await db.notebook.deleteMany({ where: { title: { startsWith: TAG } } });

// 220 comptes architectes, dont 15 parrains d'un filleul chacun.
const users: { id: number }[] = [];
for (let i = 0; i < 220; i++)
  users.push(
    await db.user.create({
      data: {
        email: `archi-${i}@liste-longue.local`,
        name: `${TAG} architecte ${String(i + 1).padStart(3, "0")}`,
        role: "architect",
        createdAt: ago(220 - i),
      },
    }),
  );
for (let i = 0; i < 15; i++)
  await db.user.update({
    where: { id: users[100 + i].id },
    data: { referredById: users[i].id },
  });
const first = users[0];

// 300 devis de la première architecte, mis à jour ces 30 derniers jours (fil
// d'activité), et 120 livrés (Commandes › Livrés).
for (let i = 0; i < 300; i++) {
  const s = emptyQuote();
  s.project = `${TAG} projet ${String(i + 1).padStart(3, "0")}`;
  s.client = `Client ${i + 1}`;
  const q = await createQuote(shop, s, first.id);
  // Les 120 premiers sont commandés et livrés.
  const data =
    i < 120
      ? { updatedAt: ago(i % 30, i), status: "converted", deliveredAt: ago(i % 60, i) }
      : { updatedAt: ago(i % 30, i) };
  await db.quote.update({ where: { id: q.id }, data });
}

// 200 visites et 60 incidents pour la fiche de la première architecte.
for (let i = 0; i < 200; i++)
  await db.proVisit.create({
    data: {
      userId: first.id,
      startedAt: ago(i / 4, 30),
      lastSeenAt: ago(i / 4),
      device: ["desktop", "phone", "tablet"][i % 3],
      pages: 3,
      exitPath: "/app/catalogue",
    },
  });
await db.proEvent.createMany({
  data: Array.from({ length: 60 }, (_, i) => ({
    userId: first.id,
    kind: i % 2 ? "error" : "login_failed",
    path: "/app/devis",
    detail: "500",
    at: ago(i / 2),
  })),
});

// 150 demandes d'échantillons et 150 visites au showroom, presque toutes terminées.
await db.sampleRequest.createMany({
  data: Array.from({ length: 150 }, (_, i) => ({
    userId: users[i % 20].id,
    project: `${TAG} échantillons ${i + 1}`,
    status: i < 5 ? "requested" : i % 7 ? "returned" : "cancelled",
    createdAt: ago(i),
  })),
});
await db.showroomVisit.createMany({
  data: Array.from({ length: 150 }, (_, i) => ({
    userId: users[i % 20].id,
    day: i < 5 ? new Date(now + (i + 1) * DAY) : ago(i),
    status: i < 5 ? "requested" : i % 5 ? "done" : "cancelled",
    note: `${TAG} visite ${i + 1}`,
  })),
});

// 100 carnets, la moitié rattachés à un devis.
const quotes = await db.quote.findMany({
  where: { shop, title: { startsWith: TAG } },
  select: { id: true },
  take: 50,
});
for (let i = 0; i < 100; i++)
  await db.notebook.create({
    data: {
      title: `${TAG} carnet ${String(i + 1).padStart(3, "0")}`,
      quoteId: i % 2 ? quotes[i % quotes.length].id : null,
      updatedAt: ago(i),
    },
  });

console.log("Base de démo aux listes longues prête.");
await db.$disconnect();
