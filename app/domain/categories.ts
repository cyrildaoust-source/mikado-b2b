/**
 * Catégories du catalogue pro (Cyril, 10/12/2026 : « on garde seulement les
 * catégories enfants du site web Mikado »).
 *
 * Shopify range chaque fiche dans un type de produit (« Chaise de bar »,
 * « Cuillère à moka »…) : plus de 700 types, trop pour un menu. Le catalogue
 * pro montre à la place les sous-catégories du menu « Mobilier » de
 * mikadodeco.be, plus cinq catégories pour ce que le site ne range nulle part.
 *
 * Les types listés ci-dessous sont ceux des collections du site (règles
 * « Type de produit égal à », relevées le 10/12/2026). Les autres types
 * passent par REGLES, dans l'ordre ; ce qui ne correspond à rien va dans
 * « Autres ». Rien n'est écrit dans Shopify : le type de chaque fiche reste
 * le même, seul le regroupement change dans l'outil.
 */

export const CATEGORY_GROUPS: { group: string; categories: { name: string; types: string[] }[] }[] = [
  {
    group: "Sièges",
    categories: [
      { name: "Chaises", types: ["Chaise", "Chaise de bar", "Chaise enfant", "Chaise haute", "Chaise avec accoudoirs", "Chaise snack"] },
      { name: "Fauteuils", types: ["Fauteuil", "Fauteuil à bascule", "Fauteuil avec accoudoirs"] },
      { name: "Canapés", types: ["Canapé", "Banquette", "Élément de canapé", "Housse de canapé", "Canapé-lit", "Lit de repos"] },
      { name: "Sièges de bureau", types: ["Chaise de bureau", "Fauteuil de bureau", "Siège de bureau"] },
      { name: "Chaises longues", types: ["Chaise longue", "Bain de soleil", "Transat", "Hamac"] },
      { name: "Tabourets et bancs", types: ["Tabouret", "Tabouret de bar", "Banc", "Repose-pieds", "Banc à manger", "Tabouret snack"] },
    ],
  },
  {
    group: "Tables",
    categories: [
      { name: "Tables de salle à manger", types: ["Table"] },
      { name: "Tables de café", types: ["Table de café", "Table de bistro", "Table bistrot"] },
      { name: "Tables basses et tables d'appoint", types: ["Table basse", "Table d'appoint", "Table de chevet", "Sellette"] },
      { name: "Bureaux", types: ["Bureau"] },
    ],
  },
  {
    group: "Luminaires",
    categories: [
      { name: "Suspensions", types: ["Suspension", "Lustre", "Plafonnier"] },
      { name: "Lampes de table", types: ["Lampe", "Lampe de table", "Lampe de chevet", "Lampe de table et applique murale"] },
      { name: "Lampes de bureau", types: ["Lampe de bureau", "Lampe à pince"] },
      { name: "Lampadaires", types: ["Lampadaire"] },
      { name: "Appliques", types: ["Applique", "Applique et plafonnier"] },
      { name: "Lampes nomades", types: ["Lampe baladeuse"] },
      { name: "Accessoires de luminaires", types: [] },
    ],
  },
  {
    group: "Décoration",
    categories: [
      { name: "Vases", types: ["Vase", "Soliflore", "Vase de sol"] },
      { name: "Bougeoirs, bougies & photophores", types: ["Bougeoir", "Bougie", "Bougie parfumée", "Photophore", "Chandelier", "Petite bougie parfumée", "Bougie conique", "Bougeoir sur pied", "Bouquet parfumé", "Diffuseur de parfum", "Vaporisateur de parfum", "Concentré de parfum", "Spray d'ambiance", "Lanterne", "Lampe à huile"] },
      { name: "Miroirs", types: ["Miroir", "Miroir cosmétique", "Miroir cosmétique LED", "Miroir cosmétique LED mural"] },
      { name: "Coussins, plaids & tapis", types: ["Coussin", "Tapis", "Couvre-lit", "Plaid", "Housse de coussin", "Galette", "Tapis de couloir", "Tapis de bain", "Ciel de lit"] },
      { name: "Cache-pots & jardinières", types: ["Cache-pot", "Cache-pot grand", "Cache-pot moyen", "Cache-pot petit", "Cache-pot stoneware", "Jardinière", "Pot"] },
      { name: "Objets décoratifs & cadres", types: ["Cadre", "Figurine", "Mobile", "Centre de table", "Cube décoratif", "Horloge", "Affiche", "Sculpture", "Objet décoratif", "Tableau", "Mobile suspendu", "Peau décorative", "Bol décoratif", "Décoration de Noël", "Décoration de Pâques", "Tirelire", "Sablier", "Vide-poche", "Boîte sonore", "Boîte à bijoux", "Carreau mural", "Panneau mural", "Piédestal", "Présentoir", "Coupe", "Butoir de porte", "Porte-clé"] },
    ],
  },
  {
    group: "Outdoor",
    categories: [
      { name: "Parasols & ombrages", types: ["Parasol"] },
      { name: "Brasero & barbecue", types: ["Brasero", "Barbecue", "Gril", "Accessoires de grill extérieur"] },
      { name: "Accessoires jardin", types: ["Arrosoir", "Mangeoire à oiseaux"] },
    ],
  },
  {
    group: "Rangement",
    categories: [
      { name: "Étagères et bibliothèques", types: ["Étagère", "Etagère", "Bibliothèque", "Étagère murale", "Console", "Support mural", "Mobilier modulaire", "Plinthe", "Corniche"] },
      { name: "Commodes et buffets", types: ["Commode", "Buffet", "Armoire", "Armoire murale", "Meuble TV", "Meuble de rangement", "Vitrine"] },
      { name: "Paniers et corbeilles", types: ["Panier", "Panier de rangement", "Corbeille", "Caisse de rangement", "Boîte de rangement", "Porte-revues"] },
      { name: "Patères et porte-manteaux", types: ["Patère", "Patère murale", "Cintre", "Porte-manteau", "Porte-parapluie", "Portemanteau mural"] },
      { name: "Dessertes et chariots", types: ["Desserte", "Chariot"] },
    ],
  },
  {
    group: "Arts de la table",
    categories: [
      { name: "Vaisselle & assiettes", types: ["Assiette", "Assiette creuse", "Assiette plate", "Assiette à dessert", "Bol", "Bol de service", "Plat", "Saladier", "Coupelle", "Plat de service", "Plat à gâteau", "Bol à tapas", "Assiette d'entrée", "Coupelle rectangulaire", "Bol à fruits", "Bol à curry", "Bol à ramen", "Bol à nouilles", "Bol à dessert", "Bol à pâtes", "Assiette à pâtes", "Soupière", "Sucrier", "Beurrier", "Service de table", "Plateau apéro", "Dessous-de-plat", "Sous-plat", "Coquetier", "Rond de serviette", "Set de table", "Sous-verre", "Nappe", "Serviette", "Serviette à dîner", "Bonbonnière"] },
      { name: "Verres & carafes", types: ["Verre", "Carafe", "Carafe isotherme", "Pichet", "Pichet à eau", "Pichet à lait", "Flûte", "Flûte à champagne", "Decanter", "Huilier", "Verre à eau", "Verre à vin", "Verre à vin blanc", "Verre à vin rouge", "Coupe à champagne", "Verre à liqueur", "Verre à cocktail haut", "Verre à whisky", "Verre à bière", "Coupe à cocktail", "Verre à vin doux", "Carafe à décanter", "Service de carafe", "Coupe sur pied"] },
      { name: "Couverts", types: ["Couverts", "Couteau", "Couteau de table", "Fourchette", "Fourchette de table", "Cuiller", "Cuiller de table", "Cuillère", "Cuillère de service", "Cuillère de table", "Service de couverts", "Cuillère à café", "Couteau à beurre", "Cuillère à dessert", "Fourchette à dessert", "Couteau à dessert", "Couverts de service", "Cuillère à mélange", "Pelle à fromage"] },
      { name: "Mugs, tasses & café", types: ["Mug", "Mug à café", "Mug à cappuccino", "Mug à latte", "Mug à thé", "Tasse", "Cafétière", "Cafétière espresso", "Tasse à café", "Tasse à thé", "Tasse à espresso", "Tasse à lungo", "Tasse à americano", "Tasse à ristretto", "Tasse et soucoupe", "Soucoupe", "Théière", "Service à thé", "Cafetière", "Verseuse à café", "Pot à lait", "Pot à lait et sucrier"] },
      { name: "Ustensiles & cuisine", types: ["Casserole", "Cocotte", "Faitout", "Bloc couteaux", "Coupe-fromage", "Plateau", "Planche", "Planche à pain", "Boîte de conservation", "Bocal à biscuits", "Bocal de conservation", "Moulin à épices", "Moulin à sel et poivre", "Salière-poivrière", "Poivrière", "Plat à four", "Torchon", "Essuie de main"] },
    ],
  },
  {
    group: "Autres familles",
    categories: [
      { name: "Lits & linge de maison", types: [] },
      { name: "Salle de bain", types: [] },
      { name: "Enfants & jeux", types: [] },
      { name: "Pièces & accessoires de mobilier", types: [] },
    ],
  },
];

