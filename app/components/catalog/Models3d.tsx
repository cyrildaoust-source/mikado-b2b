import type { Models3d } from "../../domain/models3d";
import { ACCESS_NOTE, pconLink } from "../../domain/model-links";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";

/** Fichiers 3D sur demande : le formulaire commun des demandes (constat 18). */
function Models3dRequest({ vendor, title, intro, onRequest }: { vendor: string; title: string; intro: boolean; onRequest?: () => void }) {
  const { t, tx } = useT();
  if (!onRequest) return null;
  return (
    <p className="models-request">
      {intro && <span>{tx("Fichiers 3D de {title} chez {vendor} : sur demande.", { vendor, title })} </span>}
      <Button variant="secondary" type="button" onClick={onRequest}>
        {t("Demander les fichiers 3D")}
      </Button>
    </p>
  );
}

/** « Modèles 3D » de la fiche : fichiers du produit, page de la marque ou bibliothèque,
 * et le catalogue pCon de la marque quand elle en a un. */
export function Models3dBlock({
  models,
  title,
  productId,
  onRequest,
}: {
  models: Models3d;
  title: string;
  productId: string;
  /** Ouvre la demande à Mikado Deco ; absent pour le compte Mikado Deco. */
  onRequest?: () => void;
}) {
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
      {models.onRequest && !models.library && (
        <Models3dRequest vendor={models.onRequest.vendor} title={title} intro onRequest={onRequest} />
      )}
      {models.library && (
        <div>
          {models.library.access === "dealer_login" ? (
            <>
              <p>
                {tx("{vendor} réserve ses fichiers 3D aux revendeurs. Demandez-nous {title}.", { vendor: models.library.vendor, title })}
              </p>
              <Models3dRequest vendor={models.library.vendor} title={title} intro={false} onRequest={onRequest} />
            </>
          ) : (
            <p>
              <a className="button" href={models.library.url} {...link}>
                {tx("Bibliothèque 3D {vendor}", { vendor: models.library.vendor })}
              </a>
              <span className="muted">
                {tx("{v1}Cherchez « {title} ». {v2}", { v1: models.library.formats.length ? `${models.library.formats.join(", ")}. ` : "", title, v2: ACCESS_NOTE[models.library.access] })}
              </span>
            </p>
          )}
        </div>
      )}
      {models.pcon && (
        <p>
          <a
            className="button"
            href={pconLink(models.pcon.vendor, productId)}
            {...link}
            title={t("pCon.catalog, compte gratuit")}
          >
            {t("Ouvrir dans pCon")}
          </a>
        </p>
      )}
    </section>
  );
}
