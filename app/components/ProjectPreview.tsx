import { useState } from "react";
import { documentImage } from "../domain/document-image";
import { sized } from "./catalog/image";

/** Une seule photo, la suivante prenant le relais si le CDN ne répond pas. */
export function ProjectPreview({ images = [], scene, custom }: {
  images?: string[];
  scene?: string;
  custom?: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const sources = [custom, documentImage(scene), ...images.map(documentImage)];
  const src = sources.find((image) => image && !failed.includes(image));
  const landscape = src && (src === scene || src === custom);
  return (
    <span className="project-preview" aria-hidden="true" data-landscape={landscape || undefined}>
      {src ? (
        <img key={src} src={sized(src, landscape ? 800 : 400)} alt="" loading="lazy"
          onError={() => setFailed((list) => [...list, src])} />
      ) : (
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M7 41V7h34v34H30m-7 0H7m0-16h10m7 0h17M24 7v8m0 7v12M11 11h9v10h-9zm17 19h9v7h-9z" />
          <path d="M23 41a7 7 0 0 1 7-7v7M24 15a7 7 0 0 1 7 7h-7" />
        </svg>
      )}
    </span>
  );
}