export const OTHER_CATEGORY = "Autres";

/** Minuscules, sans accents, apostrophe droite : « Cuillère à œuf » → « cuillere a oeuf ». */
export function foldType(type: string) {
  return type
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/œ/gi, "oe")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .trim();
}

/** Types hors collections du site : premier motif qui correspond, sur le type replié. */
const REGLES: [RegExp, string][] = [
  [/entretoise de luminaire|abat-jour|ampoule|pied de lampe|rosace|rail d'eclairage|spot|kit led|multiprise|socle lumineux|cordon|cable/, "Accessoires de luminaires"],
  [/borne d'eclairage|mat d'eclairage|lampe solaire|lampe portable/, "Lampes nomades"],
  [/lit de jour|canape/, "Canapés"],
  [/hamac|bain de soleil|transat/, "Chaises longues"],
  [/baby-foot|billard|ping-pong|shuffleboard|\bjeu|puzzle|jouet|poupee|peluche|hochet|toupie|cheval a bascule|cabane|plan a langer|lit bebe|^toise|enfant|bebe|kit de frottage|raquette|ratelier/, "Enfants & jeux"],
  [/^lit\b|matelas|housse de couette|taie|couette|chemin de lit|pyjama|chaussons|peignoir|drap|essuie|lavette|tablier|gant de cuisine|manique|rideau|tissu|coupon|bouillotte/, "Lits & linge de maison"],
  [/etagere de douche|brosse wc|brosse de toilette|toilette|wc|savon(?! parfume)|dents|douche|coton|demaquillant|peigne|porte-serviettes|vasque|porte-papier|porte-rouleau|derouleur/, "Salle de bain"],
  [/bougie|bougeoir|eteignoir|parfum|diffuseur|encens|vaporisateur|brume|capot de bougie|lessive|vestiaire parfume/, "Bougeoirs, bougies & photophores"],
  [/support de vase|vase|fleur|bouquet|embout/, "Vases"],
  [/coupe a plantes|cache-pot|jardiniere/, "Cache-pots & jardinières"],
  [/arrosage|arrosoir|jardin|secateur|bain d'oiseaux|mangeoire/, "Accessoires jardin"],
  [/barbecue|brochette|\bgrill\b|brasero|cuisine d'exterieur/, "Brasero & barbecue"],
  [/parasol|voile d'ombrage/, "Parasols & ombrages"],
  [/bibliotheque|etagere|serre-livres|table d'autel|console/, "Étagères et bibliothèques"],
  [/kit de montage|pied de meuble|patin|pietement|plateau de table|vis de table|equerre de bureau|poignee|bouton de meuble|housse de protection|^housse$|^structure$|piece de rechange|clip de fixation|sangle|nettoyant pour cuir/, "Pièces & accessoires de mobilier"],
  [/coussin|plaid|tapis(?! de souris| de gamelle| de sapin)|galette|housse de pouf/, "Coussins, plaids & tapis"],
  [/pouf|tabouret|banc/, "Tabourets et bancs"],
  [/chaise de bureau|fauteuil de bureau|siege de bureau/, "Sièges de bureau"],
  [/chaise/, "Chaises"],
  [/fauteuil/, "Fauteuils"],
  [/table roulante|desserte|chariot/, "Dessertes et chariots"],
  [/table basse|table d'appoint|table de chevet|sellette/, "Tables basses et tables d'appoint"],
  [/table de cafe|bistro/, "Tables de café"],
  [/^table\b|comptoir/, "Tables de salle à manger"],
  [/^bureau\b/, "Bureaux"],
  [/vaisselier|chiffonnier|caisson|commode|buffet|armoire|vitrine|meuble/, "Commodes et buffets"],
  [/portemanteau|porte-manteau|patere|crochet|chausse-pied|barre murale|accroche-sac|pince a linge|parapluie|cintre/, "Patères et porte-manteaux"],
  [/\bsac\b|panier|corbeille a papier|boite a lunettes|boite a montres|boite a mouchoirs|pochette|trousse|poubelle|housse d'ordinateur|porte-revues|boite de rangement/, "Paniers et corbeilles"],
  [/miroir/, "Miroirs"],
  [/lampadaire/, "Lampadaires"],
  [/applique/, "Appliques"],
  [/suspension|lustre|plafonnier/, "Suspensions"],
  [/lampe de bureau|lampe a pince/, "Lampes de bureau"],
  [/lampe|baladeuse/, "Lampes de table"],
  [/aspirateur de table|planche a decouper|barre de cuisine|^baguettes|repose-baguettes|ustensiles de cuisine/, "Ustensiles & cuisine"],
  [/verre|carafe|bouteille|bouchon|flasque|gobelet|seau a champagne|seau a glace|rafraichisseur|glacette|shaker|passoire|\bbar\b|touilleur|tire-bouchon|decapsuleur|ouvre-bouteille|vide-capsules|anneau anti-goutte|marque-verre|bec verseur|pichet|decanter|flute/, "Verres & carafes"],
  [/cafe|\bthe\b|theiere|tasse|mug|lait|bouilloire|cafetiere|porte-filtre|porte-capsules|infuseur|cremier|porte-sachets/, "Mugs, tasses & café"],
  [/couvert|cuillere|cuiller|fourchette|couteau|pelle a|louche|pique|pince a gateaux|pince de service|service a gateau|repose-couvert|repose-cuillere|spatule a glace/, "Couverts"],
  [/assiette|\bbol\b|plat|saladier|coupe a glace|dessous|sous-verre|sous-tasse|serviette|nappe|set de table|chemin de table|coquetier|sauciere|beurrier|confiturier|saliere|sel et poivre|condiment|porte-fruits|porte-bananes|porte-gressins|plateau suspendu|service a (fromage|bourguignonne)|corbeille a pain|ramasse-miettes|coupe-pizza|soupiere|sucrier|porte-seau/, "Vaisselle & assiettes"],
  [/cadre|affiche|tirage|serigraphie|noel|sapin|creche|guirlande|paques|pompon|cadeau|cimier|avent|souvenirs|miniature|livre|montre|reveil|minuteur|horloge|collier|bague|bijou|aimant|papier|cendrier|briquet|allumettes|marque-place|bloque-porte|butoir|sifflet|cloche|pilulier|paravent|marchepied|plante|heurtoir|cheminee|buches|cendres|gradin|tableau|carnet|agenda|calendrier|sous-main|tapis de souris|crayon|trombones|lettres|enveloppes|devidoir|serre-pages|ensemble de bureau|organiseur|figurine|sculpture|objet|decorati|mobile|vide-poche|tirelire|sablier/, "Objets décoratifs & cadres"],
  [/casserole|poele|sauteuse|cocotte|marmite|wok|faitout|cuiseur|caquelon|moulin|rape|mixeur|balance|boite a|bocal|planche|plateau|epluche|egouttoir|entonnoir|doseur|mortier|presse-agrumes|grille-pain|grille|rechaud|torchon|ustensile|pince|casse-noix|concasse|gamelle|couvercle|mandoline|poincon|taste-huile|testeur|russe|batterie|porte-couteaux|bloc couteaux|salier|poivr/, "Ustensiles & cuisine"],
];

const EXACT = new Map<string, string>(
  CATEGORY_GROUPS.flatMap((g) =>
    g.categories.flatMap((c) => c.types.map((t) => [foldType(t), c.name] as [string, string])),
  ),
);

/** Toutes les catégories, dans l'ordre du menu du site, « Autres » en dernier. */
export const CATEGORY_NAMES = [
  ...CATEGORY_GROUPS.flatMap((g) => g.categories.map((c) => c.name)),
  OTHER_CATEGORY,
];

/** Catégorie d'un type de produit Shopify. Un type vide n'a pas de catégorie. */
export function categoryOf(type: string): string {
  const folded = foldType(type || "");
  if (!folded) return "";
  const exact = EXACT.get(folded);
  if (exact) return exact;
  for (const [rule, name] of REGLES) if (rule.test(folded)) return name;
  return OTHER_CATEGORY;
}

export function isCategory(name: string) {
  return CATEGORY_NAMES.includes(name);
}

/** Les types de produit d'une liste qui tombent dans les catégories choisies.
 * Une valeur qui n'est pas une catégorie (ancien lien « famille=Chaise de
 * bar ») reste un type de produit tel quel. */
export function typesOfCategories(chosen: string[], allTypes: string[]) {
  const names = new Set(chosen.filter(isCategory));
  const types = new Set(chosen.filter((c) => !isCategory(c)));
  if (names.size) for (const t of allTypes) if (names.has(categoryOf(t))) types.add(t);
  return [...types];
}

/** Catégories présentes, avec leur nombre de fiches, dans l'ordre du menu. */
export function categoryCounts(typeCounts: { type: string; count: number }[]) {
  const counts = new Map<string, number>();
  for (const { type, count } of typeCounts) {
    const name = categoryOf(type);
    if (name) counts.set(name, (counts.get(name) || 0) + count);
  }
  return CATEGORY_NAMES.filter((n) => counts.has(n)).map((n) => ({
    type: n,
    count: counts.get(n)!,
  }));
}

/** Groupe du menu (« Sièges », « Luminaires »…) d'une catégorie. */
export function groupOf(name: string) {
  return CATEGORY_GROUPS.find((g) => g.categories.some((c) => c.name === name))?.group ?? "";
}
