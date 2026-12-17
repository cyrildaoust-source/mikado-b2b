/**
 * Champs relationnels (Cyril, 14/12/2026 : « quand je suis sur l'abat-jour
 * Arc de A, je dois pouvoir cliquer sur A pour ouvrir la page marque ; le fil
 * d'Ariane ne suffit pas »). Une marque, une catégorie, un designer ou une
 * collection affichés dans l'outil mènent à leur page du catalogue. Les
 * adresses sont faites ici seulement, pour que le fil d'Ariane, la fiche, le
 * devis, la sélection et les commandes ouvrent la même page.
 */

const q = encodeURIComponent;

/** Rayon des pièces détachées : la marque et la catégorie restent dans le rayon. */
type Where = { pieces?: boolean };

const base = ({ pieces }: Where = {}) =>
  `/app/catalogue?${pieces ? "rayon=pieces&" : ""}`;

/** Page de la marque : son catalogue, avec son en-tête (délais, fichiers, catalogues). */
export const brandHref = (vendor: string, where?: Where) =>
  `${base(where)}marque=${q(vendor)}`;

/** Catégorie dans la marque (« Canapés » de &Tradition). */
export const categoryHref = (vendor: string, category: string, where?: Where) =>
  `${brandHref(vendor, where)}&famille=${q(category)}`;

/** La fiche connaît la marque dont l’index contient le designer. */
export const designerHref = (designer: string, vendor?: string, where?: Where) =>
  `${vendor ? brandHref(vendor, where) + "&" : base(where)}designer=${q(designer)}`;

/** Collection d'une marque : le catalogue n'a pas de filtre « collection »,
 * la recherche dans la marque retrouve ses produits par leur nom. */
export const collectionHref = (vendor: string, collection: string) =>
  `${brandHref(vendor)}&q=${q(collection)}`;

export const tagHref = (tag: string, where?: Where) => `${base(where)}tag=${q(tag)}`;
export const brandQuotesHref = (vendor: string) => `/app/devis?marque=${q(vendor)}`;
export const productQuotesHref = (product: string) => `/app/devis?produit=${q(product)}`;
export const customerQuotesHref = (customer: string) => `/app/devis?client=${q(customer)}`;
export const accessHref = (id: number) => `/app/utilisateurs?compte=${id}#compte-${id}`;

// Ne jamais publier les balises internes (comptabilité, flux Shopify, campagnes).
// Les tags éditoriaux portent un préfixe public ou appartiennent à ce vocabulaire.
export function tagLabel(raw: string) {
  if (!raw || raw.length > 100) return "";
  const publicTag = /^(?:public|style|matière|couleur|pièce|collection)\s*:\s*(.+)$/iu.exec(raw);

  if (publicTag) return publicTag[1].trim();

  return /^(?:intérieur|extérieur|salon|chambre|bureau|salle à manger|terrasse|jardin|cuisine|bois|chêne|verre|lin|cuir|laiton|marbre|métal|travertin|tissu|velours|céramique|outdoor|indoor|scandinave|contemporain|vintage)$/iu.test(raw) ? raw : "";
}

/** Métachamps qui nomment une autre page : le designer et la collection. */
export const DESIGNER_KEYS = ["custom.designer", "mikado.designer"];
export const COLLECTION_KEYS = ["custom.collection_name"];
