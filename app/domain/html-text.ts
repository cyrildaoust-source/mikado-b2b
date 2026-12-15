/**
 * Texte d'une page d'éditeur : entités HTML décodées, espaces resserrés.
 * Partagé par les lecteurs Rubelli et Designers Guild. Dedar garde le sien,
 * qui ne resserre pas les espaces : ses coloris déjà importés en dépendent.
 */
export const decodeEntities = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
