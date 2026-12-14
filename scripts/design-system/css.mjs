// Lecture des feuilles de style pour le contrôle du design system.
//
// Pas d'analyseur externe : le CSS de l'outil est simple (pas de Sass, pas de
// CSS-in-JS). On découpe le texte en déclarations « propriété: valeur » avec
// leur position, pour que le contrôle puisse les signaler et la correction
// les réécrire à la même place.

/**
 * Parcourt un texte CSS et rend la liste de ses déclarations.
 * Chaque déclaration : { prop, value, start, end, line, selector, atrules }.
 * start et end bornent la valeur (sans le « ; » ni les espaces autour).
 * Les préludes d'@-règles (@media, @container) sont rendus à part.
 */
export function lireCss(texte) {
  const declarations = [];
  const preludes = [];
  // Pile des blocs ouverts : { kind: "rule" | "at", text }.
  const pile = [];
  let i = 0;
  let debut = 0; // début de l'instruction en cours
  let profondeurParen = 0;
  const n = texte.length;

  // Lignes calculées à la demande, en cache, pour les gros fichiers.
  const debutsLignes = [0];
  for (let k = 0; k < n; k++)
    if (texte.charCodeAt(k) === 10) debutsLignes.push(k + 1);
  const ligne = (pos) => {
    let bas = 0;
    let haut = debutsLignes.length - 1;
    while (bas < haut) {
      const milieu = (bas + haut + 1) >> 1;
      if (debutsLignes[milieu] <= pos) bas = milieu;
      else haut = milieu - 1;
    }
    return bas + 1;
  };

  const contexte = () => ({
    selector: [...pile].reverse().find((b) => b.kind === "rule")?.text ?? "",
    atrules: pile.filter((b) => b.kind === "at").map((b) => b.text),
  });

  const finInstruction = (fin) => {
    const brut = texte.slice(debut, fin);
    const sansCommentaires = brut.replace(/\/\*[\s\S]*?\*\//g, (m) =>
      " ".repeat(m.length),
    );
    const deuxPoints = indexHorsParen(sansCommentaires, ":");
    if (deuxPoints < 0) return;
    const prop = sansCommentaires.slice(0, deuxPoints).trim();
    if (!/^(--)?-?[a-zA-Z][\w-]*$/.test(prop) && !/^--[\w-]+$/.test(prop))
      return;
    let vStart = debut + deuxPoints + 1;
    let vEnd = fin;
    while (vStart < vEnd && /\s/.test(texte[vStart])) vStart++;
    while (vEnd > vStart && /\s/.test(texte[vEnd - 1])) vEnd--;
    declarations.push({
      prop: prop.toLowerCase().startsWith("--") ? prop : prop.toLowerCase(),
      value: texte.slice(vStart, vEnd),
      start: vStart,
      end: vEnd,
      line: ligne(vStart),
      ...contexte(),
    });
  };

  while (i < n) {
    const c = texte[i];
    if (c === "/" && texte[i + 1] === "*") {
      const f = texte.indexOf("*/", i + 2);
      i = f < 0 ? n : f + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      i = finChaine(texte, i);
      continue;
    }
    if (c === "(") profondeurParen++;
    else if (c === ")") profondeurParen = Math.max(0, profondeurParen - 1);
    else if (profondeurParen === 0 && c === ";") {
      const brut = texte
        .slice(debut, i)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .trim();
      if (brut.startsWith("@")) {
        // @import, @charset : pas de valeur de design.
      } else finInstruction(i);
      debut = i + 1;
    } else if (profondeurParen === 0 && c === "{") {
      const brut = texte
        .slice(debut, i)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .trim();
      if (brut.startsWith("@")) {
        pile.push({ kind: "at", text: brut });
        const nom = /^@([\w-]+)/.exec(brut)?.[1] ?? "";
        if (nom === "media" || nom === "container") {
          const offset = texte.indexOf(brut.slice(0, 6), debut);
          preludes.push({
            rule: nom,
            text: brut,
            start: offset,
            line: ligne(offset),
            ...contexte(),
          });
        }
      } else pile.push({ kind: "rule", text: brut });
      debut = i + 1;
    } else if (profondeurParen === 0 && c === "}") {
      // Dernière déclaration d'un bloc sans « ; ».
      const brut = texte
        .slice(debut, i)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .trim();
      if (brut && !brut.startsWith("@")) finInstruction(i);
      pile.pop();
      debut = i + 1;
    }
    i++;
  }
  return { declarations, preludes };
}

export function finChaine(texte, i) {
  const q = texte[i];
  let k = i + 1;
  while (k < texte.length && texte[k] !== q) {
    if (texte[k] === "\\") k++;
    k++;
  }
  return k + 1;
}

function indexHorsParen(s, car) {
  let p = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'") {
      k = finChaine(s, k) - 1;
      continue;
    }
    if (c === "(") p++;
    else if (c === ")") p--;
    else if (p === 0 && c === car) return k;
  }
  return -1;
}
