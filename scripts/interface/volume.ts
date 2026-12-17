import db from "../../app/db.server";
import { newQuote } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";

const url = new URL(process.env.DATABASE_URL || "");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !/^interface_[a-f0-9]+$/.test(url.searchParams.get("schema") || ""))
  throw Error("Les données de volume exigent un schéma local isolé.");

// Après les mesures de densité uniquement. Les trois pages de résultats
// incluent une dernière page partielle et des listes indépendantes en admin.
const studio = await db.user.findUniqueOrThrow({ where: { email: "demo-long@local" } });
const teams = Array.from({ length: 60 }, (_, i) => ({
  email: `atelier.osier${i}@example.be`,
  name: "Atelier Osier " + String(i + 1).padStart(2, "0"),
}));
await db.user.createMany({ data: teams });
for (const team of teams)
  await createQuote("demo.local", { ...newQuote(), project: team.name.replace("Atelier", "Projet"), client: team.name }, studio.id);
await db.$disconnect();
