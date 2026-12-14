import { useEffect, useMemo, useRef, type CSSProperties } from "react";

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
  return (
    <span className="chiffres-roulants">
      {chars.map((c, i) => {
        const rang = rangs[i];
        return (
          <span
            key={`${chars.length - i}-${c}`}
            className={rang >= 0 ? "is-change" : undefined}
            style={rang >= 0 ? ({ "--rang": rang } as CSSProperties) : undefined}
          >
            {c}
          </span>
        );
      })}
    </span>
  );
}
