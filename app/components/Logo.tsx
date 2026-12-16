import { jeton } from "../design/jetons";
import { APP_NAME } from "../domain/brand";

/**
 * Logo Mikado (Cyril, 14/12/2026 : « le logo Mikado Pro, un mot en
 * capitales espacées, c'est gaz »). Le vrai logo de mikadodeco.be, « Mikado. »
 * en vecteur, repris des maquettes Mikado Studio, suivi de « Pro » dans la
 * police de l'outil. Une seule couleur (currentColor) : il prend celle du texte.
 *
 * Plus jamais de logo simulé par un mot en capitales et un espacement des
 * lettres : tests/logo.test.ts le refuse.
 */
function MikadoMark({ className }: { className?: string }) {
  return (
    <svg
      className={className ? `mk-logo-mark ${className}` : "mk-logo-mark"}
      viewBox="0 0 68 18"
      height={jeton("--taille-18")}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <use href="/mikado.svg#marque" />
    </svg>
  );
}

/** Logo de l'outil : « Mikado. » et « Pro ». `compact` : la marque seule (menu réduit aux icônes). */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="mk-logo" role="img" aria-label={APP_NAME}>
      <MikadoMark />
      {!compact && (
        <span className="mk-logo-pro" aria-hidden="true">
          Pro
        </span>
      )}
    </span>
  );
}
