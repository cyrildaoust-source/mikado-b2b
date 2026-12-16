import { documentImage } from "../domain/document-image";
import { sized } from "./catalog/image";

/** Les mêmes photos que sur le devis, sans charger les originaux de Shopify. */
export function ProjectPreview({ images = [] }: { images?: string[] }) {
  const sources = [...new Set(images.map(documentImage).filter(Boolean))].slice(0, 3);

  return (
    <span className="project-preview" aria-hidden="true">
      {sources.length
        ? sources.map((src) => (
            <img
              key={src}
              src={sized(src, 320)}
              alt=""
              loading="lazy"
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ))
        : null}
      <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M7 41V7h34v34H30m-7 0H7m0-16h10m7 0h17M24 7v8m0 7v12M11 11h9v10h-9zm17 19h9v7h-9z" />
        <path d="M23 41a7 7 0 0 1 7-7v7M24 15a7 7 0 0 1 7 7h-7" />
      </svg>
    </span>
  );
}
