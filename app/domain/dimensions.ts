export function findDimensions(...texts: string[]) {
  const re = /(?:(?<![A-Za-zÀ-ÿ0-9])[LlPpHhØø]\s*)?\d+(?:[.,]\d+)?\s*(?:[x×]\s*(?:[LlPpHh]\s*)?\d+(?:[.,]\d+)?\s*){1,2}(?:cm|mm|m)\b|[Øø]\s*\d+(?:[.,]\d+)?\s*(?:cm|mm)\b/;
  for (const t of texts) {
    const m = t.replace(/<[^>]+>/g, " ").match(re);
    if (m) return m[0].replace(/\s+/g, " ").trim();
  }
  return "";
}

/** Le modèle reste intact. Seule une mesure finale passe sur la seconde ligne. */
export function catalogueTitle(title: string) {
  const clean = title.trim().replace(/\s+/g, " ");
  const size = findDimensions(clean);
  if (!size || !clean.endsWith(size)) return { name: title, size: "" };
  const head = clean.slice(0, -size.length);
  if (!/[\s,·–-]$/.test(head)) return { name: title, size: "" };
  const name = head.replace(/[\s,·–-]+$/, "");
  return name ? { name, size } : { name: title, size: "" };
}
