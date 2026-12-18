import type { CSSProperties } from "react";

// Mesurer en largeurs d'image et en intervalles. Le navigateur connaît les
// dimensions réelles, y compris au premier affichage et après une rotation.
type Column = { column: number; height: number; gaps: number };
type Position = CSSProperties & Record<`--scene-${"x" | "y"}${2 | 3 | 4}`, number | string>;

function columns(count: number): Column[] {
  return Array.from({ length: count }, (_, i) => ({ column: i + 1, height: 0, gaps: 0 }));
}

export function emptyLayout() {
  return [columns(2), columns(3), columns(4)];
}

// Pour choisir la colonne seulement, un intervalle vaut environ 3 % d'une
// largeur. Le placement, lui, utilise la valeur exacte fournie par la feuille.
function compare(a: Column, b: Column) {
  return a.height - b.height + (a.gaps - b.gaps) * 0.03 || a.column - b.column;
}

function offset({ height, gaps }: Column) {
  return `calc(${+(height * 100).toFixed(5)}% + ${gaps} * var(--scene-gap))`;
}

function position([two, three, four]: Column[]): Position {
  return {
    "--scene-x2": two.column, "--scene-y2": offset(two),
    "--scene-x3": three.column, "--scene-y3": offset(three),
    "--scene-x4": four.column, "--scene-y4": offset(four),
  };
}

// Une seule carte dans le DOM. Les trois placements sont prêts côté serveur.
// À chaque ajout, seules les nouvelles cartes sont réparties.
export function extendLayout(previous: Column[][], photos: { width?: number; height?: number }[]) {
  const layout = previous.map((set) => set.map((column) => ({ ...column })));
  const positions = photos.map(({ width, height }) => {
    const shortest = layout.map((set) => set[0]);
    const style = position(shortest);

    for (const column of shortest) {
      column.height += width && height ? height / width : 1;
      column.gaps++;
    }
    for (const set of layout) set.sort(compare);

    return style;
  });

  // Le premier repère commence au bas de la colonne la plus courte.
  const ends = layout[2].map((_, i) => position(layout.map((set) => set[i] ?? set[0])));

  return { layout, positions, ends };
}
