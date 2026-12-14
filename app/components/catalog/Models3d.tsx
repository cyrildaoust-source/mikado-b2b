import { useFetcher } from "react-router";
import { ACCESS_NOTE, MODEL_REQUEST_FORMATS, pconLink, type Models3d, type Models3dRequestError } from "../../domain/models3d";
import { useT } from "../../i18n/react";

/** Demande des fichiers 3D à Mikado Deco : formats cochés et mot facultatif. */
function Models3dRequest({ vendor, title, intro }: { vendor: string; title: string; intro: boolean }) {
  const { t, tx } = useT();
  const fetcher = useFetcher<{ models3d?: { ok: boolean; error?: Models3dRequestError } }>();
  const result = fetcher.data?.models3d;
  if (result?.ok)
    return (
      <p role="status">
        {t("Demande envoyée. Nous vous envoyons les fichiers par e-mail.")}
      </p>
    );
  return (
    <fetcher.Form method="post" className="models-request">
      <input type="hidden" name="intent" value="models3d" />
      {intro && (
        <p>
          {tx("{vendor} ne publie pas de lien direct vers ses fichiers 3D. Demandez-nous ceux de {title} : nous vous les envoyons.", { vendor, title })}
        </p>
      )}
      <fieldset>
        <legend>{t("Formats souhaités")}</legend>
        {MODEL_REQUEST_FORMATS.map((f) => (
          <label key={f.id}>
            <input type="checkbox" name="format" value={f.id} defaultChecked={f.id === "dwg2d" || f.id === "dwg3d"} />{" "}
            {f.label}
          </label>
        ))}
      </fieldset>
      <label>
        {t("Précision (facultatif)")}
        <textarea name="note" rows={2} maxLength={1000} />
      </label>
      {result?.error && (
        <p role="alert">
          {result.error === "formats"
            ? t("Cochez au moins un format.")
            : result.error === "limit"
              ? t("Vous avez déjà envoyé vingt demandes aujourd'hui. Écrivez à shop@mikadodeco.be si c'est urgent.")
              : t("La demande n'est pas partie. Réessayez dans un instant.")}
        </p>
      )}
      <button type="submit" className="button" disabled={fetcher.state !== "idle"}>
        {t("Demander les fichiers 3D")}
      </button>
    </fetcher.Form>
  );
}

/** « Modèles 3D » de la fiche : fichiers du produit, page de la marque ou bibliothèque,
 * et le catalogue pCon de la marque quand elle en a un. */
export function Models3dBlock({ models, title, productId }: { models: Models3d; title: string; productId: string }) {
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
        <Models3dRequest vendor={models.onRequest.vendor} title={title} intro />
      )}
      {models.library && (
        <div>
          {models.library.access === "dealer_login" ? (
            <>
              <p>
                {tx("{vendor} réserve ses fichiers 3D aux revendeurs. Demandez-nous le modèle de {title} : nous vous l'envoyons.", { vendor: models.library.vendor, title })}
              </p>
              <Models3dRequest vendor={models.library.vendor} title={title} intro={false} />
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
        <p className="models-pcon">
          <a className="button" href={pconLink(models.pcon.vendor, productId)} {...link}>
            {t("Ouvrir dans pCon")}
          </a>
          <span className="muted">
            {tx("Catalogue {vendor} dans pCon.catalog : modèles configurables, téléchargeables avec un compte pCon gratuit. Cherchez « {title} ».", { vendor: models.pcon.vendor, title })}
          </span>
        </p>
      )}
    </section>
  );
}
