import { useFetcher } from "react-router";
import { ACCESS_NOTE, MODEL_REQUEST_FORMATS, pconLink, type Models3d, type Models3dRequestError } from "../../domain/models3d";
import { useT } from "../../i18n/react";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Button } from "~/components/ui/button";

/** Demande des fichiers 3D à Mikado Deco : formats cochés et mot facultatif. */
function Models3dRequest({ vendor, title, intro }: { vendor: string; title: string; intro: boolean }) {
  const { t, tx } = useT();
  const fetcher = useFetcher<{ models3d?: { ok: boolean; error?: Models3dRequestError } }>();
  const result = fetcher.data?.models3d;
  if (result?.ok)
    return (
      <p role="status">
        {t("Demande envoyée. Fichiers par e-mail.")}
      </p>
    );
  return (
    <fetcher.Form method="post" className="models-request">
      <Input type="hidden" name="intent" value="models3d" />
      {intro && (
        <p>
          {tx("Fichiers 3D de {title} chez {vendor} : sur demande.", { vendor, title })}
        </p>
      )}
      <fieldset>
        <legend>{t("Formats souhaités")}</legend>
        {MODEL_REQUEST_FORMATS.map((f) => (
          <label key={f.id}>
            <Input type="checkbox" name="format" value={f.id} defaultChecked={f.id === "dwg2d" || f.id === "dwg3d"} />{" "}
            {f.label}
          </label>
        ))}
      </fieldset>
      <label>
        {t("Précision (facultatif)")}
        <Textarea name="note" rows={2} maxLength={1000} />
      </label>
      {result?.error && (
        <p role="alert">
          {result.error === "formats"
            ? t("Cochez au moins un format.")
            : result.error === "limit"
              ? t("Vingt demandes aujourd’hui. Urgent ? shop@mikadodeco.be")
              : t("Échec de l’envoi. Réessayez.")}
        </p>
      )}
      <Button type="submit" className="button" disabled={fetcher.state !== "idle"}>
        {t("Demander les fichiers 3D")}
      </Button>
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
                {tx("{vendor} réserve ses fichiers 3D aux revendeurs. Demandez-nous {title}.", { vendor: models.library.vendor, title })}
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
            {tx("Dans pCon.catalog, compte gratuit : cherchez « {title} » chez {vendor}.", { vendor: models.pcon.vendor, title })}
          </span>
        </p>
      )}
    </section>
  );
}
