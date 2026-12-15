import { EmptyState } from "~/components/ui/empty";
import { Heart as HeartIcon } from "lucide-react";
import { DateInput } from "~/components/ui/date-input";
import { tidy } from "../domain/typography";
import { useEffect, useState } from "react";
import { Form, Link, redirect, useNavigation, type LoaderFunctionArgs } from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { sized } from "../components/catalog/image";
import {
  clearSelection,
  readSelection,
  removePicked,
  type Picked,
} from "../lib/selection";
import { langOfMatches, translate, screenIntl } from "../i18n/core";
import { useT } from "../i18n/react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

// Constat 49 : comparer des variantes et demander des échantillons, sans
// créer de devis. La sélection reste dans ce navigateur ; les prix suivent le
// mode d'affichage choisi (public ou pro).

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Sélection")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!canCreateQuotes(c)) throw redirect("/app");
  return null;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(screenIntl(), { timeZone: "Europe/Brussels" });

export default function Selection() {
  const { t, tx } = useT();
  const [items, setItems] = useState<Picked[] | null>(null);
  const [samples, setSamples] = useState<Set<string>>(new Set());
  const [before, setBefore] = useState("");
  const [project, setProject] = useState("");
  const sending = useNavigation().state === "submitting";
  useEffect(() => {
    const sync = () => setItems(readSelection());
    sync();
    window.addEventListener("mikado-selection", sync);
    return () => window.removeEventListener("mikado-selection", sync);
  }, []);
  if (items === null) return <main id="contenu" className="workspace" aria-busy="true" />;
  const chosen = items.filter((p) => samples.has(p.variantId));
  return (
    <main id="contenu" className="workspace selection-page">
      <header className="list-header">
        <div>
          <h1>{t("Ma sélection")}</h1>
          <p className="muted">
            {t("Vos finitions mises de côté, côte à côte. Gardée sur cet appareil.")}
          </p>
        </div>
        <PriceViewMenu />
        {items.length > 0 && (
          <div className="selection-actions">
            <Button variant="outline" type="button" onClick={() => window.print()}>
              {t("Imprimer")}
            </Button>
            <Button variant="link"
              type="button"
              onClick={() => clearSelection()}
            >
              {t("Tout retirer")}
            </Button>
          </div>
        )}
      </header>
      {items.length === 0 ? (
        <section className="list-card">
          <EmptyState
            icon={<HeartIcon />}
            title={t("Votre sélection est vide.")}
            description={tx("Sur une fiche du {lien}, choisissez une finition puis « Ajouter à ma sélection ».", { lien: <Link to="/app/catalogue">{t("catalogue")}</Link> })}
          />
        </section>
      ) : (
        <>
          <div className="selection-grid" role="list">
            {items.map((p) => (
              <article
                key={p.variantId}
                className="selection-card"
                role="listitem"
              >
                {p.image && (
                  <img src={sized(p.image, 400)} alt="" loading="lazy" />
                )}
                <div className="selection-body">
                  <span className="muted">{p.vendor}</span>
                  <Link
                    to={`/app/catalogue/${p.productId}?variante=${p.variantId.split("/").pop()}`}
                  >
                    <strong>{tidy(p.title)}</strong>
                  </Link>
                  {p.finish && <span>{p.finish}</span>}
                  <dl>
                    <dt>{t("Réf.")}</dt>
                    <dd>{p.sku || "—"}</dd>
                    <dt>{t("Dimensions")}</dt>
                    <dd>{p.dimensions ? tidy(p.dimensions) : t("non renseignées")}</dd>
                    <dt>{t("Prix")}</dt>
                    <dd>
                      <CataloguePrice cents={p.price} className="inline" />
                    </dd>
                    <dt>{t("Délai")}</dt>
                    <dd>{p.lead}</dd>
                  </dl>
                  <small className="muted">{tx("Ajouté le {v1}", { v1: day(p.addedAt) })}</small>
                  <div className="selection-row-actions">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={samples.has(p.variantId)}
                        onChange={(e) => {
                          const next = new Set(samples);
                          if (e.target.checked) next.add(p.variantId);
                          else next.delete(p.variantId);
                          setSamples(next);
                        }}
                      />
                      {t("Je veux un échantillon")}
                    </label>
                    <Button variant="link"
                      type="button"
                      onClick={() => removePicked(p.variantId)}
                    >
                      {t("Retirer")}
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <section
            className="list-card selection-samples"
            aria-labelledby="samples-title"
          >
            <h2 id="samples-title">{t("Demander des échantillons")}</h2>
            <p className="muted">
              {tx("Cochez « Je veux un échantillon », puis envoyez. Suivi dans {lien}.", { lien: <Link to="/app/echantillons">{t("Échantillons")}</Link> })}
            </p>
            <Form method="post" action="/app/echantillons" className="invoice-form">
              <input type="hidden" name="intent" value="create" />
              <input
                type="hidden"
                name="items"
                value={JSON.stringify(
                  chosen.map(({ variantId, productId, vendor, title, finish, sku, image }) => ({
                    variantId,
                    productId,
                    vendor,
                    title,
                    finish,
                    sku,
                    image,
                  })),
                )}
              />
              <fieldset className="samples-delivery">
                <legend>{t("Remise")}</legend>
                <label className="check">
                  <input type="radio" name="delivery" value="magasin" defaultChecked />
                  {t("Je passe au magasin d'Uccle")}
                </label>
                <label className="check">
                  <input type="radio" name="delivery" value="envoi" />
                  {t("À m'envoyer")}
                </label>
              </fieldset>
              <label>
                {t("Projet (facultatif)")}
                <Input
                  name="project"
                  value={project}
                  maxLength={120}
                  onChange={(e) => setProject(e.target.value)}
                />
              </label>
              <label>
                {t("À recevoir avant le (facultatif)")}
                <DateInput
                  name="before"
                  value={before}
                  aria-describedby="samples-date-hint"
                  onChange={setBefore}
                />
              </label>
              <label>
                {t("Message (facultatif)")}
                <Input name="note" maxLength={1000} placeholder={t("Ex. pour un rendez-vous client mardi")} />
              </label>
              {chosen.length ? (
                <Button variant="outline" type="submit" disabled={sending}>
                  {(chosen.length > 1 ? tx("Demander {length} échantillons", { length: chosen.length }) : tx("Demander {length} échantillon", { length: chosen.length }))}
                </Button>
              ) : (
                <span className="muted">{t("Aucune finition cochée.")}</span>
              )}
            </Form>
            <p className="muted field-hint" id="samples-date-hint">
              {t("Seulement si vous avez une échéance.")}
            </p>
          </section>
        </>
      )}
    </main>
  );
}
