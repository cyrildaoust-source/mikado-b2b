/**
 * Constat 49 : sélection de variantes pour un projet, gardée dans ce
 * navigateur. Chaque entrée fige ce qu'on a vu (photo, référence, dimensions,
 * prix, délai) au moment de l'ajout ; la page Sélection les compare et prépare
 * une demande d'échantillons.
 */
export type Picked = {
  variantId: string;
  productId: string;
  vendor: string;
  title: string;
  finish: string;
  sku: string;
  price: number;
  image: string;
  dimensions: string;
  lead: string;
  addedAt: string;
};

const KEY = "mikado-selection-v1";
export const SELECTION_MAX = 30;

export function readSelection(): Picked[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw)
      ? (raw as Picked[]).filter((p) => p && typeof p.variantId === "string")
      : [];
  } catch {
    return [];
  }
}

/** Rend false si le navigateur refuse l'écriture : l'écran le dit. */
function write(items: Picked[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
    window.dispatchEvent(new Event("mikado-selection"));
    return true;
  } catch {
    return false;
  }
}

export function addPicked(p: Picked) {
  const items = readSelection().filter((x) => x.variantId !== p.variantId);
  if (items.length >= SELECTION_MAX) return false;
  return write([...items, p]);
}

export function removePicked(variantId: string) {
  return write(readSelection().filter((x) => x.variantId !== variantId));
}

export function clearSelection() {
  return write([]);
}

/** Demande d'échantillons à Mikado Deco, avec la date avant laquelle les recevoir. */
export function sampleRequest(
  items: Picked[],
  before: string,
  project: string,
) {
  const lines = items.map(
    (p) =>
      `- ${p.vendor} · ${p.title}${p.finish ? ` - ${p.finish}` : ""}${p.sku ? ` (réf. ${p.sku})` : ""}`,
  );
  const when = before
    ? new Date(`${before}T12:00:00Z`).toLocaleDateString("fr-BE", {
        timeZone: "Europe/Brussels",
      })
    : "";
  return `mailto:shop@mikadodeco.be?subject=${encodeURIComponent(
    `Échantillons${project ? ` · ${project}` : ""}`,
  )}&body=${encodeURIComponent(
    `Bonjour,\n\nPouvez-vous me faire parvenir les échantillons suivants${project ? ` pour le projet ${project}` : ""} :\n${lines.join("\n")}\n${when ? `\nJ'aimerais les recevoir avant le ${when}.\n` : ""}\nMerci.`,
  )}`;
}
