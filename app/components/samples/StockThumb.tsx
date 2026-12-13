import { useEffect, useRef, useState } from "react";

/**
 * Petite photo d'un échantillon de tissu ou de tapis (13/12/2026). Sans photo
 * connue, une pastille neutre garde l'alignement de la liste.
 */
export function StockThumb({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // Une erreur survenue avant l'hydratation n'appelle pas onError.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0 && img.currentSrc) setFailed(true);
  }, [src]);
  if (!src || failed) return <span className="stock-thumb" aria-hidden="true" />;
  return (
    <img
      ref={ref}
      className="stock-thumb"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      width={40}
      height={40}
      onError={() => setFailed(true)}
    />
  );
}
