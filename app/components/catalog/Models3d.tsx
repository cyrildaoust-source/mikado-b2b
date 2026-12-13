import { ACCESS_NOTE, type Models3d } from "../../domain/models3d";
import { useT } from "../../i18n/react";

/** « Modèles 3D » de la fiche : fichiers du produit, page de la marque ou bibliothèque. */
export function Models3dBlock({ models, title }: { models: Models3d; title: string }) {
  const { t, tx } = useT();
  const link = { target: "_blank", rel: "noreferrer noopener" } as const;
  return (
    <section className="product-models" aria-label={t("Modèles 3D")}>
      <h2>{t("Modèles 3D")}</h2>
      {models.files.length > 0 && (
        <ul>
          {models.files.map((f) => (
            <li key={f.url}>
              <a className="button" href={f.url} {...link} download>
                {tx("Télécharger {format}", { format: f.format })}
              </a>
            </li>
          ))}
        </ul>
      )}
      {models.files.length === 0 && models.page && (
        <p>
          <a className="button" href={models.page} {...link}>
            {t("Télécharger le modèle 3D")}
          </a>
          <span className="muted">{tx("Sur le site de la marque, page de {title}.", { title })}</span>
        </p>
      )}
      {models.library && (
        <p>
          {models.library.access === "dealer_login" ? (
            <span>
              {tx("{vendor} réserve ses fichiers 3D aux revendeurs. Demandez-nous le modèle de {title} : nous vous l'envoyons.", { vendor: models.library.vendor, title })}
            </span>
          ) : (
            <>
              <a className="button" href={models.library.url} {...link}>
                {tx("Bibliothèque 3D {vendor}", { vendor: models.library.vendor })}
              </a>
              <span className="muted">
                {tx("{v1}Cherchez « {title} ». {v2}", { v1: models.library.formats.length ? `${models.library.formats.join(", ")}. ` : "", title, v2: ACCESS_NOTE[models.library.access] })}
              </span>
            </>
          )}
        </p>
      )}
    </section>
  );
}
