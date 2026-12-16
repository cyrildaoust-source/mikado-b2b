import type { CSSProperties } from "react";

// Seul le champ actif grandit. Il reste dans la feuille, même si le bloc
// d'origine est étroit ou touche le bord. Les coordonnées restent en %.
export function textEditorStyle(box: CSSProperties): CSSProperties {
  const width = `min(100%, max(${box.width}, var(--taille-8-5em)))`;
  // Sur une planche le cadre a une hauteur, dans un carnet il grandit avec la saisie.
  const line = "var(--taille-1-35em)";
  const height = box.height && `min(100%, max(${box.height}, ${line}, var(--taille-44)))`;
  const top = `clamp(0%, ${box.top}, 100% - ${height || line})`;

  return {
    ...box,
    fontSize: `max(var(--texte-16), ${box.fontSize})`,
    width,
    height,
    left: `clamp(0%, ${box.left}, 100% - ${width})`,
    top,
    maxHeight: `calc(100% - ${top})`,
  };
}
