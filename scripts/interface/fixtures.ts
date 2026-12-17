import db from "../../app/db.server";
import { newQuote } from "../../app/domain/quote";
import { addLineToState, lineFor } from "../../app/services/catalog-quote.server";
import { demoProducts } from "../../app/services/catalog.server";
import { createQuote } from "../../app/services/quotes.server";

const url = new URL(process.env.DATABASE_URL || "");

if (
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !/^interface_[a-f0-9]+$/.test(url.searchParams.get("schema") || "")
)
  throw Error("Les données de l’évaluation exigent un schéma local isolé.");

const studio = await db.user.findUniqueOrThrow({ where: { email: "demo-long@local" } });

await db.user.create({ data: { email: "admin@local", name: "Équipe Mikado", role: "admin" } });

const teams = [studio];

for (const name of [
  "Zoé Leroy",
  "Arthur Dupont",
  "Laura Simon",
  "Hugo Petit",
  "Jules Lambert",
  "Salomé André",
]) {
  teams.push(await db.user.create({ data: { email: `bureau${teams.length}@local`, name } }));
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

await db.mikadoRequest.create({
  data: {
    shop: "demo.local",
    userId: teams[1].id,
    kind: "delai",
    product: "Fauteuil Osier",
    message: "La livraison est-elle possible ce mois-ci ?",
  },
});

for (const [i, user] of teams.entries()) {
  await db.proVisit.create({
    data: {
      userId: user.id,
      device: "desktop",
      pages: 4,
      startedAt: ago(40 * i + 25),
      lastSeenAt: ago(40 * i + 4),
      exitPath: "/app/devis",
    },
  });
}

const projects = [
  ["Maison Brugmann", "Élodie Martin"],
  ["Villa du Parc", "Ariane Janssens"],
  ["Bureau Louise", "Studio Louise"],
  ["Appartement Flagey", "Claire Laurent"],
  ["Loft du Canal", "Thomas Vermeulen"],
  ["Maison Van Buuren", "Sophie Jacobs"],
  ["Duplex Molière", "Emma Bernard"],
  ["Résidence Sablon", "Marie Legrand"],
  ["Hôtel des Arts", "Groupe des Arts"],
  ["Studio Botanique", "Pierre Antoine"],
  ["Villa du Lac", "Camille Marchal"],
];

for (const [i, [project, client]] of projects.entries()) {
  let state = { ...newQuote(), project, client };

  for (const product of demoProducts.slice(i * 3, i * 3 + 3)) {
    const line = await lineFor(null, product, product.productVariants[0].id);
    state = addLineToState(state, line, 2, {
      kind: "newSection",
      title: ["Salon", "Entrée", "Bureau"][state.groups.length] || "Séjour",
    });
  }

  const q = await createQuote("demo.local", state, i < 8 ? studio.id : teams[i - 7].id);

  if (i < 2) await db.quote.update({ where: { id: q.id }, data: { status: "converted" } });

  if (i === 2 || i === 3)
    await db.revision.updateMany({
      where: { quoteId: q.id },
      data: {
        publishedNumber: 1,
        pdfGeneratedAt: ago(16000),
        sentAt: i === 2 ? ago(15000) : null,
      },
    });
}

await db.$disconnect();
