// Base de démo aux noms longs, pour le contrôle visuel (Cyril, 10/12/2026 : « des
// micro-erreurs comme ça, j'en vois beaucoup »). Les défauts de mise en page ne se
// voient qu'avec des noms longs : nom de devis coupé dans le sélecteur du
// catalogue, nom de bureau qui pousse un bouton hors de l'écran, pièce dont le
// titre passe sur le total. Les noms ci-dessous sont proches de la limite de
// chaque champ, mais restent plausibles : ceux d'un vrai bureau bruxellois.
//
//   tsx scripts/demo-donnees-longues.ts [--email demo-long@local]
//
// Crée (ou remet à neuf) un compte architecte, son bureau et trois devis. Le
// serveur de démo se lance ensuite avec APP_DEMO_AS=<cette adresse>.
// Refusé hors d'une base locale ou de test : ne tourne jamais sur la production.
import { parseArgs } from "node:util";
import db from "../app/db.server";
import { newQuote, type QuoteState } from "../app/domain/quote";
import { addLineToState, lineFor } from "../app/services/catalog-quote.server";
import { demoProducts } from "../app/services/catalog.server";
import { createQuote } from "../app/services/quotes.server";

const { values } = parseArgs({ options: { email: { type: "string", default: "demo-long@local" } } });
const email = values.email!;

const url = process.env.DATABASE_URL ?? "";
if (!/@(127\.0\.0\.1|localhost|postgres)(:\d+)?\//.test(url)) {
  console.error("Refusé : DATABASE_URL doit viser une base locale ou de test (127.0.0.1, localhost, postgres).");
  process.exit(1);
}

export const LONG = {
  user: "Marie-Christine Vandenbroucke-de Wouters d'Oplinter",
  firm: "Atelier d'architecture d'intérieur Vandenbroucke, de Wouters & Associés",
  projects: [
    "Rénovation complète de la maison de maître de l'avenue Montjoie, rez-de-chaussée et premier étage",
    "Appartement Chaussée de Waterloo, salon, salle à manger et bureau",
    "Réaménagement des bureaux de la direction générale, troisième étage",
  ],
  firstName: "Anne-Sophie",
  lastName: "Van den Eynde-Schellekens de Liedekerke",
  company: "Société civile immobilière du Domaine de la Héronnière",
  rooms: [
    "Grand salon côté jardin avec cheminée et bibliothèque intégrée",
    "Salle à manger",
    "Chambre des parents, dressing et salle de bain attenante",
  ],
  street: "Avenue du Général de Gaulle 39, Résidence Les Jardins de la Cambre",
};

const shop = "demo.local";
const user = await db.user.upsert({
  where: { email },
  create: { email, name: LONG.user, role: "architect" },
  update: { name: LONG.user, active: true },
});
const firm = {
  name: LONG.firm,
  street: LONG.street,
  box: "Boîte 12",
  postalCode: "1050",
  city: "Ixelles",
  address: `${LONG.street}, Boîte 12, 1050 Ixelles`,
  vat: "BE0123456749",
  phone: "+32 2 123 45 67",
  email: "secretariat.direction@atelier-vandenbroucke-dewouters.be",
  website: "https://www.atelier-vandenbroucke-dewouters.be",
  // Fiche complète : sans forme juridique, IBAN ni numéro de rue, « Préparer le
  // PDF » renvoie à la fiche du bureau et le contrôle visuel ne voit jamais un
  // devis prêt à envoyer (constat de la skill verify-mikado-pro, 14/12/2026).
  legalForm: "SRL",
  iban: "BE68539007547034",
};
await db.firmProfile.upsert({ where: { userId: user.id }, create: { userId: user.id, ...firm }, update: firm });

// Les devis précédents de ce compte partent à la corbeille : la base reste stable
// d'une exécution à l'autre (trois devis, toujours les mêmes).
await db.quote.updateMany({ where: { ownerId: user.id, status: "draft" }, data: { status: "deleted" } });

const longest = [...demoProducts].sort((a, b) => b.title.length - a.title.length);
// Le devis le plus chargé est créé en dernier : il est en tête de liste, c'est
// celui que le contrôle visuel ouvre.
for (const [i, project] of [...LONG.projects.entries()].reverse()) {
  let s: QuoteState = {
    ...newQuote(),
    project,
    firstName: LONG.firstName,
    lastName: LONG.lastName,
    company: LONG.company,
    client: LONG.company,
    contact: `${LONG.firstName} ${LONG.lastName}`,
    email: "anne-sophie.vandeneynde-schellekens@domaine-heronniere.be",
  };
  // Le premier devis est le plus chargé : trois pièces, sept produits, les titres
  // les plus longs du catalogue et la finition la plus longue de chacun.
  const products = i === 0 ? longest.slice(0, 7) : longest.slice(7 + i, 9 + i);
  for (const [k, p] of products.entries()) {
    const variant = [...p.productVariants].sort((a, b) => b.title.length - a.title.length)[0];
    const line = await lineFor(null, p, variant.id);
    const room = LONG.rooms[k % LONG.rooms.length];
    const id = s.rooms?.find((r) => r.title === room)?.id || s.groups.find((g) => g.section === room)?.sectionId;
    s = addLineToState(s, line, 1 + (k % 3), id ? { kind: "section", id } : { kind: "newSection", title: room });
  }
  const q = await createQuote(shop, s, user.id);
  console.log(`devis ${q.id} : ${project}`);
}
console.log(`compte : ${email} (APP_DEMO_AS=${email})`);
await db.$disconnect();
