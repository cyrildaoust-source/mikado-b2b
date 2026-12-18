// Seule la comparaison ignore la version et le suffixe des copies Shopify.
// Le signet garde toujours la clé du fichier exact.
function sceneIdentity({ image, imageKey }: { image: string; imageKey: string }) {
  if (!image.startsWith("https://cdn.shopify.com/")) return imageKey;

  return image.split("?", 1)[0].replace(/_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?=\.\w+$)/i, "");
}

// Une correspondance sur le fichier ou sur la source visuelle suffit.
// La source d'import reste privée, seul son condensat arrive dans la grille.
export function newScene(seen: Set<string>, item: { image: string; imageKey: string; sourceKey?: string }) {
  const key = sceneIdentity(item);
  const known = seen.has(key) || (item.sourceKey && seen.has(item.sourceKey));
  seen.add(key);

  if (item.sourceKey) seen.add(item.sourceKey);

  return !known;
}
