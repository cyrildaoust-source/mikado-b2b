import { useEffect, useRef, useState } from "react";

/**
 * Petite photo d'un échantillon de tissu ou de tapis (13/12/2026). Sans photo
 * connue, une pastille neutre garde l'alignement de la liste.
 */
export function StockThumb({ src, large = false }: { src: string; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // Une erreur survenue avant l'hydratation n'appelle pas onError.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0 && img.currentSrc) setFailed(true);
  }, [src]);
  const cls = `stock-thumb${large ? " is-large" : ""}`;
  if (!src || failed) return <span className={`${cls} is-empty`} aria-hidden="true" />;
  return (
    <img
      ref={ref}
      className={cls}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      width={large ? 160 : 40}
      height={large ? 160 : 40}
      onError={() => setFailed(true)}
    />
  );
}
