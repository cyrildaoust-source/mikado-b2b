import { useEffect, useMemo, useRef, type CSSProperties } from "react";

/**
 * Montant dont les chiffres qui changent défilent, avec un léger décalage
 * entre eux (Cyril, 13/12/2026, option 21). Les caractères sont comparés
 * depuis la droite, où sont les unités : « 1 240,00 € » → « 1 395,00 € »
 * ne fait bouger que « 39 ». Le premier affichage ne bouge pas, et un
 * nouveau rendu au même montant n'interrompt pas le mouvement.
 */
/**
 * Décalage du chiffre de rang `rang` (0 pour le premier qui change, à
 * gauche) : des écarts qui se resserrent, 25, 15, 10, 5 ms, puis plus rien
 * au-delà de 60 ms. Un décalage constant faisait défiler les chiffres comme
 * un métronome (skill choreograph, règle 3).
 */
const DELAIS = [0, 25, 40, 50, 55, 60];
export function delaiChiffre(rang: number) {
  return DELAIS[Math.min(Math.max(rang, 0), DELAIS.length - 1)]!;
}

/** Style d'un chiffre qui change : son retard d'entrée, lu par la feuille de style. */
type DelaiStyle = CSSProperties & { "--delai": string };
const delaiStyle = (rang: number): DelaiStyle => ({ "--delai": `${delaiChiffre(rang)}ms` });

export function ChiffresRoulants({ texte }: { texte: string }) {
  const avant = useRef<string | null>(null);
  const rangs = useMemo(() => {
    const old = avant.current === null ? null : [...avant.current];
    const chars = [...texte];
    let rang = 0;
    return chars.map((c, i) =>
      old !== null && /\d/.test(c) && old[old.length - (chars.length - i)] !== c ? rang++ : -1,
    );
  }, [texte]);
  useEffect(() => {
    avant.current = texte;
  }, [texte]);
  const chars = [...texte];
  // Un lecteur d'écran lit le montant d'un seul tenant, pas « 1 0 0 8 , 0 0 ».
  return (
    <>
      <span className="visually-hidden">{texte}</span>
      <span className="chiffres-roulants" aria-hidden="true">
        {chars.map((c, i) => {
          const rang = rangs[i];
          return (
            <span
              // La clé change avec le chiffre : le nouveau entre, l'ancien part.
              key={`${chars.length - i}-${c}`}
              className={rang >= 0 ? "is-change" : undefined}
              style={rang >= 0 ? delaiStyle(rang) : undefined}
            >
              {c}
            </span>
          );
        })}
      </span>
    </>
  );
}
