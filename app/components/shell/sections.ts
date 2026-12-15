/**
 * Glossaire de l'outil (relecture du 14/12/2026, défaut 23) : un seul mot par
 * notion, le même dans le menu, les titres de page, le fil d'Ariane et la
 * palette ⌘K.
 *
 *   Accueil       la page d'arrivée (plus « Aujourd'hui »)
 *   Devis         la liste des projets chiffrés (plus « Projets »)
 *   À facturer    devis contresignés à facturer, factures à encaisser
 *   Commandes     commandes aux marques
 *   Architectes   comptes des architectes (plus « Accès »)
 *   Échantillons  demandes d'échantillons (plus « Showroom »)
 *   Catalogue, Marques, Matières, Activité, Parrainage, Réglages
 *   Palier        Lin, Chêne… : la remise d'un architecte selon son chiffre
 *   Statut        réservé à l'état d'un devis (Brouillon, Envoyé, Accepté…)
 *
 * /app/showroom renvoie vers /app/echantillons.
 */
export const GLOSSAIRE = {
  accueil: "Accueil",
  devis: "Devis",
  mesDevis: "Mes devis",
  aFacturer: "À facturer",
  commandes: "Commandes",
  architectes: "Architectes",
  echantillons: "Échantillons",
  catalogue: "Catalogue",
  marques: "Marques",
  matieres: "Matières",
  activite: "Activité",
  parrainage: "Parrainage",
  reglages: "Réglages",
  carnets: "Carnets",
  selection: "Sélection",
  pieces: "Pièces détachées",
  compte: "Mon compte",
  profil: "Profil",
  bureau: "Mon bureau",
  pratique: "Ma pratique",
  visites: "Visites",
  palier: "Palier",
  statut: "Statut",
} as const;

export type IconKey =
  | "accueil"
  | "devis"
  | "aFacturer"
  | "commandes"
  | "architectes"
  | "parrainage"
  | "activite"
  | "echantillons"
  | "catalogue"
  | "marques"
  | "matieres"
  | "carnets"
  | "selection"
  | "pieces"
  | "compte"
  | "bureau"
  | "pratique"
  | "visites";

export type NavPage = {
  to: string;
  /** Libellé français, clé de traduction. */
  label: string;
  icon: IconKey;
  /** Chemins qui rendent l'entrée active. */
  own: string[];
  end?: boolean;
  /** Entrée active seulement avec ce paramètre (rayon des pièces). */
  query?: [string, string];
};
export type NavSection = NavPage & { sub: NavPage[] };

export type NavAccess = {
  admin: boolean;
  canQuote: boolean;
  showroom: boolean;
};

const G = GLOSSAIRE;

/** Menu de l'outil, dans l'ordre de la barre latérale. */
export function navSections(a: NavAccess): NavSection[] {
  if (a.admin)
    return [
      { to: "/app", label: G.accueil, icon: "accueil", own: [], end: true, sub: [] },
      {
        to: "/app/devis",
        label: G.devis,
        icon: "devis",
        own: ["/app/devis", "/app/quotes"],
        sub: [
          { to: "/app/a-facturer", label: G.aFacturer, icon: "aFacturer", own: ["/app/a-facturer"] },
          { to: "/app/commandes", label: G.commandes, icon: "commandes", own: ["/app/commandes"] },
        ],
      },
      {
        to: "/app/utilisateurs",
        label: G.architectes,
        icon: "architectes",
        own: ["/app/utilisateurs", "/app/activite"],
        sub: [
          { to: "/app/parrainage", label: G.parrainage, icon: "parrainage", own: ["/app/parrainage"] },
          { to: "/app/activite", label: G.activite, icon: "activite", own: ["/app/activite"] },
        ],
      },
      {
        to: "/app/echantillons",
        label: G.echantillons,
        icon: "echantillons",
        own: ["/app/echantillons"],
        sub: a.showroom
          ? [{ to: "/app/showroom", label: G.visites, icon: "visites", own: ["/app/showroom"] }]
          : [],
      },
      {
        to: "/app/catalogue",
        label: G.catalogue,
        icon: "catalogue",
        own: ["/app/catalogue", "/app/selection"],
        sub: [
          { to: "/app/marques", label: G.marques, icon: "marques", own: ["/app/marques"] },
          { to: "/app/matieres", label: G.matieres, icon: "matieres", own: ["/app/matieres"] },
        ],
      },
    ];
  const out: (NavSection | false)[] = [
    { to: "/app", label: G.accueil, icon: "accueil", own: [], end: true, sub: [] },
    { to: "/app/devis", label: G.mesDevis, icon: "devis", own: ["/app/devis", "/app/quotes"], sub: [] },
    a.canQuote && { to: "/app/carnets", label: G.carnets, icon: "carnets", own: ["/app/carnets"], sub: [] },
    a.canQuote &&
      a.showroom && { to: "/app/showroom", label: G.visites, icon: "visites", own: ["/app/showroom"], sub: [] },
    a.canQuote && {
      to: "/app/catalogue",
      label: G.catalogue,
      icon: "catalogue",
      own: ["/app/catalogue"],
      sub: [
        { to: "/app/marques", label: G.marques, icon: "marques", own: ["/app/marques"] },
        { to: "/app/selection", label: G.selection, icon: "selection", own: ["/app/selection"] },
        { to: "/app/echantillons", label: G.echantillons, icon: "echantillons", own: ["/app/echantillons"] },
        {
          to: "/app/catalogue?rayon=pieces",
          label: G.pieces,
          icon: "pieces",
          own: ["/app/catalogue"],
          query: ["rayon", "pieces"],
        },
      ],
    },
    !a.canQuote && { to: "/app/marques", label: G.marques, icon: "marques", own: ["/app/marques"], sub: [] },
    { to: "/app/parrainage", label: G.parrainage, icon: "parrainage", own: ["/app/parrainage"], sub: [] },
    {
      to: "/app/compte",
      label: G.compte,
      icon: "compte",
      own: ["/app/compte", "/app/cabinet", "/app/pratique"],
      sub: [
        { to: "/app/compte", label: G.profil, icon: "compte", own: ["/app/compte"], end: true },
        { to: "/app/cabinet", label: G.bureau, icon: "bureau", own: ["/app/cabinet"] },
        { to: "/app/pratique", label: G.pratique, icon: "pratique", own: ["/app/pratique"] },
      ],
    },
  ];
  return out.filter((s): s is NavSection => Boolean(s));
}

/** Pages du menu à plat, chaque sous-page suivie de sa rubrique. */
export function navPages(a: NavAccess): (NavPage & { section?: string })[] {
  return navSections(a).flatMap((s) => [
    s,
    ...s.sub.filter((x) => x.to !== s.to).map((x) => ({ ...x, section: s.label })),
  ]);
}
