import type { DetailsHTMLAttributes, ReactNode } from "react";

/**
 * Bloc repliable de l'outil : un titre, un état court à côté, un chevron.
 * L'en-tête reste du texte aligné sur les champs : ni fond gris au survol,
 * ni marge négative, ni hauteur plus grande que son contenu (Cyril,
 * 14/12/2026 : « why is there an hover there? »). Le style vit dans
 * styles/disclosure.css ; tests/disclosure.test.ts refuse qu'une autre
 * feuille redonne un fond à un en-tête repliable.
 */
export function Disclosure({
  title,
  aside,
  className,
  children,
  ...rest
}: Omit<DetailsHTMLAttributes<HTMLDetailsElement>, "title"> & {
  /** Titre de l'en-tête. */
  title: ReactNode;
  /** État court à côté du titre (« À préciser : l'étage »), en gris. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className={className ? `disclosure ${className}` : "disclosure"} {...rest}>
      <summary>
        <span className="disclosure-title">{title}</span>
        {aside != null && aside !== "" && <small className="disclosure-aside">{aside}</small>}
      </summary>
      {children}
    </details>
  );
}
