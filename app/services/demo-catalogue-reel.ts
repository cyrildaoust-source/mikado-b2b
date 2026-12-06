/**
 * Catalogue de démonstration réaliste (06/12/2026) : noms, marques, familles,
 * finitions et prix publics relevés sur la boutique, pour que les contrôles
 * d'écran voient de vrais titres longs, des « Default Title », des fiches à
 * sept finitions et des familles nombreuses. Servi en mode démo seulement,
 * avec APP_DEMO_CATALOGUE=reel. Les photos restent des aplats.
 */
export type DemoRow = [
  id: number,
  title: string,
  vendor: string,
  productType: string,
  variants: [title: string, sku: string, euros: number][],
];

const tissus = (code: string, base: number, steps: number[]): DemoRow[4] => [
  ["Moss 0014", `AND-${code}-A235A027A484`, base + steps[3]],
  ...steps.map((s, i): [string, string, number] => [`Tissu catégorie ${i + 1}`, `AND-${code}-A235FG${i + 1}`, base + s]),
];

export const DEMO_REEL: DemoRow[] = [
  [201, "Élément de canapé Develius Mellow EV8H méridienne gauche 119 × 150 cm", "&Tradition", "Élément de canapé", tissus("EV8H-135557", 2399, [0, 140, 210, 550, 1790, 2200])],
  [202, "Élément de canapé Develius Mellow EV8G extrémité ouverte droite 119 × 97 cm", "&Tradition", "Élément de canapé", tissus("EV8G-135556", 1849, [0, 210, 280, 480, 1370, 1720])],
  [203, "Élément de canapé divan gauche Wave Royal Velvet", "HKliving", "Élément de canapé", [["Caramel", "HKL-MZM5577", 1695], ["Espresso", "HKL-MZM5559", 1695], ["Vert", "HKL-MZM5523", 1695], ["Magnolia", "HKL-MZM5532", 1695], ["Thai Curry", "HKL-CEW0161", 1695]]],
  [204, "Élément de canapé divan gauche Wave lin", "HKliving", "Élément de canapé", [["Vert kaki", "HKL-CEW0044", 1825], ["Ocre brûlé", "HKL-CEW0053", 1825], ["Vieux rose", "HKL-CEW0062", 1825]]],
  [205, "Élément de canapé divan gauche Wave Pure", "HKliving", "Élément de canapé", [["Ivoire", "HKL-CEW0008", 1595]]],
  [206, "Table d'appoint 03 Pawn Ø 35 cm", "Serax", "Table d'appoint", [["Rouge foncé", "SER-PWN-B4624001317", 320], ["Gris", "SER-PWN-B4624001800", 320]]],
  [207, "Table d'appoint 02 Pawn Ø 31 cm", "Serax", "Table d'appoint", [["Ocre", "SER-PWN-B4624002201", 320], ["Vert foncé", "SER-PWN-B4624002504", 320], ["Brun", "SER-PWN-B4624002700", 320]]],
  [208, "Suspension Vertigo Ø 200 cm", "Petite Friture", "Suspension", [["Noir", "PF-L0020101", 1165], ["Cuivre", "PF-L0020104", 1165], ["Bronze", "PF-L0020111", 1165], ["Blanc", "PF-L0020102", 1165], ["Rose poudré", "PF-L0020118", 1165], ["Bleu paon", "PF-L0020121", 1165]]],
  [209, "Suspension Vertigo Ø 140 cm", "Petite Friture", "Suspension", [["Noir", "PF-L0020301", 974], ["Cuivre", "PF-L0020304", 974], ["Bronze", "PF-L0020311", 974]]],
  [210, "Suspension Vertigo Ø 110 cm", "Petite Friture", "Suspension", [["Noir", "PF-L0020901", 873], ["Cuivre", "PF-L0020904", 873], ["Bronze", "PF-L0020911", 873]]],
  [211, "Service à gâteau Holly Heart", "Doing Goods", "Service à gâteau", [["Default Title", "1.30.10.053.923.4", 65]]],
  [212, "Porte-bouteilles Bodhi Bamboo", "Doing Goods", "Porte-bouteilles", [["Default Title", "1.20.50.032.926.5", 350]]],
  [213, "Décoration de Noël Hari Hot Air Balloon Bleu", "Doing Goods", "Décoration de Noël", [["Default Title", "1.20.50.054.045.3", 20]]],
  [214, "Tabouret Series 430", "Verpan", "Tabouret", [["Hallingdal 180", "VRP-910702XX", 585]]],
  [215, "Tabouret de comptoir Series 430", "Verpan", "Tabouret de comptoir", [["Hallingdal 180", "VRP-91070501-65", 1065]]],
  [216, "Tabouret de bar Series 430", "Verpan", "Tabouret de bar", [["Default Title", "VRP-91070501-75", 1065]]],
  [217, "Table à manger Series 430 Ø 160 cm", "Verpan", "Table à manger", [["Blanc", "VRP-116909", 2564], ["Noir", "VRP-116910", 2564]]],
  [218, "Table à manger Series 430 Ø 120 cm", "Verpan", "Table à manger", [["Blanc", "VRP-116905", 1886], ["Noir", "VRP-116906", 1886]]],
  [219, "Suspension Spiral SP3", "Verpan", "Suspension", [["Argent", "VRP-113269", 4986], ["Or", "VRP-113009", 4986]]],
  [220, "Suspension Spiral SP1", "Verpan", "Suspension", [["Argent", "VRP-111648", 2564], ["Or", "VRP-113267", 2564]]],
  [221, "Suspension Pantop Ø23", "Verpan", "Suspension", [["Blanc crème", "VRP-147551", 188], ["Orange vif", "VRP-147546", 188], ["Rouge cerise", "VRP-147549", 188], ["Noir", "VRP-147544", 188], ["Vert sauge", "VRP-147548", 188], ["Bleu pétrole", "VRP-147545", 188], ["Jaune moutarde", "VRP-147547", 188], ["Gris pierre", "VRP-147550", 188]]],
  [222, "Suspension Panto", "Verpan", "Suspension", [["Petit", "VRP-100114", 1613], ["Grand", "VRP-100100", 2015]]],
  [223, "Suspension Moon XXXL", "Verpan", "Suspension", [["Default Title", "VRP-100275", 18867]]],
  [224, "Suspension Fun 11DM", "Verpan", "Suspension", [["Chromé", "VRP-113826", 1755], ["Laiton", "VRP-110906", 2023]]],
  [225, "Miroir Mirror Sculpture", "Verpan", "Miroir", [["1 pyramide", "VRP-116932", 286], ["4 pyramides", "VRP-116934", 286], ["9 pyramides", "VRP-116936", 286]]],
  [226, "Lampe de table Wire Ø40", "Verpan", "Lampe de table", [["Blanc", "VRP-101330-W", 739], ["Orange", "VRP-101330-O", 739]]],
  [227, "Lampe de table Pantop Ø23", "Verpan", "Lampe de table", [["Blanc crème", "VRP-147542", 256], ["Orange vif", "VRP-147536", 256], ["Rouge cerise", "VRP-147540", 256]]],
  [228, "Lampe baladeuse Pantop Ø18", "Verpan", "Lampe baladeuse", [["Blanc crème", "VRP-147561", 188], ["Orange vif", "VRP-147556", 188], ["Rouge cerise", "VRP-147559", 188]]],
  [229, "Lampadaire Fun 1STM", "Verpan", "Lampadaire", [["Chromé", "VRP-114742", 1285], ["Laiton", "VRP-113552", 1488]]],
  [230, "Lampadaire Wire", "Verpan", "Lampadaire", [["Blanc", "VRP-104134-W", 1075], ["Orange", "VRP-104134-O", 1075]]],
  [231, "Suspension In Fine 160 cm", "DCW éditions", "Suspension", [["Gris foncé", "DCW-IN-FINE-1600-PH-2700K-DG", 867.77], ["Blanc", "DCW-IN-FINE-1600-PH-2700K-WH", 867.77]]],
  [232, "Suspension In Fine 105 cm", "DCW éditions", "Suspension", [["Gris foncé", "DCW-IN-FINE-1050-PH-2700K-DG", 679.34], ["Blanc", "DCW-IN-FINE-1050-PH-2700K-WH", 679.34]]],
  [233, "Suspension Org 200 cm", "DCW éditions", "Suspension", [["Nickel", "DCW-ORG-PH-2000-2400K-NK", 1616.53], ["Laiton", "DCW-ORG-PH-2000-2400K-BR", 1616.53]]],
  [234, "Suspension Luce Cilindrica S2", "Flos", "Suspension", [["Default Title", "FLO-LUCE-F3774000", 3801.65]]],
];
