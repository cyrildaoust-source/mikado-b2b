import type { AtRule, Container, Plugin, Root } from "postcss";

/**
 * Survols réservés à la souris (skill gestures, 14/12/2026). Sur iPad et
 * téléphone, un toucher déclenche le `:hover` et le laisse collé après le
 * doigt : un bouton reste foncé, une carte reste soulevée. Au build, chaque
 * règle `:hover` passe dans `@media (hover: hover) and (pointer: fine)`.
 *
 * - Une liste `a:hover, b:focus-visible` est coupée en deux : `b` garde sa
 *   règle pour tous les écrans.
 * - `:not(:hover)` décrit l'état sans survol, le plus courant au doigt : la
 *   règle reste pour tous.
 * - Une règle déjà dans un `@media (hover: hover)` ne bouge pas.
 */
export const POINTER_MEDIA = "(hover: hover) and (pointer: fine)";

const hovers = (selector: string) =>
  selector.replace(/:not\(\s*:hover\s*\)/g, "").includes(":hover");

const insideHoverMedia = (node: Container | undefined): boolean => {
  // SAFETY: un nœud non racine a pour parent un conteneur, et type "atrule" désigne un AtRule.
  for (let p = node; p && p.type !== "root"; p = p.parent as Container | undefined)
    if (p.type === "atrule" && /hover\s*:\s*hover/.test((p as AtRule).params)) return true;
  return false;
};

export function survolPointeur(): Plugin {
  return {
    postcssPlugin: "mikado-survol-pointeur",
    Once(root: Root, { AtRule }) {
      root.walkRules((rule) => {
        if (!hovers(rule.selector) || insideHoverMedia(rule.parent)) return;
        // SAFETY: lu seulement si son type est "atrule" ; sinon parent n'est pas consulté.
        const parent = rule.parent as AtRule | undefined;
        if (parent?.type === "atrule" && parent.name.endsWith('keyframes')) return;
        const withHover = rule.selectors.filter(hovers);
        const rest = rule.selectors.filter((s) => !hovers(s));
        const media = new AtRule({ name: "media", params: POINTER_MEDIA });
        media.append(rule.clone({ selectors: withHover }));
        if (rest.length) {
          rule.selectors = rest;
          rule.after(media);
        } else rule.replaceWith(media);
      });
    },
  };
}
